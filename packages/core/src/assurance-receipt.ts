import { DEFAULT_ASSURANCE_LIMITATIONS, validateSignedReceiptShape } from "./assurance-schema.js";
import { sha256Text } from "./assurance-manifest.js";
import { canonicalJson } from "./assurance-json.js";
import { DEFAULT_ASSURANCE_POLICY, decideOverallStatus, hashAssurancePolicy, normalizeAssurancePolicy } from "./assurance-policy.js";
import { sanitizeFinding, uniqueStrings } from "./assurance-schema.js";
import { redactPotentialSecrets } from "./rules.js";
import type { AssuranceArtifact, AssurancePolicy, CheckerResult, PolicyDecision, ReceiptBody, ReplayMetadata, SignedReceipt, SigningKeyMaterial, TaskManifest, ToolEvent, ValidationIssue } from "./assurance-types.js";
import type { EvaluationResult } from "./types.js";

const ED25519 = { name: "Ed25519" } as const;

export async function generateSigningKey(keyId = `local:${globalThis.crypto.randomUUID()}`): Promise<SigningKeyMaterial> {
  const pair = await globalThis.crypto.subtle.generateKey(ED25519, true, ["sign", "verify"]);
  const privateKeyJwk = await globalThis.crypto.subtle.exportKey("jwk", pair.privateKey);
  const publicKeyJwk = await globalThis.crypto.subtle.exportKey("jwk", pair.publicKey);
  return { keyId, privateKeyJwk, publicKeyJwk };
}

export async function createReceiptBody(input: {
  manifest: TaskManifest;
  artifacts: AssuranceArtifact[];
  toolEvents?: ToolEvent[];
  checkerResults: CheckerResult[];
  startedAt?: string;
  completedAt?: string;
  runId?: string;
  replay?: ReplayMetadata;
  accountability?: TaskManifest["accountability"];
  limitations?: string[];
  policy?: AssurancePolicy;
  policyHash?: string;
  decision?: PolicyDecision;
  provenance?: { packageName?: string; packageVersion?: string; gitCommitSha?: string };
}): Promise<ReceiptBody> {
  const startedAt = input.startedAt ?? new Date().toISOString();
  const completedAt = input.completedAt ?? new Date().toISOString();
  const policy = normalizeAssurancePolicy(input.policy ?? DEFAULT_ASSURANCE_POLICY);
  const policyHash = input.policyHash ?? await hashAssurancePolicy(policy);
  const decision = input.decision ?? await decideOverallStatus({ results: input.checkerResults, policy, policyHash });
  const evaluation = input.checkerResults.find((result) => result.evaluation)?.evaluation;
  const artifactRecords = await Promise.all(input.artifacts.map(async (artifact) => ({
    path: artifact.path,
    sha256: await sha256Text(artifact.content),
    bytes: new TextEncoder().encode(artifact.content).byteLength,
    ...(artifact.kind ? { kind: artifact.kind } : {})
  })));
  const checkers = input.checkerResults.map((result) => ({
    pluginId: result.pluginId,
    pluginVersion: result.pluginVersion,
    status: result.status,
    findings: result.findings.map(sanitizeFinding),
    ...(result.metadata ? { metadata: sanitizeMetadata(result.metadata) } : {})
  }));
  const body: ReceiptBody = {
    schemaVersion: "damnproof.receipt.v0",
    receiptId: `receipt_${globalThis.crypto.randomUUID()}`,
    task: input.manifest,
    overallStatus: decision.overallStatus,
    policy: { policyId: policy.policyId, policyVersion: policy.policyVersion, policyHash, snapshot: policy },
    decision,
    provenance: {
      package: { name: input.provenance?.packageName ?? "damnproof", version: input.provenance?.packageVersion ?? "0.1.0" },
      coreSchemaVersions: { evidence: "damnproof.evidence.v0", taskManifest: "damnproof.task-manifest.v0", receipt: "damnproof.receipt.v0" },
      plugins: input.checkerResults.map((result) => ({ pluginId: result.pluginId, pluginVersion: result.pluginVersion })),
      ...(input.provenance?.gitCommitSha ? { gitCommitSha: input.provenance.gitCommitSha } : {})
    },
    run: {
      runId: input.runId ?? `run_${globalThis.crypto.randomUUID()}`,
      startedAt,
      completedAt,
      ...(input.replay ? { replay: sanitizeReplayMetadata(input.replay) } : {}),
      accountability: input.accountability ?? input.manifest.accountability,
      artifacts: artifactRecords,
      toolEvents: (input.toolEvents ?? []).map((event) => ({
        tool: event.tool,
        action: event.action,
        ...(event.status ? { status: event.status } : {}),
        ...(event.resultHash ? { resultHash: event.resultHash } : {}),
        ...(event.timestamp ? { timestamp: event.timestamp } : {})
      }))
    },
    checkers,
    ...(evaluation ? {
      evidence: {
        schemaVersion: "damnproof.evidence.v0" as const,
        task: {
          taskId: input.manifest.taskId,
          title: input.manifest.title,
          instructionsHash: input.manifest.instructionsHash,
          requiredDeliverables: input.manifest.requiredDeliverables.filter((item) => item.required !== false).map((item) => item.path)
        },
        evaluation: {
          status: evaluation.status,
          score: evaluation.score,
          statistics: evaluation.statistics,
          metadata: sanitizeEvaluationMetadata(evaluation.metadata)
        },
        findings: evaluation.findings.map(sanitizeFinding),
        limitations: uniqueStrings([...DEFAULT_ASSURANCE_LIMITATIONS, ...(input.limitations ?? [])])
      }
    } : {}),
    limitations: uniqueStrings([...DEFAULT_ASSURANCE_LIMITATIONS, ...(input.limitations ?? []), ...input.manifest.limitations])
  };
  return body;
}

export async function signReceipt(body: ReceiptBody, key: SigningKeyMaterial): Promise<SignedReceipt> {
  const encoded = new TextEncoder().encode(canonicalJson(body));
  const privateKey = await globalThis.crypto.subtle.importKey("jwk", key.privateKeyJwk, ED25519, false, ["sign"]);
  const signature = await globalThis.crypto.subtle.sign(ED25519, privateKey, encoded);
  return {
    body,
    signature: {
      algorithm: "Ed25519",
      keyId: key.keyId,
      publicKeyJwk: key.publicKeyJwk,
      signedBodyHash: await sha256Text(canonicalJson(body)),
      value: toBase64Url(new Uint8Array(signature))
    }
  };
}

export async function verifySignedReceipt(receipt: SignedReceipt): Promise<{ valid: boolean; issues: string[] }> {
  const shapeIssues = validateSignedReceiptShape(receipt);
  if (shapeIssues.length > 0) return { valid: false, issues: shapeIssues.map((issue) => `${issue.path} ${issue.message}`) };
  const bodyJson = canonicalJson(receipt.body);
  const bodyHash = await sha256Text(bodyJson);
  if (bodyHash !== receipt.signature.signedBodyHash) return { valid: false, issues: ["signedBodyHash does not match receipt body"] };
  try {
    const publicKey = await globalThis.crypto.subtle.importKey("jwk", receipt.signature.publicKeyJwk, ED25519, false, ["verify"]);
    const valid = await globalThis.crypto.subtle.verify(ED25519, publicKey, fromBase64Url(receipt.signature.value) as BufferSource, new TextEncoder().encode(bodyJson));
    return valid ? { valid: true, issues: [] } : { valid: false, issues: ["Ed25519 signature is invalid"] };
  } catch {
    return { valid: false, issues: ["receipt public key or signature encoding is invalid"] };
  }
}

function sanitizeMetadata(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, typeof item === "string" ? redactPotentialSecrets(item) : item]));
}

function sanitizeEvaluationMetadata(value: EvaluationResult["metadata"]): EvaluationResult["metadata"] {
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, typeof item === "string" ? redactPotentialSecrets(item) : item])) as EvaluationResult["metadata"];
}

function sanitizeReplayMetadata(value: ReplayMetadata): ReplayMetadata {
  return {
    recordingId: redactPotentialSecrets(value.recordingId),
    modelLabel: redactPotentialSecrets(value.modelLabel),
    ...(value.provider ? { provider: redactPotentialSecrets(value.provider) } : {}),
    ...(value.temperature !== undefined ? { temperature: value.temperature } : {}),
    createdAt: redactPotentialSecrets(value.createdAt),
    ...(value.notes ? { notes: redactPotentialSecrets(value.notes) } : {})
  };
}

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

export type { ValidationIssue };
