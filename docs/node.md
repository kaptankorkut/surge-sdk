# Node.js server integration

[Back to overview](../README.md)

Use Node.js 18+ with Fetch and AbortSignal support. Install the versioned npm package directly from Surge:

```sh
npm install algoliasearch@^5.68.0 https://getsurge.dev/sdk/getsurge-sdk-0.3.0.tgz
```

Configure the following in a local environment file (do not commit it), or inject them through your hosting provider:

```dotenv
SURGE_GATEWAY_URL=https://YOUR_GATEWAY_HOST
SURGE_GATEWAY_KEY=YOUR_PUBLIC_GATEWAY_KEY
ALGOLIA_APPLICATION_ID=YOUR_APPLICATION_ID
ALGOLIA_SEARCH_API_KEY=YOUR_SEARCH_ONLY_KEY
SURGE_SEARCH_INDEX=YOUR_STAGING_INDEX
```

Create `surge-test.mjs`:

```js
import { createSearchClient, SurgeSearchError } from 'getsurge-sdk';

const { SURGE_GATEWAY_URL, SURGE_GATEWAY_KEY, SURGE_SEARCH_INDEX } = process.env;
if (!SURGE_GATEWAY_URL || !SURGE_GATEWAY_KEY || !SURGE_SEARCH_INDEX) {
  throw new Error('Surge configuration missing');
}

const client = createSearchClient({
  endpoint: SURGE_GATEWAY_URL,
  gatewayKey: SURGE_GATEWAY_KEY,
  applicationId: process.env.ALGOLIA_APPLICATION_ID,
  searchApiKey: process.env.ALGOLIA_SEARCH_API_KEY,
  allowedIndices: [SURGE_SEARCH_INDEX],
});

try {
  const response = await client.search([
    { indexName: SURGE_SEARCH_INDEX, query: 'example', hitsPerPage: 5 },
  ]);
  const result = response.results[0];
  if (!result?.hits) throw new Error('Search result unavailable');
  console.log('Search succeeded:', result.nbHits ?? result.hits.length, 'results');
} catch (error) {
  if (error instanceof SurgeSearchError) {
    console.error('Search failed:', error.kind, error.status ?? '');
  } else {
    console.error('Search failed');
  }
  process.exitCode = 1;
}
```

With a Node.js release supporting `--env-file`, run:

```sh
node --env-file=.env.local surge-test.mjs
```

Or inject the variables before calling `node surge-test.mjs`. Check your Surge project for the first successful request. An isolated command-line test verifies the gateway connection, not the integration of your actual service. Call the SDK from your staging service and validate the response before replacing its existing search client.

Keep caller access restrictions and rate limits on your backend API. CORS is for browsers, so server-to-server requests need their own application-level controls; the public gateway key does not prove a request originated from your application.
