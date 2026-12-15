import type { CitationFetcher, FetchOutcome } from "./types.js";
import { isUnsafeUrl } from "./rules.js";

export class NativeCitationFetcher implements CitationFetcher {
  constructor(private readonly timeoutMs = 5000, private readonly maxBytes = 500_000) {}

  async fetch(url: string): Promise<FetchOutcome> {
    if (isUnsafeUrl(url)) return { ok: false, status: 0, error: "unsafe target" };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(url, {
        redirect: "manual",
        signal: controller.signal,
        headers: { "user-agent": "DamnProof/0.1 (+https://damnproof.pages.dev)" }
      });
      const body = await response.text();
      if (body.length > this.maxBytes) return { ok: false, status: response.status, error: "response too large" };
      return { ok: response.ok, status: response.status, contentType: response.headers.get("content-type") ?? undefined, body };
    } catch (error) {
      return { ok: false, status: 0, error: error instanceof Error ? error.message : "fetch failed" };
    } finally {
      clearTimeout(timer);
    }
  }
}
