# Next.js (App Router)

[Back to overview](../README.md)

## Install and configure

Install the versioned npm package directly from Surge:

```sh
npm install algoliasearch@^5.68.0 https://getsurge.dev/sdk/getsurge-sdk-0.3.0.tgz
```

In `.env.local` (never commit this file), use values from your ready Surge project:

```dotenv
SURGE_GATEWAY_URL=https://YOUR_GATEWAY_HOST
SURGE_GATEWAY_KEY=YOUR_PUBLIC_GATEWAY_KEY
ALGOLIA_APPLICATION_ID=YOUR_APPLICATION_ID
ALGOLIA_SEARCH_API_KEY=YOUR_SEARCH_ONLY_KEY
SURGE_SEARCH_INDEX=YOUR_STAGING_INDEX
```

These are server environment variables. Although the gateway key is a **public** identifier, keeping configuration server-side makes it easier to control request routing. Never use a private admin or origin key here. In your staging deployment, configure matching server environment variables and restrict the index to approved public results.

## 1. Server-side client

Create `lib/surge.ts`:

```ts
import { createSearchClient } from 'getsurge-sdk';

export type Product = { objectID: string; name: string; price?: number };

export function searchProducts(query: string) {
  const endpoint = process.env.SURGE_GATEWAY_URL;
  const gatewayKey = process.env.SURGE_GATEWAY_KEY;
  const indexName = process.env.SURGE_SEARCH_INDEX;
  if (!endpoint || !gatewayKey || !indexName) {
    throw new Error('Surge configuration missing');
  }
  const client = createSearchClient({ endpoint, gatewayKey, applicationId: process.env.ALGOLIA_APPLICATION_ID!, searchApiKey: process.env.ALGOLIA_SEARCH_API_KEY!, allowedIndices: [indexName] });
  return client.search<Product>([
    { indexName, query, hitsPerPage: 10 },
  ]);
}
```

Do not import this server module from client components.

## 2. First search from a Server Component

Create `app/surge-test/page.tsx`:

```tsx
import { searchProducts } from '../../lib/surge';

export const dynamic = 'force-dynamic';

export default async function SurgeTest() {
  try {
    const response = await searchProducts('example');
    const result = response.results[0];
    if (!result?.hits) throw new Error('Search result unavailable');
    return (
      <main>
        <h1>Surge staging search</h1>
        <p>{result.nbHits ?? result.hits.length} results</p>
        <ul>
          {result.hits.map((hit) => (
            <li key={hit.objectID}>{hit.name}</li>
          ))}
        </ul>
      </main>
    );
  } catch {
    return <p>Search unavailable. Try again later.</p>;
  }
}
```

Adapt the example `Product` fields and imports to your index schema/project structure. Visit `/surge-test` on staging. Check that the page received results and that your Surge portal detects the first gateway search.

## 3. Optional Route Handler for a client component

If you prefer the browser to call your own server endpoint, create `app/api/search/route.ts`:

```ts
import { searchProducts } from '../../../lib/surge';

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get('q')?.trim() ?? '';
  if (query.length > 200) {
    return Response.json({ error: 'Invalid query' }, { status: 400 });
  }

  try {
    const response = await searchProducts(query);
    const result = response.results[0];
    if (!result?.hits) throw new Error('Search result unavailable');
    // Return only fields your frontend needs.
    const hits = result.hits.map(({ objectID, name, price }) => ({
      objectID, name, price,
    }));
    return Response.json({ hits }, {
      headers: { 'cache-control': 'no-store' },
    });
  } catch {
    return Response.json({ error: 'Search unavailable' }, { status: 502 });
  }
}
```

For production, add application-level authorization/rate limits where needed; the example is only for approved public staging data. The browser does not need the Surge key when it calls `/api/search?q=example`. Server-to-server requests do not rely on browser CORS, and a public gateway identifier is not strong backend authentication.

## Other configurations

- For browser-to-gateway use in Next.js, follow the [React guide](react.md) and pass public configuration from the server or use intentionally public `NEXT_PUBLIC_` variables. Your actual browser origin must match the gateway allowlist.
- During onboarding, Surge runs in pass-through mode; do not mistake Next.js fetch/page caching for a Surge cache hit. The example uses a dynamic page to make the test request observable.
- This is not a drop-in replacement for React InstantSearch or every Algolia feature. Validate your existing search, analytics, pagination and personalization behaviors before migrating production traffic.
