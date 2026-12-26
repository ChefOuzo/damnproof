import { redactPotentialSecrets } from "./rules.js";
import type { TaskManifest, TaskManifestDraft, ValidationIssue } from "./assurance-types.js";

const HASH_PATTERN = /^[a-f0-9]{64}$/;

export async function sha256Text(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return toHex(new Uint8Array(digest));
}

export async function createTaskManifest(input: TaskManifestDraft): Promise<TaskManifest> {
  const normalized: TaskManifest = {
    ...input,
    schemaVersion: "damnproof.task-manifest.v0",
    instructionsHash: await sha256Text(input.instructions),
    requiredDeliverables: input.requiredDeliverables.map((item) => ({ ...item, required: item.required !== false })),
    allowedTools: [...input.allowedTools].sort(),
    forbiddenActions: [...input.forbiddenActions].sort(),
    limitations: input.limitations.map(redactPotentialSecrets)
  };
  const issues = validateTaskManifest(normalized);
  if (issues.length > 0) throw new Error(`Invalid task manifest: ${issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`);
  return normalized;
}

export async function verifyTaskManifestInstructions(manifest: TaskManifest): Promise<boolean> {
  return (await sha256Text(manifest.instructions)) === manifest.instructionsHash;
}

export function validateTaskManifest(value: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!isRecord(value)) return [{ path: "$", message: "must be an object" }];
  if (value.schemaVersion !== "damnproof.task-manifest.v0") issues.push({ path: "$.schemaVersion", message: "must be damnproof.task-manifest.v0" });
  for (const field of ["taskId", "title", "instructions", "instructionsHash"] as const) if (typeof value[field] !== "string" || !value[field]) issues.push({ path: `$.${field}`, message: "must be a non-empty string" });
  if (typeof value.instructionsHash === "string" && !HASH_PATTERN.test(value.instructionsHash)) issues.push({ path: "$.instructionsHash", message: "must be a SHA-256 hex digest" });
  if (!Array.isArray(value.requiredDeliverables) || value.requiredDeliverables.some((item) => !isRecord(item) || typeof item.path !== "string" || !item.path || typeof item.description !== "string")) issues.push({ path: "$.requiredDeliverables", message: "must contain deliverable objects with path and description" });
  for (const field of ["allowedTools", "forbiddenActions", "limitations"] as const) if (!Array.isArray(value[field]) || value[field].some((item) => typeof item !== "string")) issues.push({ path: `$.${field}`, message: "must be an array of strings" });
  if (!isRecord(value.passThreshold)) issues.push({ path: "$.passThreshold", message: "must be an object" });
  else if (value.passThreshold.minimumScore !== undefined && (typeof value.passThreshold.minimumScore !== "number" || value.passThreshold.minimumScore < 0 || value.passThreshold.minimumScore > 100)) issues.push({ path: "$.passThreshold.minimumScore", message: "must be between 0 and 100" });
  if (value.accountability !== undefined && !isRecord(value.accountability)) issues.push({ path: "$.accountability", message: "must be an object" });
  if (value.expectedArtifactHashes !== undefined && (!isRecord(value.expectedArtifactHashes) || Object.values(value.expectedArtifactHashes).some((hash) => typeof hash !== "string" || !HASH_PATTERN.test(hash)))) issues.push({ path: "$.expectedArtifactHashes", message: "must map paths to SHA-256 hex digests" });
  if (value.reference !== undefined && (!isRecord(value.reference) || typeof value.reference.expectedPath !== "string" || !value.reference.expectedPath || typeof value.reference.targetPath !== "string" || !value.reference.targetPath || !["exact", "normalized"].includes(String(value.reference.match)))) issues.push({ path: "$.reference", message: "must include expectedPath, targetPath, and exact or normalized match" });
  if (value.grounding !== undefined && (!isRecord(value.grounding) || typeof value.grounding.passagesPath !== "string" || !value.grounding.passagesPath || (value.grounding.targetPaths !== undefined && (!Array.isArray(value.grounding.targetPaths) || value.grounding.targetPaths.some((path) => typeof path !== "string" || !path))) || (value.grounding.minOverlapTokens !== undefined && (typeof value.grounding.minOverlapTokens !== "number" || !Number.isInteger(value.grounding.minOverlapTokens) || value.grounding.minOverlapTokens < 1)))) issues.push({ path: "$.grounding", message: "must include a passagesPath and valid grounding options" });
  if (value.toolLogRequired !== undefined && typeof value.toolLogRequired !== "boolean") issues.push({ path: "$.toolLogRequired", message: "must be a boolean" });
  return issues;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
