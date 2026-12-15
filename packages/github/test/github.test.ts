import { describe, expect, it } from "vitest";
import { evaluationCommentMarker, publishEvaluation } from "../src/index.js";
import { parsePullRequestEvent, selectChangedMarkdownFiles, verifyGithubSignature } from "../src/webhooks.js";

const payload = { action: "opened", installation: { id: 123 }, repository: { id: 456, full_name: "ChefOuzo/damnproof" }, pull_request: { number: 7, head: { sha: "abcdef1234567" } } };

describe("GitHub integration boundary", () => {
  it("verifies a raw-body signature", async () => {
    const raw = JSON.stringify(payload);
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("secret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw))), (byte) => byte.toString(16).padStart(2, "0")).join("");
    expect(await verifyGithubSignature(raw, `sha256=${signature}`, "secret")).toBe(true);
    expect(await verifyGithubSignature(`${raw}!`, `sha256=${signature}`, "secret")).toBe(false);
  });

  it("parses only supported pull request events", () => {
    expect(parsePullRequestEvent("pull_request", "delivery", payload)?.pullRequestNumber).toBe(7);
    expect(parsePullRequestEvent("issues", "delivery", payload)).toBeUndefined();
    expect(selectChangedMarkdownFiles(["reports/a.md", "research/b.md", "src/app.ts", "../secrets.md", "/reports/c.md"])).toEqual(["reports/a.md", "research/b.md"]);
  });

  it("updates one stable comment and one Check Run", async () => {
    const calls: string[] = [];
    const client = {
      async upsertCheckRun() { calls.push("check"); },
      async listIssueComments() { return [{ id: 12, body: evaluationCommentMarker("ChefOuzo/damnproof", 7) }]; },
      async updateIssueComment() { calls.push("update"); },
      async createIssueComment() { calls.push("create"); },
      async listPullRequestFiles() { return []; },
      async getFile() { return ""; }
    };
    await publishEvaluation(client, "ChefOuzo/damnproof", 7, "abcdef1234567", { evaluationId: "eval", status: "pass", score: 100, findings: [], statistics: { filesChecked: 1, claimsChecked: 0, claimsSupported: 0, citationsChecked: 0, brokenCitations: 0, secretsFound: 0 }, metadata: { policyId: "research-report", policyVersion: "1", startedAt: "now", completedAt: "now" } }, "token");
    expect(calls).toEqual(["check", "update"]);
  });
});
