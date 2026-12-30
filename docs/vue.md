# Vue 3 browser integration

[Back to overview](../README.md)

Install the versioned npm package directly from Surge:

```sh
npm install algoliasearch@^5.68.0 https://getsurge.dev/sdk/getsurge-sdk-0.3.0.tgz
```

For a Vue + Vite + TypeScript app, configure `.env.local`:

```dotenv
VITE_SURGE_GATEWAY_URL=https://YOUR_GATEWAY_HOST
VITE_SURGE_GATEWAY_KEY=YOUR_PUBLIC_GATEWAY_KEY
VITE_ALGOLIA_APPLICATION_ID=YOUR_APPLICATION_ID
VITE_ALGOLIA_SEARCH_API_KEY=YOUR_SEARCH_ONLY_KEY
VITE_SURGE_SEARCH_INDEX=YOUR_STAGING_INDEX
```

The values are browser-visible. Use only a public gateway key and an approved public staging index. Ensure your app runs on the approved HTTPS origin.

Create `src/components/SurgeSearch.vue`:

```vue
<script setup lang="ts">
import { ref, watch } from 'vue';
import { createSearchClient } from 'getsurge-sdk';

type Product = { objectID: string; name: string };
const client = createSearchClient({
  endpoint: import.meta.env.VITE_SURGE_GATEWAY_URL,
  gatewayKey: import.meta.env.VITE_SURGE_GATEWAY_KEY,
    applicationId: import.meta.env.VITE_ALGOLIA_APPLICATION_ID,
    searchApiKey: import.meta.env.VITE_ALGOLIA_SEARCH_API_KEY,
    allowedIndices: [import.meta.env.VITE_SURGE_SEARCH_INDEX],
});
const query = ref('example');
const hits = ref<Product[]>([]);
const status = ref('Searching…');

watch(query, (value, _previous, onCleanup) => {
  const controller = new AbortController();
  let active = true;
  status.value = 'Searching…';
  const timer = window.setTimeout(async () => {
    try {
      const response = await client.search<Product>([
        {
          indexName: import.meta.env.VITE_SURGE_SEARCH_INDEX,
          query: value,
          hitsPerPage: 10,
        },
      ], { signal: controller.signal });
      if (!active) return;
      const result = response.results[0];
      if (!result?.hits) throw new Error('Search result unavailable');
      hits.value = result.hits;
      status.value = `${result.nbHits ?? result.hits.length} results`;
    } catch {
      if (active && !controller.signal.aborted) {
        hits.value = [];
        status.value = 'Search unavailable. Try again later.';
      }
    }
  }, 250);
  onCleanup(() => {
    active = false;
    window.clearTimeout(timer);
    controller.abort();
  });
}, { immediate: true });
</script>

<template>
  <main>
    <label>
      Search products
      <input v-model="query" />
    </label>
    <p role="status">{{ status }}</p>
    <ul>
      <li v-for="hit in hits" :key="hit.objectID">{{ hit.name }}</li>
    </ul>
  </main>
</template>
```

Mount the component in your application's `App.vue` or a staging page. The watcher cancels stale work and guards against out-of-order responses; render only fields your application needs. For Nuxt with server-side data fetching, prefer a server endpoint using the [Node.js guide](node.md) instead of exposing configuration unnecessarily.

A successful staging search should appear in the Surge portal's onboarding status. This guide is for plain Vue search, not a Vue InstantSearch drop-in replacement.
