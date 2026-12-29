/** Ordinary search parameters forwarded to the configured provider. */
export type SearchParameters = Record<string, unknown>;

/** Legacy Algolia-shaped request; `params` can contain an encoded query string or object. */
export interface LegacySearchRequest {
  indexName: string;
  params: string | SearchParameters;
  type?: never;
}

/** Modern flattened Algolia-shaped request. Do not mix flat fields and `params`. */
export type FlatSearchRequest = SearchParameters & {
  indexName: string;
  params?: never;
  type?: never;
  query?: string;
};

export type SearchRequest = LegacySearchRequest | FlatSearchRequest;
export type SearchInput = readonly SearchRequest[] | { requests: readonly SearchRequest[] };

/** Provider extensions are passed through. Some provider results can omit fields (e.g. errors). */
export interface SearchResult<THit = Record<string, unknown>> {
  hits?: THit[];
  nbHits?: number;
  page?: number;
  nbPages?: number;
  hitsPerPage?: number;
  processingTimeMS?: number;
  query?: string;
  params?: string;
  message?: string;
  status?: number;
  [field: string]: unknown;
}

/** The raw provider response; result ordering and metadata are preserved. */
export interface BatchSearchResponse<THit = Record<string, unknown>> {
  results: SearchResult<THit>[];
  [field: string]: unknown;
}

export type SurgeSearchErrorKind = "http" | "network" | "timeout" | "aborted" | "response";

/** A bounded diagnostic which never echoes gateway keys or response bodies. */
export class SurgeSearchError extends Error {
  readonly kind: SurgeSearchErrorKind;
  readonly status?: number;
  readonly cacheStatus?: string;
  constructor(kind: SurgeSearchErrorKind, message: string, details?: { status?: number; cacheStatus?: string }) {
    super(message);
    this.name = "SurgeSearchError";
    this.kind = kind;
    this.status = details?.status;
    this.cacheStatus = details?.cacheStatus;
  }
}

export interface SearchClientOptions {
  /** HTTPS gateway origin, e.g. https://search.example.com; never the provider admin endpoint. */
  endpoint: string;
  /** Project public gateway identifier; never a private admin or origin API key. */
  gatewayKey: string;
  /** Algolia application ID; required for managed gateways. */
  applicationId?: string;
  /** Search-only key, never an admin/write key. Forwarded on every request. */
  searchApiKey?: string;
  /** Complete, explicit list of permitted indices used on the first successful search. */
  allowedIndices?: readonly string[];
  /** Request deadline including response body parsing. Default 6000 ms. */
  timeoutMs?: number;
  /** Fetch override, e.g. for testing. The default uses the runtime's global Fetch API. */
  fetch?: typeof globalThis.fetch;
  /** Explicitly allow plain HTTP only on localhost, 127.0.0.1 or ::1. */
  allowInsecureLocalhost?: boolean;
  /** Opt-in fallback on an explicit HTTP 502/504 only. Not a complete Algolia adapter. */
  fallback?: { search: (requests: SearchInput) => Promise<unknown> };
}

export interface SearchOptions {
  signal?: AbortSignal;
  /** Override the search-only key for this request, for example after key rotation. */
  searchApiKey?: string;
}

export interface SearchClient {
  search<THit = Record<string, unknown>>(requests: SearchInput, options?: SearchOptions): Promise<BatchSearchResponse<THit>>;
}

function gatewayOrigin(endpoint: string, local: boolean): string {
  if (typeof endpoint !== "string" || endpoint.trim() !== endpoint) throw new TypeError("Invalid gateway endpoint");
  let url: URL;
  try { url = new URL(endpoint); }
  catch { throw new TypeError("Invalid gateway endpoint"); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && loopback && url.protocol === "http:")) {
    throw new TypeError("Gateway endpoint must use HTTPS (HTTP loopback requires explicit opt-in)");
  }
  // Check spelling as well as parsed structure, rejecting query/hash/path/credentials,
  // including URL-parser tricks with empty queries, backslashes, or dot segments.
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      !/^https?:\/\/[^\s/?#\\@%]+\/?$/i.test(endpoint)) {
    throw new TypeError("Gateway endpoint must be an origin without credentials, path, query, or fragment");
  }
  return url.origin;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateParams(value: unknown): boolean {
  if (typeof value === "string") {
    const keys = new Set<string>();
    for (const [k] of new URLSearchParams(value)) {
      if (keys.has(k) || k === "type" || k === "indexName" || k === "params") return false;
      keys.add(k);
    }
    return true;
  }
  return isRecord(value) && !["type", "indexName", "params"].some(k => Object.hasOwn(value, k));
}

function validateBatch(input: SearchInput): { requests: readonly SearchRequest[] } {
  const requests = Array.isArray(input) ? input : isRecord(input) && Object.keys(input).length === 1 ? input.requests : undefined;
  if (!Array.isArray(requests) || requests.length < 1 || requests.length > 50) {
    throw new TypeError("Search requires a batch of 1–50 requests");
  }
  for (const item of requests) {
    if (!isRecord(item) || typeof item.indexName !== "string" || !item.indexName.trim() || Object.hasOwn(item, "type")) {
      throw new TypeError("Each request must specify an indexName and ordinary search parameters");
    }
    if (item.params !== undefined && (Object.keys(item).some(k => k !== "indexName" && k !== "params") || !validateParams(item.params))) {
      throw new TypeError("Invalid legacy search params or mixed legacy and flat parameters");
    }
  }
  return { requests };
}

function parseBatchResponse<THit>(value: unknown, count: number): BatchSearchResponse<THit> {
  if (!isRecord(value) || !Array.isArray(value.results) || value.results.length !== count ||
      !value.results.every(item => isRecord(item) && (!Object.hasOwn(item, "hits") || Array.isArray(item.hits)))) {
    throw new SurgeSearchError("response", "Gateway returned an invalid search response");
  }
  return value as unknown as BatchSearchResponse<THit>;
}

const knownCacheStatuses = new Set(["HIT", "MISS", "COALESCED", "STALE", "BYPASS", "BUSY"]);

function normalizeCacheStatus(value: string | null): string | undefined {
  const status = value?.toUpperCase().trim();
  return status && knownCacheStatuses.has(status) ? status : undefined;
}

/** A minimal batch-search client, not a full Algolia or InstantSearch client. */
export function createSearchClient(options: SearchClientOptions): SearchClient {
  const base = gatewayOrigin(options.endpoint, options.allowInsecureLocalhost === true);
  const key = options.gatewayKey;
  if (typeof key !== "string" || !key || key.length > 512 || /[^\x21-\x7e]/.test(key)) {
    throw new TypeError("A valid public gateway key is required");
  }
  const applicationId = options.applicationId;
  const defaultSearchKey = options.searchApiKey;
  const hasAlgolia = applicationId !== undefined || defaultSearchKey !== undefined || options.allowedIndices !== undefined;
  const validSearchKey = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 4096 && /^[\x21-\x7e]+$/.test(value);
  let indexHeader: string | undefined;
  if (hasAlgolia) {
    if (typeof applicationId !== "string" || !/^[a-zA-Z0-9]{1,64}$/.test(applicationId)) throw new TypeError("Invalid Algolia application ID");
    if (defaultSearchKey !== undefined && !validSearchKey(defaultSearchKey)) throw new TypeError("Invalid Algolia search-only key");
    const indices = options.allowedIndices;
    if (!Array.isArray(indices) || indices.length < 1 || indices.length > 100 ||
        indices.some(i => typeof i !== "string" || !i || i.length > 256 || /[\x00-\x1f\x7f/\\*?#]/.test(i) || i === "." || i === "..") ||
        new Set(indices).size !== indices.length) throw new TypeError("An explicit list of unique staging indices is required");
    indexHeader = JSON.stringify(indices).replace(/[^\x20-\x7e]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
    if (new TextEncoder().encode(indexHeader).byteLength > 8192) throw new TypeError("Allowed indices header exceeds 8192 bytes");
  }
  const timeoutMs = options.timeoutMs ?? 6000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw new TypeError("timeoutMs must be an integer from 1 to 120000");
  }
  const overrideFetch = options.fetch;
  const fallback = options.fallback;
  if (overrideFetch !== undefined && typeof overrideFetch !== "function") throw new TypeError("fetch must be a function");
  if (fallback !== undefined && (typeof fallback !== "object" || fallback === null || typeof fallback.search !== "function")) {
    throw new TypeError("fallback must implement search");
  }

  async function search<THit = Record<string, unknown>>(requests: SearchInput, opts: SearchOptions = {}): Promise<BatchSearchResponse<THit>> {
    const body = validateBatch(requests);
    const headers: Record<string, string> = { "content-type": "application/json", "x-gateway-key": key };
    if (hasAlgolia) {
      const searchKey = opts.searchApiKey ?? defaultSearchKey;
      if (!validSearchKey(searchKey)) throw new TypeError("A valid Algolia search-only key is required");
      headers["x-algolia-application-id"] = applicationId!;
      headers["x-algolia-api-key"] = searchKey;
      headers["x-gateway-allowed-indices"] = indexHeader!;
    } else if (opts.searchApiKey !== undefined) throw new TypeError("Algolia application ID and indices are required");
    let encoded: string;
    try { encoded = JSON.stringify(body); }
    catch { throw new TypeError("Search parameters must be JSON serializable"); }
    if (new TextEncoder().encode(encoded).byteLength > 128 * 1024) throw new TypeError("Search request exceeds 128 KiB");
    const callerSignal = opts.signal;
    if (callerSignal?.aborted) throw new SurgeSearchError("aborted", "Search was cancelled");
    const transport = overrideFetch ?? globalThis.fetch;
    if (typeof transport !== "function") throw new SurgeSearchError("network", "Fetch API is unavailable");
    const controller = new AbortController();
    let timedOut = false;
    const onCancel = () => controller.abort();
    callerSignal?.addEventListener("abort", onCancel, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const abortError = () => callerSignal?.aborted
      ? new SurgeSearchError("aborted", "Search was cancelled")
      : new SurgeSearchError("timeout", "Search deadline exceeded");
    let attemptFallback = false;
    let parsed: BatchSearchResponse<THit> | undefined;
    try {
      if (callerSignal?.aborted) onCancel();
      const response = await transport(base + "/1/indexes/*/queries", {
        method: "POST",
        headers,
        body: encoded,
        signal: controller.signal,
        credentials: "omit",
        redirect: "error",
        cache: "no-store"
      });
      if (controller.signal.aborted) throw abortError();
      if (!response.ok) {
        const cacheStatus = normalizeCacheStatus(response.headers.get("x-gateway-cache"));
        // Fail closed on ambiguous transport errors, timeouts, 503s, rate limits,
        // disallowed origin/auth and BUSY; no automatic retry or fallback stampede.
        attemptFallback = fallback !== undefined && (response.status === 502 || response.status === 504) &&
          cacheStatus !== "BUSY" && !response.headers.has("retry-after");
        void response.body?.cancel().catch(() => undefined);
        if (!attemptFallback) {
          throw new SurgeSearchError("http", `Gateway HTTP ${response.status}`, { status: response.status, cacheStatus });
        }
      } else {
        let value: unknown;
        try { value = await response.json(); }
        catch { if (controller.signal.aborted) throw abortError(); throw new SurgeSearchError("response", "Gateway returned invalid JSON"); }
        if (controller.signal.aborted) throw abortError();
        parsed = parseBatchResponse<THit>(value, body.requests.length);
      }
    } catch (error) {
      if (callerSignal?.aborted || timedOut) throw abortError();
      if (error instanceof SurgeSearchError) throw error;
      throw new SurgeSearchError("network", "Gateway request failed");
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCancel);
    }
    if (attemptFallback && fallback) {
      if (callerSignal?.aborted) throw new SurgeSearchError("aborted", "Search was cancelled");
      // A fallback is explicit application code, not a retry controlled by this SDK.
      // Its own transport/cancellation/deadline policy belongs to that application.
      const result = await fallback.search(requests);
      if (callerSignal?.aborted) throw new SurgeSearchError("aborted", "Search was cancelled");
      return parseBatchResponse<THit>(result, body.requests.length);
    }
    return parsed!;
  }
  return { search };
}
