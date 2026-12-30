# HTTP integration and staging checks

[Back to overview](../README.md)

The SDK uses a read-only JSON HTTP endpoint. You can use it directly from Fetch, cURL or any compatible HTTP client.

## First request (REST)

Use the gateway URL and public gateway identifier displayed in your Surge portal, and an approved **staging** index. Do not put keys in shell history or publish private credentials. Securely inject the `SURGE_GATEWAY_URL` and `SURGE_GATEWAY_KEY`, `ALGOLIA_APPLICATION_ID`, and `ALGOLIA_SEARCH_API_KEY` environment values in your terminal, then replace the example index in the body:

```sh
curl --fail-with-body --include \
  -X POST "${SURGE_GATEWAY_URL%/}/1/indexes/*/queries" \
  -H 'content-type: application/json' \
  -H "x-gateway-key: ${SURGE_GATEWAY_KEY}" \
  -H "x-algolia-application-id: ${ALGOLIA_APPLICATION_ID}" \
  -H "x-algolia-api-key: ${ALGOLIA_SEARCH_API_KEY}" \
  -H 'x-gateway-allowed-indices: ["YOUR_STAGING_INDEX"]' \
  --data '{"requests":[{"indexName":"YOUR_STAGING_INDEX","query":"example","hitsPerPage":5,"analytics":false}]}'
```

Only use `--include` in your own safe environment; do not paste unredacted response headers or hits into support tickets. This test disables search analytics explicitly; in your real application preserve the existing analytics behavior. Successful responses use the Algolia batch envelope (`results`, with each result containing `hits`, `nbHits`, and other provider fields).

After an authorized, successful gateway search, the portal should transition from waiting for a request into the learning stage. The signal proves a successful gateway search, not where that request originated. To confirm the actual integration, repeat the test from your staging application and validate both its own rendered results and network request.

## Native browser Fetch

```js
const response = await fetch('https://YOUR_GATEWAY_HOST/1/indexes/*/queries', {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'x-gateway-key': 'YOUR_PUBLIC_GATEWAY_KEY',
    'x-algolia-application-id': 'YOUR_APPLICATION_ID',
    'x-algolia-api-key': 'YOUR_SEARCH_ONLY_KEY',
    'x-gateway-allowed-indices': JSON.stringify(['YOUR_STAGING_INDEX']),
  },
  body: JSON.stringify({
    requests: [{
      indexName: 'YOUR_STAGING_INDEX',
      query: 'example',
      hitsPerPage: 5,
    }],
  }),
  credentials: 'omit',
});
if (!response.ok) throw new Error(`Gateway HTTP ${response.status}`);
const result = await response.json();
const first = result.results?.[0];
if (!Array.isArray(first?.hits)) throw new Error('Search result unavailable');
console.log(first.nbHits ?? first.hits.length);
```

The browser's exact staging origin must be allowlisted. Do not work around a failed CORS check by disabling browser security or using a public proxy. The server-side cURL smoke test does not check browser CORS.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Browser CORS error | Confirm the exact approved origin, including scheme and port. Check the `OPTIONS` preflight. Use the actual staging origin, not your local preview unless approved. |
| `400` | Verify index allowlist, request shape and batch size. Don't mix `params` with flat fields. |
| `403` | Confirm gateway URL, public key and allowed origin. Do not retry around this restriction. |
| `404` | Confirm the ordinary batch search path `/1/indexes/*/queries`. Write, object and facet search endpoints are not supported. |
| `413` | Keep requests under the gateway's JSON body size limit. |
| `429` or `503` with BUSY / Retry-After | Back off. Do not use direct origin fallback. |
| `502`, `503`, timeout | Confirm the assigned gateway and origin are available; retry manually after the issue is resolved. Avoid retry loops. |
| Portal still waiting | Confirm a successful real search result (not just a health check or HTTP connection), request from the assigned gateway, and refresh after a short delay. Ask Surge to verify gateway setup if the status persists. |

The `x-gateway-cache` response header can help during diagnosis. During onboarding, `BYPASS` is expected: caching is not yet enabled. Avoid interpreting `BYPASS` or the first-request indicator as measured savings.

## Before enabling optimization

- Use authorized public, non-personalized search data and test only approved staging indices.
- Compare application results and behavior with your existing integration, including filters, facets, pagination, analytics events, and index defaults; advanced operations may be unsupported.
- Do not send private user data or secured per-user search keys. Review selected fields and cache-key semantics with Surge.
- Configure suitable access controls, budgets/rate limits, and error handling before live production traffic.
