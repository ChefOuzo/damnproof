import { describe, expect, it } from "vitest";
import { evaluateGithubJob } from "../src/evaluate.js";

describe("GitHub evaluation worker", () => {
  it("checks only selected Markdown reports and publishes an upsertable result", async () => {
    const calls: string[] = [];
    const github = {
      async listPullRequestFiles() { return [{ filename: "reports/example.md", status: "modified" }, { filename: "src/app.ts", status: "modified" }]; },
      async getFile() { return `# Report\n\nRevenue increased 43% in 2025 [source](https://example.com/source).\n\n## Sources\n\n## Limitations\n\n- Small fixture.`; },
      async upsertCheckRun() { calls.push("check"); },
      async listIssueComments() { return []; },
      async updateIssueComment() { calls.push("update"); },
      async createIssueComment() { calls.push("create"); }
    };
    const result = await evaluateGithubJob({ schemaVersion: 1, tenantId: "tenant", installationId: "install", repositoryId: "repo", githubRepository: "ChefOuzo/damnproof", pullRequestNumber: 7, commitSha: "abcdef1234567", deliveryId: "delivery", changedFiles: ["reports/example.md"], policyId: "research-report", attempt: 0, limits: { maxFiles: 10, maxUrls: 10, maxDurationMs: 30_000, maxModelCalls: 5 } }, { github, token: "token", fetcher: { async fetch() { return { ok: true, status: 200, excerpt: "Revenue increased.", retrievedAt: "now" }; } } });
    expect(result.status).toBe("pass");
    expect(result.statistics.filesChecked).toBe(1);
    expect(calls).toEqual([]);
  });
});
