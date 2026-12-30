# SDK API

[Back to overview](../README.md)

## Create a client

```ts
import { createSearchClient } from 'getsurge-sdk';

const client = createSearchClient({
  endpoint: 'https://YOUR_GATEWAY_HOST',
  gatewayKey: 'YOUR_PUBLIC_GATEWAY_KEY',
     applicationId: 'YOUR_APPLICATION_ID',
     searchApiKey: 'YOUR_SEARCH_ONLY_KEY',
     allowedIndices: ['YOUR_STAGING_INDEX'],
  timeoutMs: 6_000,
});
```

| Option | Meaning |
| --- | --- |
| `endpoint` | Your assigned gateway's HTTPS **origin**, without a search path. |
| `applicationId` | Algolia application ID; required for the Algolia adapter. |
| `searchApiKey` | Restricted search-only key sent per request; required at construction; can be overridden with `search(requests, {searchApiKey})`. |
| `allowedIndices` | Complete explicit index allowlist for initial binding (managed gateways). |
| `gatewayKey` | Your project's public gateway identifier. Never use an administrator or Algolia private key. |
| `timeoutMs` | Optional request deadline in milliseconds, default 6,000 (integer from 1 to 120,000). |
| `fetch` | Optional custom Fetch implementation for testing or compatible runtimes. |
| `allowInsecureLocalhost` | Explicit opt-in for a gateway running on HTTP loopback; not required for a localhost application using a hosted HTTPS gateway. |
| `fallback` | Optional, explicitly configured fallback search client; see below. Disabled by default. |

Use a current browser or Node.js 18+ with Fetch and AbortSignal support. The package is ESM with TypeScript declarations. Construct one client per configuration when possible.

## Search

`client.search<THit>(requests, options?)` returns a promise containing the batch results. The SDK forwards ordinary query parameters and returns the provider result without renaming hit data or metadata. Each requested index must be permitted for your gateway. Optional `options.signal` is an `AbortSignal`. A provider may return per-query errors inside an HTTP 200 envelope; inspect each result before using its optional `hits` and `nbHits` fields.

### Flat request form (v5-style)

```ts
type Product = { objectID: string; name: string; price?: number };

const response = await client.search<Product>({
  requests: [
    { indexName: 'YOUR_STAGING_INDEX', query: 'chair', hitsPerPage: 10 },
    { indexName: 'YOUR_STAGING_INDEX', query: 'table', hitsPerPage: 5 },
  ],
});

const [chairs, tables] = response.results;
if (!chairs?.hits || !tables?.hits) throw new Error('Search result unavailable');
console.log(chairs.hits, tables.nbHits ?? tables.hits.length);
```

You can also pass the requests array directly. Do not add a `type` discriminator for other Algolia operations such as facet search.

### Legacy request form (v4-style)

```ts
const response = await client.search([
  {
    indexName: 'YOUR_STAGING_INDEX',
    params: { query: 'chair', hitsPerPage: 10 },
  },
  {
    indexName: 'YOUR_STAGING_INDEX',
    params: 'query=table&hitsPerPage=5',
  },
]);
```

Do not mix `params` with flat query fields in a single request; the gateway validates this. A batch contains 1–50 ordinary queries and is limited to 128 KiB of request JSON. These are gateway search formats, not guarantees of complete compatibility with all versions or methods of the Algolia JavaScript API.

## Cancellation, timeouts and errors

```ts
import { SurgeSearchError } from 'getsurge-sdk';

const controller = new AbortController();
try {
  const result = await client.search(
    [{ indexName: 'YOUR_STAGING_INDEX', query: 'chair' }],
    { signal: controller.signal },
  );
  if (!result.results[0]?.hits) throw new Error('Search result unavailable');
  console.log(result.results[0].hits);
} catch (error) {
  if (error instanceof SurgeSearchError) {
    console.error('Search failed', error.kind, error.status, error.cacheStatus);
  } else {
    console.error('Search failed');
  }
}
```

Invalid SDK configuration or request arguments may throw a `TypeError` before a request is sent. See [troubleshooting](http-api.md#troubleshooting). The SDK does not automatically retry. In interactive search interfaces, cancel stale requests or discard out-of-order results. Avoid retrying continuously when the gateway is busy or rate-limited.

### Fallback (advanced)

Default: no fallback. In browsers, configure explicit fallback only after verifying that the gateway exposes the relevant Retry-After and cache status headers. To deliberately enable a direct, read-only origin fallback, provide a compatible object with `search(requests)` returning a standard batch response. This adapter must accept whichever request shape you use. Only HTTP 502 or 504 without a BUSY marker or Retry-After header may invoke it. Network failures, timeouts, caller aborts, 403, 429, 503 and BUSY responses do not trigger fallback. No automatic retry is performed. The fallback implementation owns its separate transport and deadline policy.

A direct fallback bypasses Surge and can add origin traffic/cost. Review it with your integration team and test the behavior under load before opting in. Do not provide private origin credentials in browser code. Do not use fallback to circumvent access or rate-limit decisions.

## Configuration inspection

`client.getAllConfiguration()` returns a new credential-free snapshot with provider, endpoint, application ID, indices, timeout and whether fallback is enabled. API keys are never returned.
