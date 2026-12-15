import type { CitationFetcher, FetchOutcome } from "./types.js";
import { isUnsafeUrl } from "./rules.js";

export type HostGuard = (hostname: string) => Promise<boolean>;

export type SafeFetcherOptions = {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  hostGuard?: HostGuard;
  fetchImpl?: typeof fetch;
  /** Test-only escape hatch for a loopback mock server; never enable in production. */
  allowUnsafeHosts?: Set<string>;
};

export class NativeCitationFetcher implements CitationFetcher {
  private readonly timeoutMs: number;
  private readonly maxBytes: number;
  private readonly maxRedirects: number;
  private readonly hostGuard?: HostGuard;
  private readonly fetchImpl: typeof fetch;
  private readonly allowUnsafeHosts: Set<string>;
  private readonly cache = new Map<string, FetchOutcome>();

  constructor(options: SafeFetcherOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.maxBytes = options.maxBytes ?? 500_000;
    this.maxRedirects = options.maxRedirects ?? 2;
    this.hostGuard = options.hostGuard;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.allowUnsafeHosts = options.allowUnsafeHosts ?? new Set();
  }

  async fetch(url: string): Promise<FetchOutcome> {
    const normalized = normalizeUrl(url);
    if (!normalized) return { ok: false, status: 0, error: "unsafe target" };
    const normalizedHost = new URL(normalized).hostname;
    if (isUnsafeUrl(normalized) && !this.allowUnsafeHosts.has(normalizedHost)) return { ok: false, status: 0, error: "unsafe target" };
    const cached = this.cache.get(normalized);
    if (cached) return { ...cached, retrievedAt: new Date().toISOString() };

    let current = normalized;
    let redirects = 0;
    try {
      while (true) {
        const target = new URL(current);
        if (this.hostGuard && await this.hostGuard(target.hostname)) return { ok: false, status: 0, error: "unsafe target" };
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        let response: Response;
        try {
          const fetchImpl = this.fetchImpl;
          response = await fetchImpl.call(globalThis, current, {
            redirect: "manual",
            signal: controller.signal,
            headers: { "user-agent": "DamnProof/0.1 (+https://damnproof.pages.dev)" }
          });
        } finally {
          clearTimeout(timer);
        }

        if (response.status >= 300 && response.status < 400) {
          if (redirects >= this.maxRedirects) return { ok: false, status: response.status, redirects, error: "redirect limit exceeded" };
          const location = response.headers.get("location");
          if (!location) return { ok: false, status: response.status, redirects, error: "redirect missing location" };
          const next = normalizeUrl(new URL(location, current).toString());
          const nextHost = next ? new URL(next).hostname : "";
          if (!next || (isUnsafeUrl(next) && !this.allowUnsafeHosts.has(nextHost))) return { ok: false, status: response.status, redirects, error: "unsafe redirect target" };
          current = next;
          redirects += 1;
          continue;
        }

        const contentType = response.headers.get("content-type") ?? "";
        if (contentType && !/(text\/|application\/(json|xml|javascript))/i.test(contentType)) {
          return { ok: false, status: response.status, contentType, redirects, error: "unsupported content type" };
        }
        const body = await readBoundedText(response, this.maxBytes);
        if (body === undefined) return { ok: false, status: response.status, contentType, redirects, error: "response too large" };
        const sanitized = /text\/html/i.test(contentType) ? sanitizeHtml(body) : body;
        const result: FetchOutcome = {
          ok: response.ok,
          status: response.status,
          contentType,
          body: sanitized,
          excerpt: sanitized.slice(0, 4000),
          contentHash: await sha256(sanitized),
          retrievedAt: new Date().toISOString(),
          redirects
        };
        this.cache.set(normalized, result);
        return result;
      }
    } catch (error) {
      return { ok: false, status: 0, redirects, error: error instanceof Error ? error.message : "fetch failed" };
    }
  }
}

export function normalizeUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol)) return undefined;
    if (url.username || url.password) return undefined;
    url.hash = "";
    if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) url.port = "";
    return url.toString();
  } catch {
    return undefined;
  }
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string | undefined> {
  if (!response.body) {
    const text = await response.text();
    return text.length <= maxBytes ? text : undefined;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(decoder.decode(next.value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return chunks.join("");
  } finally {
    reader.releaseLock();
  }
}

export function sanitizeHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

async function sha256(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
