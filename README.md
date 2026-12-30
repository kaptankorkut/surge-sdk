# Surge SDK for JavaScript

A small TypeScript adapter around the official Algolia v5 Lite client for the Surge Gateway. Use it with JavaScript or TypeScript on the server or in the browser to send ordinary Algolia search requests through your project's gateway.

## Managed gateways

The first successful search binds your Algolia application ID and the explicitly declared index allowlist to the project. Every request carries its current search-only API key to Algolia; the key is not stored by Surge. Use the complete list of approved indices on the first request (changes require operator review). The gateway starts with caching disabled. Only use a browser-safe search-only key; the application ID is not a secret or proof of client identity.

## Package layout

- `src/core.ts`: Surge configuration, public types and safe errors.
- `src/algolia.ts`: small adapter using the official Algolia Lite client.
- `src/index.ts`: public exports.
- `dist/`: compiled ESM, TypeScript declarations and source maps (included in the npm package).

The client targets Algolia v5.68+ within major version 5. We configure one Surge host, header authentication and a small transport guard with no automatic retries or redirects. Only ordinary search is supported by the gateway. The previous standalone SDK 0.2.0 remains available as a versioned package.

## Quick start

1. In your Surge project, finish onboarding and wait until your dedicated gateway is ready.
2. Copy your **gateway URL**, **public gateway key**, and your Algolia Application ID, restricted Search-only API key and complete list of approved staging indices. Your application must use an allowed browser origin if it sends requests client-side.
3. Install the versioned npm package directly from Surge:

   ```sh
   npm install algoliasearch@^5.68.0 https://getsurge.dev/sdk/getsurge-sdk-0.3.0.tgz
   ```

   This installs the normal npm package from a hosted tarball; an npm registry listing is not yet available. For local builds, see [testing a local package](docs/local-development.md).
4. Search your staging index:

   ```ts
   import { createSearchClient } from 'getsurge-sdk';

   const client = createSearchClient({
     endpoint: 'https://YOUR_GATEWAY_HOST',
     gatewayKey: 'YOUR_PUBLIC_GATEWAY_KEY',
     applicationId: 'YOUR_APPLICATION_ID',
     searchApiKey: 'YOUR_SEARCH_ONLY_KEY',
     allowedIndices: ['YOUR_STAGING_INDEX'],
   });

   const response = await client.search([
     {
       indexName: 'YOUR_STAGING_INDEX',
       query: 'example',
       hitsPerPage: 5,
     },
   ]);

   const result = response.results[0];
   if (!result?.hits) throw new Error('Search result unavailable');
   console.log(result.nbHits ?? result.hits.length);
   ```

5. In your Surge portal, watch for the first successful search. The gateway initially operates in pass-through mode during onboarding; this request verifies the gateway-to-search-provider connection, not cache activation. Confirm separately that your own application sent the request.

## Integrate with your stack

| Stack | Guide |
| --- | --- |
| Next.js App Router | [Server-side search and Route Handler](docs/nextjs.md) |
| React | [Client-side search with request cancellation](docs/react.md) |
| Node.js | [Server or command-line smoke test](docs/node.md) |
| Vue | [Reactive search with Vue 3](docs/vue.md) |
| Vanilla JavaScript | [Browser integration and bundler setup](docs/javascript.md) |
| Any language | [HTTP API and staging verification](docs/http-api.md) |

See the [SDK API reference](docs/api.md) for request shapes, errors, timeouts, and optional fallback semantics.

## Scope and security

- This SDK supports ordinary Algolia **search** requests using legacy `{ indexName, params }` or flat `{ indexName, query, ... }` request shapes, alone or in a batch. It is not a full Algolia SDK replacement or a supported drop-in client for all InstantSearch widgets. Facet-value search, browse/object lookups, writes, Insights and advanced operations are not implemented.
- Use only the public gateway identifier, Application ID, and a restricted browser-safe search-only Algolia key in client-side code. Never publish an administrator or write key, private API key, or other server credentials.
- Use approved staging indices and public, non-personalized results. Do not send private catalogs, secured per-user keys, or sensitive query data. CORS is not authentication.
- Requests are passed through before optimization is enabled. Validate analytics, personalization, index defaults and event semantics before switching production search traffic or enabling caching.

## Development and support

[Local development and installation](docs/local-development.md). When reporting issues in this repository, share a minimal reproduction, SDK version, runtime, and sanitized error status; do not attach keys, private query data or raw search responses.

MIT — see [LICENSE](LICENSE).
