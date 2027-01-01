import type { SearchParamsObject } from "algoliasearch/lite";

export type SearchRequest =
  | (SearchParamsObject & { indexName: string; type?: never; params?: never })
  | { indexName: string; params: string | SearchParamsObject; type?: never };
export type SearchInput = readonly SearchRequest[] | { requests: readonly SearchRequest[] };
export type SearchResult<T = Record<string, unknown>> = {
  hits?: T[]; nbHits?: number; page?: number; nbPages?: number;
  hitsPerPage?: number; processingTimeMS?: number; query?: string; params?: string;
  message?: string; status?: number; [field: string]: unknown;
};
export type BatchSearchResponse<T = Record<string, unknown>> = {
  results: SearchResult<T>[]; [field: string]: unknown;
};

export interface SearchClientOptions {
  endpoint: string;
  gatewayKey: string;
  applicationId: string;
  searchApiKey: string;
  /** @deprecated Optional local-only restriction. Never transmitted to Surge. */
  allowedIndices?: readonly string[];
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
  allowInsecureLocalhost?: boolean;
  /** Optional direct search client; only called for explicit 502/504, never BUSY or retry-after. */
  fallback?: { search(input: SearchInput): Promise<unknown> };
}
export interface SearchOptions { signal?: AbortSignal; searchApiKey?: string }
export type SurgeSearchErrorKind = "http" | "network" | "timeout" | "aborted" | "response";

export class SurgeSearchError extends Error {
  constructor(
    readonly kind: SurgeSearchErrorKind,
    message: string,
    readonly status?: number,
    readonly cacheStatus?: string,
  ) {
    super(message);
    this.name = "SurgeSearchError";
  }
}

const validKey = (key: unknown, max: number): key is string =>
  typeof key === "string" && key.length <= max && /^[\x21-\x7e]+$/.test(key);

export function configuration(options: SearchClientOptions) {
  const endpoint = new URL(options.endpoint);
  const local = options.allowInsecureLocalhost && ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (!/^https?:\/\/[^\s/?#\\@%]+\/?$/i.test(options.endpoint) ||
      (endpoint.protocol !== "https:" && !(local && endpoint.protocol === "http:"))) {
    throw new TypeError("Gateway must be an HTTPS origin (HTTP loopback requires opt-in)");
  }
  if (!validKey(options.gatewayKey, 512)) throw new TypeError("Invalid public gateway key");
  if (!/^[a-zA-Z0-9]{1,64}$/.test(options.applicationId ?? "")) throw new TypeError("Invalid Algolia application ID");
  if (!validKey(options.searchApiKey, 4096)) throw new TypeError("Invalid search-only key");
  const indices = options.allowedIndices;
  if (indices !== undefined && (!Array.isArray(indices) || !indices.length || indices.length > 100 ||
      new Set(indices).size !== indices.length || indices.some(i => !validIndex(i)))) {
    throw new TypeError("Invalid local index restriction");
  }
  const timeoutMs = options.timeoutMs ?? 6000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new TypeError("Invalid timeout");
  if (options.fetch !== undefined && typeof options.fetch !== "function") throw new TypeError("Invalid fetch");
  if (options.fallback !== undefined && typeof options.fallback?.search !== "function") throw new TypeError("Invalid fallback");
  return { ...options, endpoint, timeoutMs, allowedIndices: indices ? [...indices] : undefined };
}

export function searchKey(key: unknown): string {
  if (!validKey(key, 4096)) throw new TypeError("Invalid search-only key");
  return key;
}

function validIndex(value:unknown):value is string {
  return typeof value === "string" && /^[^\x00-\x1f\x7f/\\*?#]{1,256}$/.test(value) && ![".","..","constructor","prototype","__proto__"].includes(value);
}

export function batch(input: SearchInput, indices?: readonly string[]) {
  const requests = Array.isArray(input) ? input : input && Object.keys(input).length === 1 ? (input as {requests: readonly SearchRequest[]}).requests : undefined;
  if (!Array.isArray(requests) || requests.length < 1 || requests.length > 50 ||
      requests.some(r => !r || typeof r !== "object" || !validIndex(r.indexName) || (indices !== undefined && !indices.includes(r.indexName)) || Object.hasOwn(r, "type"))) {
    throw new TypeError("Provide 1–50 ordinary searches with valid index names");
  }
  return { requests: [...requests] };
}

export function response<T>(value: unknown, count: number): BatchSearchResponse<T> {
  const result = value as BatchSearchResponse<T>;
  if (!result || !Array.isArray(result.results) || result.results.length !== count ||
      result.results.some(r => !r || typeof r !== "object" || Array.isArray(r) || (Object.hasOwn(r, "hits") && !Array.isArray(r.hits)))) {
    throw new SurgeSearchError("response", "Invalid search response");
  }
  return result;
}

