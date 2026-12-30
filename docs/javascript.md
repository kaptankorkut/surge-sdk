# Vanilla JavaScript (browser)

[Back to overview](../README.md)

Use a JavaScript bundler such as Vite in an existing browser application; a bare npm package import does not work directly in a standalone HTML file without module resolution. Install the versioned npm package directly from Surge:

```sh
npm install algoliasearch@^5.68.0 https://getsurge.dev/sdk/getsurge-sdk-0.3.0.tgz
```

For a Vite application, set `.env.local` with your browser-visible public values:

```dotenv
VITE_SURGE_GATEWAY_URL=https://YOUR_GATEWAY_HOST
VITE_SURGE_GATEWAY_KEY=YOUR_PUBLIC_GATEWAY_KEY
VITE_ALGOLIA_APPLICATION_ID=YOUR_APPLICATION_ID
VITE_ALGOLIA_SEARCH_API_KEY=YOUR_SEARCH_ONLY_KEY
VITE_SURGE_SEARCH_INDEX=YOUR_STAGING_INDEX
```

Use a staging HTTPS origin approved for this gateway. Never put administrator keys or private Algolia origin credentials in browser code.

Add a minimal search form to `index.html`:

```html
<form id="search-form">
  <label for="query">Search products</label>
  <input id="query" value="example" />
  <button type="submit">Search</button>
</form>
<p id="status" role="status"></p>
<ul id="hits"></ul>
<script type="module" src="/src/main.js"></script>
```

Create `src/main.js`:

```js
import { createSearchClient } from 'getsurge-sdk';

const client = createSearchClient({
  endpoint: import.meta.env.VITE_SURGE_GATEWAY_URL,
  gatewayKey: import.meta.env.VITE_SURGE_GATEWAY_KEY,
    applicationId: import.meta.env.VITE_ALGOLIA_APPLICATION_ID,
    searchApiKey: import.meta.env.VITE_ALGOLIA_SEARCH_API_KEY,
    allowedIndices: [import.meta.env.VITE_SURGE_SEARCH_INDEX],
});
const form = document.querySelector('#search-form');
const query = document.querySelector('#query');
const status = document.querySelector('#status');
const hits = document.querySelector('#hits');
let current;

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  current?.abort();
  const controller = new AbortController();
  current = controller;
  status.textContent = 'Searching…';

  try {
    const response = await client.search([
      {
        indexName: import.meta.env.VITE_SURGE_SEARCH_INDEX,
        query: query.value,
        hitsPerPage: 10,
      },
    ], { signal: controller.signal });
    if (current !== controller) return;
    const result = response.results[0];
    if (!result?.hits) throw new Error('Search result unavailable');
    hits.replaceChildren(...result.hits.map((hit) => {
      const item = document.createElement('li');
      item.textContent = String(hit.name ?? hit.objectID ?? '');
      return item;
    }));
    status.textContent = `${result.nbHits ?? result.hits.length} results`;
  } catch {
    if (current !== controller || controller.signal.aborted) return;
    hits.replaceChildren();
    status.textContent = 'Search unavailable. Try again later.';
  }
});
```

The example avoids inserting untrusted hit content as HTML and cancels previous searches when a new one is submitted. Deploy it on the approved staging origin, click Search and check the onboarding status in the Surge portal.

If you cannot use a bundler or the SDK is unavailable, you can use the [HTTP API](http-api.md) directly with browser Fetch.
