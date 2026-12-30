# React browser integration

[Back to overview](../README.md)

Install the versioned npm package directly from Surge:

```sh
npm install algoliasearch@^5.68.0 https://getsurge.dev/sdk/getsurge-sdk-0.3.0.tgz
```

In a Vite React + TypeScript application, create `.env.local` (do not commit it):

```dotenv
VITE_SURGE_GATEWAY_URL=https://YOUR_GATEWAY_HOST
VITE_SURGE_GATEWAY_KEY=YOUR_PUBLIC_GATEWAY_KEY
VITE_ALGOLIA_APPLICATION_ID=YOUR_APPLICATION_ID
VITE_ALGOLIA_SEARCH_API_KEY=YOUR_SEARCH_ONLY_KEY
VITE_SURGE_SEARCH_INDEX=YOUR_STAGING_INDEX
```

`VITE_` variables become visible to the browser. The key must be the project's public gateway identifier, never an administrator or Algolia private key. The deployed application's **exact** HTTPS origin (scheme, hostname and port) must be approved. A localhost development origin is not implied by staging approval.

```tsx
import { useEffect, useMemo, useState } from 'react';
import { createSearchClient } from 'getsurge-sdk';

type Product = { objectID: string; name: string };

export default function App() {
  const [query, setQuery] = useState('example');
  const [hits, setHits] = useState<Product[]>([]);
  const [status, setStatus] = useState('Searching…');

  const client = useMemo(() => createSearchClient({
    endpoint: import.meta.env.VITE_SURGE_GATEWAY_URL,
    gatewayKey: import.meta.env.VITE_SURGE_GATEWAY_KEY,
    applicationId: import.meta.env.VITE_ALGOLIA_APPLICATION_ID,
    searchApiKey: import.meta.env.VITE_ALGOLIA_SEARCH_API_KEY,
    allowedIndices: [import.meta.env.VITE_SURGE_SEARCH_INDEX],
  }), []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setStatus('Searching…');

    const timer = window.setTimeout(async () => {
      try {
        const response = await client.search<Product>([
          {
            indexName: import.meta.env.VITE_SURGE_SEARCH_INDEX,
            query,
            hitsPerPage: 10,
          },
        ], { signal: controller.signal });
        if (!active) return;
        const result = response.results[0];
        if (!result?.hits) throw new Error('Search result unavailable');
        setHits(result.hits);
        setStatus(`${result.nbHits ?? result.hits.length} results`);
      } catch {
        if (active && !controller.signal.aborted) {
          setHits([]);
          setStatus('Search unavailable. Try again later.');
        }
      }
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [client, query]);

  return (
    <main>
      <label>
        Search products
        <input value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <p role="status">{status}</p>
      <ul>
        {hits.map((hit) => <li key={hit.objectID}>{hit.name}</li>)}
      </ul>
    </main>
  );
}
```

The 250ms debounce and cleanup prevent obsolete requests/results from replacing newer search results. Adjust the product type to your index schema. For other React build tools, use equivalent intentionally public configuration or pass it as props.

Open your staging app, enter a query, and confirm the search returned actual results. The Surge portal should recognize a successful gateway request. **This example implements plain React search, not React InstantSearch.** See the [API reference](api.md) and [troubleshooting](http-api.md#troubleshooting).
