import { createServer, type Server } from "node:http";
import { describe, expect, it, afterEach } from "vitest";
import { NativeCitationFetcher, defaultResearchReportPolicy, evaluate, type CitationFetcher, type Policy } from "../src/index.js";
import { MockProvider } from "../../providers/src/index.js";

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

async function startMockServer(): Promise<{ url: string; server: Server }> {
  const server = createServer((request, response) => {
    if (request.url === "/redirect") {
      response.writeHead(302, { location: "/safe" });
      response.end();
      return;
    }
    if (request.url === "/huge") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("x".repeat(200));
      return;
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<script>ignore me</script><p>Revenue increased 12 percent.</p>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  servers.push(server);
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock server did not bind");
  return { url: `http://127.0.0.1:${address.port}`, server };
}

describe("Phase 2 safe evidence and provider path", () => {
  it("follows bounded redirects and strips executable HTML", async () => {
    const { url } = await startMockServer();
    const fetcher = new NativeCitationFetcher({ allowUnsafeHosts: new Set(["127.0.0.1"]), maxRedirects: 1 });
    const result = await fetcher.fetch(`${url}/redirect`);
    expect(result.ok).toBe(true);
    expect(result.body).toContain("Revenue increased 12 percent.");
    expect(result.body).not.toContain("ignore me");
    expect(result.redirects).toBe(1);
    expect(result.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("cuts off an oversized response before returning it", async () => {
    const { url } = await startMockServer();
    const fetcher = new NativeCitationFetcher({ allowUnsafeHosts: new Set(["127.0.0.1"]), maxBytes: 32 });
    const result = await fetcher.fetch(`${url}/huge`);
    expect(result.ok).toBe(false);
    expect(result.error).toBe("response too large");
  });

  it("caches normalized URLs", async () => {
    const { url } = await startMockServer();
    let calls = 0;
    const fetcher = new NativeCitationFetcher({
      allowUnsafeHosts: new Set(["127.0.0.1"]),
      fetchImpl: async (...args) => { calls += 1; return fetch(...args); }
    });
    await fetcher.fetch(`${url}/safe#one`);
    await fetcher.fetch(`${url}/safe#two`);
    expect(calls).toBe(1);
  });

  it("routes a structured unsupported claim into a policy finding", async () => {
    const policy: Policy = { ...defaultResearchReportPolicy, provider: { enabled: true, send_content: "explicit-consent" } };
    const fetcher: CitationFetcher = { async fetch() { return { ok: true, status: 200, excerpt: "Revenue increased 12 percent.", retrievedAt: "2026-12-15T00:00:00.000Z", contentHash: "hash" }; } };
    const provider = new MockProvider(() => ({ verdict: "unsupported", confidence: 0.96, reason: "The source says 12 percent, not 43 percent.", evidenceExcerpt: "Revenue increased 12 percent." }));
    const result = await evaluate({ path: "report.md", content: `# Report\n\nRevenue increased 43% in 2025 [source](https://example.com/source).\n\n## Sources\n\n## Limitations\n\n- Small fixture.` }, policy, { fetcher, provider, providerConsent: true });
    expect(result.status).toBe("fail");
    expect(result.statistics.claimsSupported).toBe(0);
    expect(result.findings.some((finding) => finding.category === "unsupported_claim")).toBe(true);
    expect(provider.calls).toHaveLength(1);
  });
});
