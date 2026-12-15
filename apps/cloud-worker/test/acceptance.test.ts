import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { evaluateGithubJob } from "../src/evaluate.js";
import { publishEvaluation, type CheckRunInput, type Comment, type GitHubClient, type PullRequestFile } from "@damnproof/github";
import type { EvaluationResult } from "@damnproof/core";

const flawedPath = fileURLToPath(new URL("../../../tests/fixtures/github/flawed-report.md", import.meta.url));
const cleanPath = fileURLToPath(new URL("../../../tests/fixtures/github/clean-report.md", import.meta.url));

class FakeGithub implements GitHubClient {
  checks: CheckRunInput[] = [];
  comments: Comment[] = [];
  checkCreates = 0;
  checkUpdates = 0;
  commentCreates = 0;
  commentUpdates = 0;

  constructor(private readonly report: string, private readonly files: PullRequestFile[] = [{ filename: "reports/flawed.md", status: "modified" }, { filename: "src/app.ts", status: "modified" }]) {}
  async listPullRequestFiles(): Promise<PullRequestFile[]> { return this.files; }
  async getFile(): Promise<string> { return this.report; }
  async upsertCheckRun(_repository: string, input: CheckRunInput): Promise<void> {
    const existing = this.checks.find((check) => check.name === input.name && check.headSha === input.headSha);
    if (existing) { Object.assign(existing, input); this.checkUpdates += 1; } else { this.checks.push(input); this.checkCreates += 1; }
  }
  async listIssueComments(): Promise<Comment[]> { return this.comments; }
  async updateIssueComment(_repository: string, commentId: number, body: string): Promise<void> {
    const comment = this.comments.find((item) => item.id === commentId);
    if (comment) { comment.body = body; this.commentUpdates += 1; }
  }
  async createIssueComment(_repository: string, _pullRequestNumber: number, body: string): Promise<void> {
    this.comments.push({ id: this.comments.length + 1, body });
    this.commentCreates += 1;
  }
}

function fixtureFetcher() {
  return {
    async fetch(url: string) {
      if (url.includes("localhost")) throw new Error("localhost must not be fetched");
      if (url.includes("404")) return { ok: false, status: 404 };
      return { ok: true, status: 200, excerpt: "Revenue increased 12 percent in 2025.", retrievedAt: "2026-12-15T00:00:00.000Z", contentHash: "fixture" };
    }
  };
}

const message = {
  schemaVersion: 1 as const,
  tenantId: "tenant",
  installationId: "install",
  repositoryId: "repo",
  githubRepository: "ChefOuzo/damnproof",
  pullRequestNumber: 7,
  commitSha: "abcdef1234567",
  deliveryId: "delivery-1",
  changedFiles: [],
  policyId: "research-report",
  attempt: 0,
  limits: { maxFiles: 10, maxUrls: 10, maxDurationMs: 30_000, maxModelCalls: 5 }
};

describe("official vertical-slice acceptance fixture", () => {
  it("finds all required flawed-report problems and publishes one stable result", async () => {
    const report = await readFile(flawedPath, "utf8");
    const github = new FakeGithub(report);
    const result = await evaluateGithubJob(message, { github, token: "fixture-token", fetcher: fixtureFetcher() });
    const categories = new Set(result.findings.map((finding) => finding.category));
    for (const category of ["unsupported_claim", "broken_citation", "missing_citation", "secret", "unsafe_url"] as const) expect(categories.has(category)).toBe(true);
    expect(JSON.stringify(result)).not.toContain("ghp_123456789012345678901234567890");

    await publishEvaluation(github, message.githubRepository, message.pullRequestNumber, message.commitSha, result, "fixture-token");
    await publishEvaluation(github, message.githubRepository, message.pullRequestNumber, message.commitSha, result, "fixture-token");
    expect(github.checkCreates).toBe(1);
    expect(github.checkUpdates).toBe(1);
    expect(github.commentCreates).toBe(1);
    expect(github.commentUpdates).toBe(1);
    expect(github.comments).toHaveLength(1);
    expect(github.comments[0]?.body).toContain("damnproof:evaluation:ChefOuzo/damnproof:7");
    expect(github.comments[0]?.body).not.toContain("ghp_123456789012345678901234567890");
  });

  it("passes a clean report and ignores unrelated file changes", async () => {
    const report = await readFile(cleanPath, "utf8");
    const github = new FakeGithub(report, [{ filename: "src/app.ts", status: "modified" }]);
    const result = await evaluateGithubJob({ ...message, changedFiles: [] }, { github, token: "fixture-token", fetcher: fixtureFetcher() });
    expect(result.status).toBe("pass");
    expect(result.statistics.filesChecked).toBe(0);
  });
});
