import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import api from "../../cloud-api/src/index.js";
import evaluator from "../src/index.js";
import type { CheckRunInput, Comment, GitHubClient, PullRequestFile } from "@damnproof/github";

const flawedPath = fileURLToPath(new URL("../../../tests/fixtures/github/flawed-report.md", import.meta.url));

function fakeDb() {
  const jobs = new Map<string, { id: string; repository_id: string; delivery_id: string; commit_sha: string; payload_json: string; status: string }>();
  return {
    prepare(sql: string) {
      let values: unknown[] = [];
      return {
        bind(...args: unknown[]) { values = args; return this; },
        async first<T>() {
          if (sql.includes("SELECT 1")) return { ok: 1 } as T;
          if (sql.includes("FROM jobs") && sql.includes("repository_id = ?")) return [...jobs.values()].find((job) => job.repository_id === String(values[1]) && job.commit_sha === String(values[2])) as T ?? null;
          if (sql.includes("FROM jobs")) return [...jobs.values()].find((job) => job.delivery_id === String(values[1])) as T ?? null;
          return null;
        },
        async all<T>() { return { results: [] as T[] }; },
        async run() {
          if (sql.includes("INSERT OR IGNORE INTO jobs")) {
            const id = String(values[0]);
            if (jobs.has(id) || [...jobs.values()].some((job) => job.repository_id === String(values[2]) && job.commit_sha === String(values[4]))) return { success: true, meta: { changes: 0 } };
            jobs.set(id, { id, repository_id: String(values[2]), delivery_id: String(values[3]), commit_sha: String(values[4]), payload_json: String(values[5]), status: "queued" });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.includes("UPDATE jobs SET status")) {
            const job = [...jobs.values()].find((item) => item.delivery_id === String(values[2]));
            if (job) job.status = "enqueued";
          }
          return { success: true, meta: { changes: 1 } };
        }
      };
    }
  };
}

async function sign(raw: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("secret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw));
  return `sha256=${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

class FlowGithub implements GitHubClient {
  readonly report: string;
  readonly checks: CheckRunInput[] = [];
  readonly comments: Comment[] = [];
  constructor(report: string) { this.report = report; }
  async listPullRequestFiles(): Promise<PullRequestFile[]> { return [{ filename: "reports/flawed.md", status: "modified" }]; }
  async getFile(): Promise<string> { return this.report; }
  async upsertCheckRun(_repository: string, input: CheckRunInput): Promise<void> { this.checks.push(input); }
  async listIssueComments(): Promise<Comment[]> { return this.comments; }
  async updateIssueComment(_repository: string, id: number, body: string): Promise<void> { const comment = this.comments.find((item) => item.id === id); if (comment) comment.body = body; }
  async createIssueComment(_repository: string, _pullRequestNumber: number, body: string): Promise<void> { this.comments.push({ id: 1, body }); }
}

describe("signed webhook to evaluator vertical slice", () => {
  it("accepts one delivery, deduplicates replay, and publishes one check/comment", async () => {
    const db = fakeDb();
    const queued: unknown[] = [];
    const raw = JSON.stringify({ action: "opened", installation: { id: 123 }, repository: { id: 456, full_name: "ChefOuzo/damnproof" }, pull_request: { number: 7, head: { sha: "abcdef1234567" } } });
    const makeRequest = async () => new Request("https://api.example/webhooks/github", { method: "POST", body: raw, headers: { "x-github-event": "pull_request", "x-github-delivery": "delivery-1", "x-hub-signature-256": await sign(raw) } });
    const env = { DB: db as never, EVALUATIONS: { async send(message: unknown) { queued.push(message); } }, ENVIRONMENT: "test", GITHUB_WEBHOOK_SECRET: "secret" };
    expect((await api.fetch(await makeRequest(), env)).status).toBe(202);
    expect((await api.fetch(await makeRequest(), env)).status).toBe(202);
    expect(queued).toHaveLength(1);

    const github = new FlowGithub(await readFile(flawedPath, "utf8"));
    let acked = 0;
    let retried = 0;
    await evaluator.queue({ queue: "test", messages: [{ body: queued[0], ack() { acked += 1; }, retry() { retried += 1; } }] }, { ENVIRONMENT: "test", githubClient: github, githubToken: "fixture-token", fetcher: { async fetch(url: string) { if (url.includes("404")) return { ok: false, status: 404 }; if (url.includes("localhost")) throw new Error("unsafe URL was fetched"); return { ok: true, status: 200, excerpt: "Revenue increased 12 percent in 2025.", retrievedAt: "2026-12-15T00:00:00.000Z" }; } } });
    expect(acked).toBe(1);
    expect(retried).toBe(0);
    expect(github.checks).toHaveLength(1);
    expect(github.comments).toHaveLength(1);
    expect(github.comments[0]?.body).not.toContain("ghp_123456789012345678901234567890");
  });
});
