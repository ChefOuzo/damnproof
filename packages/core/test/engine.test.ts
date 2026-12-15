import { describe, expect, it } from "vitest";
import { evaluate, type CitationFetcher, defaultResearchReportPolicy } from "../src/index.js";

const fetcher: CitationFetcher = {
  async fetch(url) {
    if (url.includes("404")) return { ok: false, status: 404 };
    return { ok: true, status: 200, body: "A safe source." };
  }
};

const clean = `# Report\n\nThe source supports this claim [source](https://example.com/source).\n\n## Sources\n\n- Source referenced inline above.\n\n## Limitations\n\n- Small fixture.`;

describe("DamnProof deterministic evaluator", () => {
  it("passes a clean report", async () => {
    const result = await evaluate({ path: "report.md", content: clean }, defaultResearchReportPolicy, { fetcher });
    expect(result.status).toBe("pass");
    expect(result.statistics.brokenCitations).toBe(0);
  });

  it("flags broken citations", async () => {
    const result = await evaluate({ path: "report.md", content: clean.replace("example.com/source", "example.com/404") }, defaultResearchReportPolicy, { fetcher });
    expect(result.status).toBe("fail");
    expect(result.findings.some((finding) => finding.category === "broken_citation")).toBe(true);
  });

  it("blocks localhost without fetching it", async () => {
    let called = false;
    const localFetcher: CitationFetcher = { async fetch() { called = true; return { ok: true, status: 200 }; } };
    const result = await evaluate({ path: "report.md", content: clean.replaceAll("https://example.com/source", "http://localhost:8080/private") }, defaultResearchReportPolicy, { fetcher: localFetcher });
    expect(result.findings.some((finding) => finding.category === "unsafe_url")).toBe(true);
    expect(called).toBe(false);
  });

  it("redacts secrets from findings", async () => {
    const secret = "ghp_123456789012345678901234567890";
    const result = await evaluate({ path: "report.md", content: `${clean}\n\napi_key=${secret}` }, defaultResearchReportPolicy, { fetcher });
    expect(result.findings.some((finding) => finding.category === "secret")).toBe(true);
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it("warns on a claim without a citation", async () => {
    const result = await evaluate({ path: "report.md", content: `# Report\n\nRevenue increased 43% in 2025.\n\n## Sources\n\n## Limitations\n\nNone.` }, defaultResearchReportPolicy, { fetcher });
    expect(result.status).toBe("warn");
    expect(result.findings.some((finding) => finding.category === "missing_citation")).toBe(true);
  });
});
