import type { EvaluationResult } from "@damnproof/core";

export type PullRequestFile = { filename: string; status: string; sha?: string };
export type CheckRunInput = { name: string; headSha: string; conclusion: "success" | "failure" | "neutral"; title: string; summary: string };
export type Comment = { id: number; body?: string };
type CheckRun = { id: number; name?: string };

export interface GitHubClient {
  listPullRequestFiles(repository: string, pullRequestNumber: number, token: string): Promise<PullRequestFile[]>;
  getFile(repository: string, path: string, ref: string, token: string): Promise<string>;
  upsertCheckRun(repository: string, input: CheckRunInput, token: string): Promise<void>;
  listIssueComments(repository: string, pullRequestNumber: number, token: string): Promise<Comment[]>;
  updateIssueComment(repository: string, commentId: number, body: string, token: string): Promise<void>;
  createIssueComment(repository: string, pullRequestNumber: number, body: string, token: string): Promise<void>;
}

export class GithubApiClient implements GitHubClient {
  constructor(private readonly fetchImpl: typeof fetch = fetch, private readonly apiBase = "https://api.github.com") {}

  async listPullRequestFiles(repository: string, pullRequestNumber: number, token: string): Promise<PullRequestFile[]> {
    return this.request<PullRequestFile[]>(`/repos/${repository}/pulls/${pullRequestNumber}/files?per_page=100`, "GET", token);
  }

  async getFile(repository: string, path: string, ref: string, token: string): Promise<string> {
    const value = await this.request<{ content?: string; encoding?: string }>(`/repos/${repository}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`, "GET", token);
    if (value.encoding !== "base64" || typeof value.content !== "string") throw new Error("GitHub file response is not base64 content");
    return decodeBase64(value.content);
  }

  async upsertCheckRun(repository: string, input: CheckRunInput, token: string): Promise<void> {
    const existing = await this.request<{ check_runs?: CheckRun[] }>(`/repos/${repository}/commits/${encodeURIComponent(input.headSha)}/check-runs?per_page=100`, "GET", token);
    const body = { name: input.name, head_sha: input.headSha, status: "completed", conclusion: input.conclusion, output: { title: input.title, summary: input.summary } };
    const run = existing.check_runs?.find((item) => item.name === input.name);
    if (run) await this.request(`/repos/${repository}/check-runs/${run.id}`, "PATCH", token, body);
    else await this.request(`/repos/${repository}/check-runs`, "POST", token, body);
  }

  async listIssueComments(repository: string, pullRequestNumber: number, token: string): Promise<Comment[]> {
    return this.request<Comment[]>(`/repos/${repository}/issues/${pullRequestNumber}/comments?per_page=100`, "GET", token);
  }

  async updateIssueComment(repository: string, commentId: number, body: string, token: string): Promise<void> {
    await this.request(`/repos/${repository}/issues/comments/${commentId}`, "PATCH", token, { body });
  }

  async createIssueComment(repository: string, pullRequestNumber: number, body: string, token: string): Promise<void> {
    await this.request(`/repos/${repository}/issues/${pullRequestNumber}/comments`, "POST", token, { body });
  }

  private async request<T = unknown>(path: string, method: string, token: string, body?: unknown): Promise<T> {
    const fetchImpl = this.fetchImpl;
    const response = await fetchImpl.call(globalThis, `${this.apiBase}${path}`, { method, headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "x-github-api-version": "2022-11-28", "user-agent": "DamnProof/0.1" }, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "x-github-api-version": "2022-11-28", "user-agent": "DamnProof/0.1", "content-type": "application/json" } }) });
    if (!response.ok) throw new Error(`GitHub API ${response.status}`);
    if (response.status === 204) return undefined as T;
    return await response.json() as T;
  }
}

export function decodeBase64(value: string): string {
  const normalized = value.replace(/\s+/g, "");
  const binary = atob(normalized);
  return new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)));
}

export function evaluationCommentMarker(repository: string, pullRequestNumber: number): string {
  return `<!-- damnproof:evaluation:${repository}:${pullRequestNumber} -->`;
}

export async function publishEvaluation(client: GitHubClient, repository: string, pullRequestNumber: number, commitSha: string, result: EvaluationResult, token: string): Promise<void> {
  const conclusion = result.status === "pass" ? "success" : result.status === "warn" ? "neutral" : "failure";
  const summary = result.findings.length === 0 ? "No evidence problems were found." : result.findings.map((finding) => `- ${finding.severity.toUpperCase()} [${finding.category.replace(/_/g, " ")}] ${safeCommentText(finding.file)}:${finding.lineStart ?? "?"} — ${safeCommentText(finding.message, 600)}`).join("\n").slice(0, 5_000);
  await client.upsertCheckRun(repository, { name: "DamnProof", headSha: commitSha, conclusion, title: `DamnProof ${result.status.toUpperCase()}`, summary }, token);
  const marker = evaluationCommentMarker(repository, pullRequestNumber);
  const body = `${marker}\n## DamnProof ${result.status.toUpperCase()}\n\n${summary}\n\nDamnProof flags evidence gaps; it does not guarantee truth.`.slice(0, 6_000);
  const comments = await client.listIssueComments(repository, pullRequestNumber, token);
  const existing = comments.find((comment) => comment.body?.includes(marker));
  if (existing) await client.updateIssueComment(repository, existing.id, body, token);
  else await client.createIssueComment(repository, pullRequestNumber, body, token);
}

function safeCommentText(value: string, max = 1_000): string {
  return value.replace(/[\\`*_#[\]<>|]/g, "\\$&").replace(/https?:\/\//gi, "http[s]://").slice(0, max);
}

export type GithubAppAuthOptions = { appId: string; privateKeyPem: string; fetchImpl?: typeof fetch; now?: () => number };

export class GithubAppAuthenticator {
  constructor(private readonly options: GithubAppAuthOptions) {}

  async installationToken(installationId: number): Promise<string> {
    if (!this.options.appId || !this.options.privateKeyPem) throw new Error("CONFIGURATION_REQUIRED: GitHub App credentials");
    const jwt = await this.createJwt();
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const response = await fetchImpl.call(globalThis, `https://api.github.com/app/installations/${installationId}/access_tokens`, { method: "POST", headers: { accept: "application/vnd.github+json", authorization: `Bearer ${jwt}`, "x-github-api-version": "2022-11-28", "user-agent": "DamnProof/0.1" } });
    if (!response.ok) throw new Error(`GitHub installation token HTTP ${response.status}`);
    const payload = await response.json() as { token?: string };
    if (!payload.token) throw new Error("GitHub installation token missing");
    return payload.token;
  }

  private async createJwt(): Promise<string> {
    const now = Math.floor((this.options.now ?? (() => Date.now()))() / 1000);
    const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const payload = base64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: this.options.appId }));
    const key = await globalThis.crypto.subtle.importKey("pkcs8", pemToDer(this.options.privateKeyPem), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    const signature = await globalThis.crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${payload}`));
    return `${header}.${payload}.${base64url(new Uint8Array(signature))}`;
  }
}

function pemToDer(pem: string): ArrayBuffer {
  const match = pem.match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/);
  if (!match) throw new Error("Invalid GitHub App private key PEM");
  const body = match[2].replace(/\s/g, "");
  const binary = atob(body);
  const der = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (match[1] === "PRIVATE KEY") return der.buffer as ArrayBuffer;
  if (match[1] === "RSA PRIVATE KEY") return wrapPkcs1InPkcs8(der).buffer as ArrayBuffer;
  throw new Error("Unsupported GitHub App private key PEM type");
}

function wrapPkcs1InPkcs8(pkcs1: Uint8Array): Uint8Array {
  const algorithm = der(0x30, concat(der(0x06, Uint8Array.from([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01])), der(0x05, new Uint8Array())));
  return der(0x30, concat(der(0x02, Uint8Array.from([0])), algorithm, der(0x04, pkcs1)));
}

function der(tag: number, value: Uint8Array): Uint8Array {
  return concat(Uint8Array.from([tag]), derLength(value.length), value);
}

function derLength(length: number): Uint8Array {
  if (length < 0x80) return Uint8Array.from([length]);
  const bytes: number[] = [];
  for (let value = length; value > 0; value = Math.floor(value / 256)) bytes.unshift(value & 0xff);
  return Uint8Array.from([0x80 | bytes.length, ...bytes]);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}

function base64url(value: string | Uint8Array): string {
  let binary = typeof value === "string" ? value : String.fromCharCode(...value);
  if (typeof value === "string") binary = btoa(value);
  else binary = btoa(binary);
  return binary.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
