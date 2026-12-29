import { createSearchClient, SurgeSearchError, type SearchClient, type BatchSearchResponse, type SearchInput } from 'getsurge-sdk';

type Product = { objectID: string; name: string };
const client: SearchClient = createSearchClient({ endpoint: 'https://staging-gateway.example.com', gatewayKey: 'public' });
const requests: SearchInput = [{ indexName: 'products', query: 'rose' }, { indexName: 'products', params: 'query=rose' }];
const typed: BatchSearchResponse<Product> = await client.search<Product>(requests);
const name: string | undefined = typed.results[0]?.hits?.[0]?.name;
// @ts-expect-error unsupported facet type
void client.search([{ indexName: 'products', type: 'facet', query: 'rose' }]);
// @ts-expect-error invalid indexName type
void client.search([{ indexName: 123, query: 'rose' }]);
const status: number | undefined = new SurgeSearchError('http','error').status;
void [name, status];
