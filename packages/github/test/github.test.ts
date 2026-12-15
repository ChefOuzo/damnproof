import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { GithubAppAuthenticator, evaluationCommentMarker, publishEvaluation } from "../src/index.js";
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
    let checkSummary = "";
    const client = {
      async upsertCheckRun(_repository: string, input: { summary: string }) { calls.push("check"); checkSummary = input.summary; },
      async listIssueComments() { return [{ id: 12, body: evaluationCommentMarker("ChefOuzo/damnproof", 7) }]; },
      async updateIssueComment() { calls.push("update"); },
      async createIssueComment() { calls.push("create"); },
      async listPullRequestFiles() { return []; },
      async getFile() { return ""; }
    };
    await publishEvaluation(client, "ChefOuzo/damnproof", 7, "abcdef1234567", { evaluationId: "eval", status: "fail", score: 80, findings: [{ id: "finding", ruleId: "missing-citation", ruleVersion: "1.0.0", category: "missing_citation", severity: "medium", file: "report.md", lineStart: 2, lineEnd: 2, message: "Claim-like statement has no citation on this line.", remediation: "Add a source." }], statistics: { filesChecked: 1, claimsChecked: 0, claimsSupported: 0, citationsChecked: 0, brokenCitations: 0, secretsFound: 0 }, metadata: { policyId: "research-report", policyVersion: "1", startedAt: "now", completedAt: "now" } }, "token");
    expect(calls).toEqual(["check", "update"]);
    expect(checkSummary).toContain("[missing citation]");
  });

  it("accepts the RSA PKCS#1 PEM returned by GitHub App registration", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" } });
    let authorization = "";
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      authorization = String(new Headers(init?.headers).get("authorization"));
      return new Response(JSON.stringify({ token: "installation-token" }), { status: 201, headers: { "content-type": "application/json" } });
    });
    const token = await new GithubAppAuthenticator({ appId: "6230502", privateKeyPem: privateKey, fetchImpl }).installationToken(193207740);
    expect(token).toBe("installation-token");
    expect(authorization.startsWith("Bearer ey")).toBe(true);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});
