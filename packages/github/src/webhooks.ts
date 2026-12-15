export type PullRequestEvent = {
  action: "opened" | "synchronize" | "reopened";
  deliveryId: string;
  installationId: number;
  repositoryId: number;
  repository: string;
  isPrivate: boolean;
  pullRequestNumber: number;
  commitSha: string;
};

export type InstallationEvent = {
  action: "created" | "deleted" | "suspend" | "unsuspend";
  installationId: number;
  accountGithubId: number;
  installerGithubId?: number;
};

const ALLOWED_ACTIONS = new Set<PullRequestEvent["action"]>(["opened", "synchronize", "reopened"]);

export async function verifyGithubSignature(rawBody: string, signature: string | null, secret: string): Promise<boolean> {
  if (!signature?.startsWith("sha256=") || !secret) return false;
  const expected = new Uint8Array(await globalThis.crypto.subtle.sign("HMAC", await globalThis.crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), new TextEncoder().encode(rawBody)));
  const actualHex = signature.slice("sha256=".length);
  if (!/^[a-f0-9]{64}$/i.test(actualHex)) return false;
  const actual = new Uint8Array(actualHex.match(/.{2}/g)!.map((byte) => Number.parseInt(byte, 16)));
  if (actual.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) difference |= expected[index] ^ actual[index];
  return difference === 0;
}

export function parsePullRequestEvent(eventName: string | null, deliveryId: string | null, value: unknown): PullRequestEvent | undefined {
  if (eventName !== "pull_request" || !deliveryId || !value || typeof value !== "object") return undefined;
  const payload = value as Record<string, unknown>;
  const action = payload.action;
  const installation = payload.installation;
  const repository = payload.repository;
  const pullRequest = payload.pull_request;
  if (typeof action !== "string" || !ALLOWED_ACTIONS.has(action as PullRequestEvent["action"]) || !installation || typeof installation !== "object" || !repository || typeof repository !== "object" || !pullRequest || typeof pullRequest !== "object") return undefined;
  const installationId = (installation as Record<string, unknown>).id;
  const repositoryId = (repository as Record<string, unknown>).id;
  const fullName = (repository as Record<string, unknown>).full_name;
  const isPrivate = (repository as Record<string, unknown>).private;
  const number = (pullRequest as Record<string, unknown>).number;
  const head = (pullRequest as Record<string, unknown>).head;
  const sha = head && typeof head === "object" ? (head as Record<string, unknown>).sha : undefined;
  if (typeof installationId !== "number" || typeof repositoryId !== "number" || typeof fullName !== "string" || !/^[^/]+\/[^/]+$/.test(fullName) || typeof number !== "number" || !Number.isInteger(number) || !sha || typeof sha !== "string" || !/^[a-f0-9]{7,64}$/i.test(sha)) return undefined;
  return { action: action as PullRequestEvent["action"], deliveryId, installationId, repositoryId, repository: fullName, isPrivate: isPrivate === true, pullRequestNumber: number, commitSha: sha };
}

export function parseInstallationEvent(eventName: string | null, value: unknown): InstallationEvent | undefined {
  if (eventName !== "installation" || !value || typeof value !== "object") return undefined;
  const payload = value as Record<string, unknown>;
  const action = payload.action;
  const installation = payload.installation;
  const account = installation && typeof installation === "object" ? (installation as Record<string, unknown>).account : undefined;
  const installationId = installation && typeof installation === "object" ? (installation as Record<string, unknown>).id : undefined;
  const accountGithubId = account && typeof account === "object" ? (account as Record<string, unknown>).id : undefined;
  const sender = payload.sender;
  const installerGithubId = sender && typeof sender === "object" ? (sender as Record<string, unknown>).id : undefined;
  if (!['created', 'deleted', 'suspend', 'unsuspend'].includes(String(action)) || typeof installationId !== "number" || typeof accountGithubId !== "number") return undefined;
  return { action: action as InstallationEvent["action"], installationId, accountGithubId, installerGithubId: typeof installerGithubId === "number" ? installerGithubId : undefined };
}

export function selectChangedMarkdownFiles(files: string[]): string[] {
  return [...new Set(files.filter((file) => /^(?:reports|research)\/(?!.*\.\.\/)[^\0]+\.md$/i.test(file) && !file.startsWith("/")))].slice(0, 100);
}
