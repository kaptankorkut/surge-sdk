import {createSearchClient, type BatchSearchResponse} from 'getsurge-sdk';
const client=createSearchClient({endpoint:'https://gateway.example',gatewayKey:'public',applicationId:'APP123',searchApiKey:'search',allowedIndices:['products']});
const result:BatchSearchResponse<{objectID:string;name:string}>=await client.search([{indexName:'products',query:'rose',hitsPerPage:5}]);
const name:string|undefined=result.results[0]?.hits?.[0]?.name;
await client.search([{indexName:'products',params:'query=rose'}]);
// @ts-expect-error facet operation is not supported
void client.search([{indexName:'products',type:'facet',facet:'color'}]);
// @ts-expect-error incorrect index type
void client.search([{indexName:123}]);
void name;
