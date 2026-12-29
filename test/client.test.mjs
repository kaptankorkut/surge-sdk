import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSearchClient, SurgeSearchError } from '../dist/index.js';

const endpoint = 'https://staging-gateway.example.com';
const gatewayKey = 'public_project_id';
const legacy = { indexName: 'products', params: 'query=rose&hitsPerPage=5&analytics=false' };
const modern = { indexName: 'products', query: 'tulip', facets: ['color'], hitsPerPage: 3 };
const result = { results: [{ hits: [{ objectID: '1', name: 'rose' }], nbHits: 1, facets: { color: { red: 1 } }, processingTimeMS: 2 }], customProviderField: true };
const successful = () => Response.json(result);
const http = (status, headers = {}) => new Response('Do not echo this response body', { status, headers });

function client(fetch, opts = {}) {
  return createSearchClient({ endpoint, gatewayKey, fetch, ...opts });
}

test('legacy and flat search payloads are passed through as ordinary batches', async () => {
  const calls = [];
  const sdk = client(async (url, init) => { calls.push({url, init}); return successful(); });
  assert.deepEqual(await sdk.search([legacy]), result);
  assert.deepEqual(await sdk.search({ requests: [modern] }), result);
  assert.deepEqual(await sdk.search([{ indexName: 'products', params: { query: 'rose', page: 1 } }]), result);
  assert.equal(calls[0].url, endpoint + '/1/indexes/*/queries');
  assert.deepEqual(JSON.parse(calls[0].init.body), { requests: [legacy] });
  assert.deepEqual(JSON.parse(calls[1].init.body), { requests: [modern] });
  assert.deepEqual(JSON.parse(calls[2].init.body), { requests: [{ indexName: 'products', params: { query: 'rose', page: 1 } }] });
  for (const { init } of calls) {
    assert.deepEqual(init.headers, { 'content-type': 'application/json', 'x-gateway-key': gatewayKey });
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
  }
});

test('new gateway errors are typed and never echo the response body or key', async () => {
  const sdk = client(async () => http(503, { 'x-gateway-cache': 'BUSY' }));
  await assert.rejects(() => sdk.search([legacy]), error => {
    assert.ok(error instanceof SurgeSearchError);
    assert.equal(error.kind, 'http'); assert.equal(error.status, 503);
    assert.equal(error.cacheStatus, 'BUSY');
    assert.equal(error.message, 'Gateway HTTP 503');
    assert.ok(!error.message.includes(gatewayKey));
    return true;
  });
});

test('fallback is opt-in and limited to explicit 502/504, never BUSY, Retry-After or other failures', async () => {
  let hits = 0;
  const fallback = { search: async requests => { assert.deepEqual(requests, [legacy]); ++hits; return result; } };
  for (const status of [401, 403, 404, 408, 429, 500, 503]) {
    await assert.rejects(client(async () => http(status), { fallback }).search([legacy]), e => e.status === status);
  }
  await assert.rejects(client(async () => http(502, { 'x-gateway-cache': 'BUSY' }), { fallback }).search([legacy]), /502/);
  await assert.rejects(client(async () => http(504, { 'retry-after': '5' }), { fallback }).search([legacy]), /504/);
  await assert.rejects(client(async () => http(502)).search([legacy]), /502/);
  assert.equal(hits, 0);
  for (const status of [502, 504]) assert.deepEqual(await client(async () => http(status), { fallback }).search([legacy]), result);
  assert.equal(hits, 2);
});

test('network errors and invalid responses never invoke fallback', async () => {
  const fallback = { search: async () => assert.fail('fallback must not run') };
  await assert.rejects(client(async () => { throw new TypeError('network'); }, { fallback }).search([legacy]), e => e.kind === 'network');
  await assert.rejects(client(async () => new Response('bad json'), { fallback }).search([legacy]), e => e.kind === 'response');
  await assert.rejects(client(async () => Response.json({ results: [] }), { fallback }).search([legacy]), e => e.kind === 'response');
  await assert.rejects(client(async () => Response.json({ results: [{ hits: {} }] }), { fallback }).search([legacy]), e => e.kind === 'response');
});

test('timeouts and caller aborts fail closed; an already-aborted call never reaches gateway', async () => {
  const fallback = { search: async () => assert.fail('fallback must not run') };
  const pending = async (_, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
  });
  await assert.rejects(client(pending, { timeoutMs: 15, fallback }).search([legacy]), e => e.kind === 'timeout');
  const controller = new AbortController();
  const search = client(pending, { fallback }).search([legacy], { signal: controller.signal });
  controller.abort();
  await assert.rejects(search, e => e.kind === 'aborted');
  await assert.rejects(client(async () => assert.fail('fetch must not run')).search([legacy], { signal: controller.signal }), e => e.kind === 'aborted');
});

test('the same timeout covers stalled response-body parsing', async () => {
  const sdk = client(async (_, init) => new Response(new ReadableStream({ start(c) {
    init.signal.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')), { once: true });
  }})), { timeoutMs: 15, fallback: { search: async () => assert.fail('fallback must not run') } });
  await assert.rejects(sdk.search([legacy]), e => e.kind === 'timeout');
});

test('input validation rejects malformed, reserved, repeated and oversized requests before transport', async () => {
  const sdk = client(async () => assert.fail('fetch must not run'));
  const invalid = [ [], { requests: [legacy], strategy: 'none' }, [{ indexName: '' }], [{ indexName: 'products', type: 'facet' }], [{ indexName: 'products', params: 'query=x&query=y' }], [{ indexName: 'products', params: 'type=facet' }], [{ indexName: 'products', params: { indexName: 'wrong' } }], [{ ...legacy, query: 'mixed' }], [{ indexName: 'products', params: null }], Array(51).fill(legacy), [{ indexName: 'products', query: 'x'.repeat(131072) }], [{ indexName: 'products', page: 3n }] ];
  for (const input of invalid) await assert.rejects(sdk.search(input), TypeError);
});

test('HTTPS origins enforced; HTTP accepted only on explicit loopback', async () => {
  for (const bad of ['http://example.com', 'https://example.com/?', 'https://example.com/#', 'https://example.com/a', 'https://example.com/a/../', 'https://user:pass@example.com', 'https://example.com\\', 'not-an-origin', ' http://localhost']) {
    assert.throws(() => client(successful, { endpoint: bad }), TypeError);
  }
  assert.throws(() => client(successful, { endpoint: 'http://localhost:3000' }), TypeError);
  assert.throws(() => client(successful, { endpoint: 'http://example.com', allowInsecureLocalhost: true }), TypeError);
  for (const localhost of ['http://localhost:3000/', 'http://127.0.0.1:3000', 'http://[::1]:3000']) {
    const sdk = client(async (url) => { assert.equal(url, new URL(localhost).origin + '/1/indexes/*/queries'); return successful(); }, { endpoint: localhost, allowInsecureLocalhost: true });
    assert.deepEqual(await sdk.search([legacy]), result);
  }
  assert.throws(() => client(successful, { gatewayKey: 'key\r\nAuthorization: private' }), TypeError);
  assert.throws(() => client(successful, { timeoutMs: 0 }), TypeError);
});

test('successful provider response extension fields and per-query errors remain intact', async () => {
  const providerResponse = { results: [{ hits: [{ name: 'Rose' }], nbHits: 1, extension: 7 }, { message: 'index unavailable', status: 404 }], extra: 1 };
  assert.deepEqual(await client(async () => Response.json(providerResponse)).search([legacy, modern]), providerResponse);
});

test('managed gateway sends app ID, explicit indices and current search-only key on each request', async () => {
  const calls = [];
  const sdk = client(async (_, init) => { calls.push(init); return successful(); }, {
    applicationId: 'APP1234567', searchApiKey: 'search-only-1', allowedIndices: ['products', 'products_price'],
  });
  await sdk.search([legacy]);
  await sdk.search([legacy], {searchApiKey: 'search-only-2'});
  assert.equal(calls[0].headers['x-algolia-application-id'], 'APP1234567');
  assert.equal(calls[0].headers['x-gateway-allowed-indices'], '["products","products_price"]');
  assert.equal(calls[0].headers['x-algolia-api-key'], 'search-only-1');
  assert.equal(calls[1].headers['x-algolia-api-key'], 'search-only-2');
  assert.ok(!calls[0].body.includes('search-only'));
  assert.throws(() => client(successful, {applicationId:'bad.host',allowedIndices:['products']}), TypeError);
  await assert.rejects(() => client(successful, {applicationId:'APP1234567',allowedIndices:['products']}).search([legacy]), TypeError);
});
