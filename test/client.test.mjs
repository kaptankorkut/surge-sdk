import test from 'node:test';
import assert from 'node:assert/strict';
import { createSearchClient, SurgeSearchError } from '../dist/index.js';

const endpoint = 'https://staging-gateway.example.com';
const config = { endpoint, gatewayKey: 'public', applicationId: 'APP123', searchApiKey: 'searchkey', allowedIndices: ['products'] };
const query = { indexName: 'products', params: 'query=rose&hitsPerPage=5' };
const response = { results: [{ hits: [{ objectID: '1' }], nbHits: 1 }], metadata: 'preserved' };
const client = (fetch, options = {}) => createSearchClient({ ...config, fetch, ...options });

test('official Algolia client creates only a single gateway request with header auth and original batch', async () => {
  let calls = 0;
  const sdk = client(async (url, init) => {
    calls++;
    const parsed = new URL(url);
    assert.equal(parsed.origin, endpoint);
    assert.equal(parsed.pathname, '/1/indexes/*/queries');
    assert.match(parsed.searchParams.get('x-algolia-agent'), /Algolia for JavaScript/);
    assert.equal(parsed.searchParams.has('x-algolia-api-key'), false);
    assert.equal(init.headers['x-algolia-api-key'], 'rotated');
    assert.equal(init.headers['x-algolia-application-id'], 'APP123');
    assert.equal(init.headers['x-gateway-key'], 'public');
    assert.equal(init.headers["x-gateway-allowed-indices"], undefined);
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
    assert.deepEqual(JSON.parse(init.body), { requests: [query] });
    return Response.json(response);
  });
  assert.deepEqual(await sdk.search([query], { searchApiKey: 'rotated' }), response);
  assert.deepEqual(await sdk.search({ requests: [query] }, { searchApiKey: 'rotated' }), response);
  assert.equal(calls, 2);
  assert.deepEqual(sdk.getAllConfiguration(), { provider: 'algolia', endpoint, applicationId: 'APP123', allowedIndices: ['products'], timeoutMs: 6000, fallbackEnabled: false });
  sdk.getAllConfiguration().allowedIndices.push('evil');
  assert.deepEqual(sdk.getAllConfiguration().allowedIndices, ['products']);
});

test('one attempt only: no 401/403/429/500/503 fallback, no BUSY or retry-after fallback', async () => {
  let calls = 0, fallbacks = 0;
  const fallback = { search: async () => { fallbacks++; return response; } };
  for (const [status, headers] of [[401,{}],[403,{}],[429,{}],[500,{}],[503,{}],[502,{'x-gateway-cache':'BUSY'}],[504,{'retry-after':'1'}]]) {
    await assert.rejects(client(async () => { calls++; return new Response('secret body',{status,headers}); }, { fallback }).search([query]), e => e instanceof SurgeSearchError && e.status === status && !e.message.includes('secret'));
  }
  assert.equal(calls, 7);
  assert.equal(fallbacks, 0);
  for (const status of [502,504]) {
    assert.deepEqual(await client(async () => { calls++; return new Response(null,{status}); },{fallback}).search([query]),response);
  }
  assert.equal(calls,9);
  assert.equal(fallbacks,2);
  await assert.rejects(client(async () => new Response(null,{status:502})).search([query]), e=>e.status===502);
});

test('network errors, invalid response, cancellation and timeout are fail closed', async () => {
  const fallback = {search:async()=>assert.fail('fallback must not run')};
  await assert.rejects(client(async()=>{throw new Error('searchkey');},{fallback}).search([query]),e=>e.kind==='network'&&!e.message.includes('searchkey'));
  await assert.rejects(client(async()=>Response.json({results:[]}),{fallback}).search([query]),e=>e.kind==='response');
  await assert.rejects(client(async()=>new Response('not json'),{fallback}).search([query]),e=>e.kind==='response');
  const pending = async (_,init) => new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
  await assert.rejects(client(pending,{timeoutMs:10,fallback}).search([query]),e=>e.kind==='timeout');
  const controller = new AbortController();
  const running = client(pending,{fallback}).search([query],{signal:controller.signal});
  setTimeout(()=>controller.abort(),5);
  await assert.rejects(running,e=>e.kind==='aborted');
  await assert.rejects(client(async()=>assert.fail('fetch'),{fallback}).search([query],{signal:controller.signal}),e=>e.kind==='aborted');
});
test('config and unsupported operations fail before transport', async()=>{
  for(const options of [{endpoint:'http://example.com'},{endpoint:'https://example.com/path'},{gatewayKey:'\n'},{applicationId:'bad id'},{searchApiKey:''},{allowedIndices:['*']},{allowedIndices:['products','products']}]) assert.throws(()=>createSearchClient({...config,...options}));
  const sdk=client(async()=>assert.fail('fetch'));
  await assert.rejects(sdk.search([{indexName:'private',query:'test'}]));
  await assert.rejects(sdk.search([{indexName:'products',type:'facet'}]));
  await assert.rejects(sdk.search([]));
  await assert.rejects(sdk.search([{indexName:'products',query:'a'.repeat(140000)}]),e=>e.status===413);
});


test("automatic discovery requires no index list and transmits only actual search requests",async()=>{
 const sdk=createSearchClient({endpoint,gatewayKey:"public",applicationId:"APP123",searchApiKey:"searchkey",fetch:async(_,init)=>{
  assert.equal(init.headers["x-gateway-allowed-indices"],undefined);
  assert.equal(JSON.parse(init.body).requests[0].indexName,"preview");
  return Response.json(response);
 }});
 assert.deepEqual(await sdk.search([{indexName:"preview",query:"rose"}]),response);
 assert.deepEqual(sdk.getAllConfiguration().allowedIndices,[]);
});
