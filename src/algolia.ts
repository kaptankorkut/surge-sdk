import { liteClient, type SearchMethodParams } from "algoliasearch/lite";
import { batch, configuration, response, searchKey, SurgeSearchError } from "./core.js";
import type { BatchSearchResponse, SearchClientOptions, SearchInput, SearchOptions } from "./core.js";

const cacheStatuses = new Set(["HIT", "MISS", "COALESCED", "STALE", "BYPASS", "BUSY", "FALLBACK"]);

/** The official Algolia v5 Lite client owns search serialization and deserialization. */
export function createSearchClient(options: SearchClientOptions) {
  const config = configuration(options);
  const getAllConfiguration = () => ({
    provider: "algolia" as const,
    endpoint: config.endpoint.origin,
    applicationId: config.applicationId,
    allowedIndices: [...config.allowedIndices],
    timeoutMs: config.timeoutMs,
    fallbackEnabled: !!config.fallback,
  });

  async function search<T = Record<string, unknown>>(input: SearchInput, opts: SearchOptions = {}): Promise<BatchSearchResponse<T>> {
    const body = batch(input, config.allowedIndices);
    const key = searchKey(opts.searchApiKey ?? config.searchApiKey);
    const deadline = new AbortController();
    const abort = () => deadline.abort();
    if (opts.signal?.aborted) throw new SurgeSearchError("aborted", "Search was cancelled");
    opts.signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, config.timeoutMs);
    let fallbackEligible = false;
    let sent = false;
    try {
      const client = liteClient(config.applicationId, key, {
        hosts: [{ url: config.endpoint.hostname, protocol: config.endpoint.protocol === "https:" ? "https" : "http",
          ...(config.endpoint.port ? { port: Number(config.endpoint.port) } : {}), accept: "read" }],
        authMode: "WithinHeaders",
        baseHeaders: { "content-type": "application/json", "x-gateway-key": config.gatewayKey, "x-gateway-allowed-indices": config.indexHeader },
        requestIdChannel: "queryParameters",
        maxRateLimitRetries: 0,
        // A tiny transport guard: one approved destination, one attempt, no credentials in redirects.
        // Algolia still builds the URL, headers, body and typed result through its own client.
        requester: {
          async send(request) {
            const url = new URL(request.url);
            if (sent || url.origin !== config.endpoint.origin || request.method !== "POST" ||
                url.pathname !== "/1/indexes/*/queries" || url.searchParams.has("x-algolia-api-key")) {
              throw new SurgeSearchError("network", "Unexpected gateway request");
            }
            sent = true;
            if (typeof request.data !== "string" || new TextEncoder().encode(request.data).length > 128 * 1024) {
              throw new SurgeSearchError("http", "Search request exceeds 128 KiB", 413);
            }
            const result = await (config.fetch ?? globalThis.fetch)(url.href, {
              method: request.method, headers: request.headers, body: request.data,
              signal: deadline.signal, redirect: "error", credentials: "omit", cache: "no-store",
            });
            if (!result.ok) {
              const cache = result.headers.get("x-gateway-cache")?.toUpperCase().trim();
              const cacheStatus = cache && cacheStatuses.has(cache) ? cache : undefined;
              fallbackEligible = [502, 504].includes(result.status) && cacheStatus !== "BUSY" && !result.headers.has("retry-after");
              if (result.body) void result.body.cancel().catch(() => undefined);
              throw new SurgeSearchError("http", "Gateway HTTP " + result.status, result.status, cacheStatus);
            }
            return { status: result.status, content: await result.text(), isTimedOut: false };
          },
        },
      });
      // Object form preserves legacy encoded params instead of spreading them into v5 fields.
      const result = await client.search<T>(body as SearchMethodParams, { cacheable: false });
      if (deadline.signal.aborted) throw new SurgeSearchError("timeout", "Search deadline exceeded");
      return response<T>(result, body.requests.length);
    } catch (error) {
      if (opts.signal?.aborted) throw new SurgeSearchError("aborted", "Search was cancelled");
      if (deadline.signal.aborted) throw new SurgeSearchError("timeout", "Search deadline exceeded");
      if (!fallbackEligible || !config.fallback) {
        if (error instanceof SurgeSearchError) throw error;
        if (error instanceof Error && error.name === "DeserializationError") throw new SurgeSearchError("response", "Invalid search response");
        throw new SurgeSearchError("network", "Gateway request failed");
      }
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", abort);
    }
    // Explicit, application-owned fallback: never automatic for timeouts, 429, 503 or BUSY.
    try {
      const result = await config.fallback!.search(input);
      if (opts.signal?.aborted) throw new SurgeSearchError("aborted", "Search was cancelled");
      return response<T>(result, body.requests.length);
    } catch (error) {
      if (error instanceof SurgeSearchError) throw error;
      throw new SurgeSearchError("network", "Fallback search failed");
    }
  }

  return { search, getAllConfiguration };
}
export type SearchClient = ReturnType<typeof createSearchClient>;
