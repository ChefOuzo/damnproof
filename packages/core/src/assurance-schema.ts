import { redactPotentialSecrets } from "./rules.js";
import type { CheckerResult, EvidenceDocument, ReceiptBody, SignedReceipt, TaskManifest, ValidationIssue } from "./assurance-types.js";
import type { EvaluationResult, Finding } from "./types.js";

export const DEFAULT_ASSURANCE_LIMITATIONS = [
  "Signed receipts prove record integrity, not the truth of the world, legal compliance, or the quality of an AI system.",
  "Evidence checks only inspect the supplied artifacts and reachable sources allowed by the selected policy.",
  "Offline citation checks do not establish that a source is currently reachable or unchanged."
];

export function toEvidenceDocument(result: EvaluationResult, manifest: TaskManifest, extraLimitations: string[] = []): EvidenceDocument {
  return {
    schemaVersion: "damnproof.evidence.v0",
    task: {
      taskId: manifest.taskId,
      title: manifest.title,
      instructionsHash: manifest.instructionsHash,
      requiredDeliverables: manifest.requiredDeliverables.filter((item) => item.required !== false).map((item) => item.path)
    },
    evaluation: {
      status: result.status,
      score: result.score,
      statistics: result.statistics,
      metadata: result.metadata
    },
    findings: result.findings.map(sanitizeFinding),
    limitations: uniqueStrings([...DEFAULT_ASSURANCE_LIMITATIONS, ...manifest.limitations, ...extraLimitations])
  };
}

export function validateEvidenceDocument(value: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!isRecord(value)) return [{ path: "$", message: "must be an object" }];
  if (value.schemaVersion !== "damnproof.evidence.v0") issues.push({ path: "$.schemaVersion", message: "must be damnproof.evidence.v0" });
  if (!isRecord(value.task)) issues.push({ path: "$.task", message: "must be an object" });
  else {
    for (const field of ["taskId", "title", "instructionsHash"] as const) if (typeof value.task[field] !== "string" || !value.task[field]) issues.push({ path: `$.task.${field}`, message: "must be a non-empty string" });
    if (!Array.isArray(value.task.requiredDeliverables) || value.task.requiredDeliverables.some((item) => typeof item !== "string")) issues.push({ path: "$.task.requiredDeliverables", message: "must be an array of strings" });
  }
  if (!isRecord(value.evaluation)) issues.push({ path: "$.evaluation", message: "must be an object" });
  else if (!["pass", "warn", "fail", "error"].includes(String(value.evaluation.status))) issues.push({ path: "$.evaluation.status", message: "must be a known evaluation status" });
  if (!Array.isArray(value.findings)) issues.push({ path: "$.findings", message: "must be an array" });
  if (!Array.isArray(value.limitations) || value.limitations.some((item) => typeof item !== "string")) issues.push({ path: "$.limitations", message: "must be an array of strings" });
  return issues;
}

export function validateSignedReceiptShape(value: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!isRecord(value)) return [{ path: "$", message: "must be an object" }];
  if (!isRecord(value.body)) issues.push({ path: "$.body", message: "must be an object" });
  else {
    if (value.body.schemaVersion !== "damnproof.receipt.v0") issues.push({ path: "$.body.schemaVersion", message: "must be damnproof.receipt.v0" });
    if (typeof value.body.receiptId !== "string" || !value.body.receiptId) issues.push({ path: "$.body.receiptId", message: "must be a non-empty string" });
    if (value.body.overallStatus !== undefined && !["pass", "fail", "inconclusive"].includes(String(value.body.overallStatus))) issues.push({ path: "$.body.overallStatus", message: "must be pass, fail, or inconclusive" });
    if (!isRecord(value.body.task)) issues.push({ path: "$.body.task", message: "must be a task manifest" });
    if (value.body.policy !== undefined && (!isRecord(value.body.policy) || typeof value.body.policy.policyId !== "string" || typeof value.body.policy.policyVersion !== "string" || typeof value.body.policy.policyHash !== "string" || !isRecord(value.body.policy.snapshot))) issues.push({ path: "$.body.policy", message: "must include policyId, policyVersion, policyHash, and snapshot" });
    if (value.body.decision !== undefined && (!isRecord(value.body.decision) || !["pass", "fail", "inconclusive"].includes(String(value.body.decision.overallStatus)) || typeof value.body.decision.policyId !== "string" || typeof value.body.decision.policyHash !== "string" || !isRecord(value.body.decision.counts))) issues.push({ path: "$.body.decision", message: "must include an overallStatus, policy identity, and counts" });
    if (value.body.provenance !== undefined && (!isRecord(value.body.provenance) || !isRecord(value.body.provenance.package) || !isRecord(value.body.provenance.coreSchemaVersions) || !Array.isArray(value.body.provenance.plugins))) issues.push({ path: "$.body.provenance", message: "must include package, core schema versions, and plugin records" });
    if (!isRecord(value.body.run)) issues.push({ path: "$.body.run", message: "must be a run object" });
    else {
      for (const field of ["runId", "startedAt", "completedAt"] as const) if (typeof value.body.run[field] !== "string" || !value.body.run[field]) issues.push({ path: `$.body.run.${field}`, message: "must be a non-empty string" });
      if (value.body.run.replay !== undefined && (!isRecord(value.body.run.replay) || typeof value.body.run.replay.recordingId !== "string" || typeof value.body.run.replay.modelLabel !== "string" || typeof value.body.run.replay.createdAt !== "string")) issues.push({ path: "$.body.run.replay", message: "must include recordingId, modelLabel, and createdAt" });
      if (!Array.isArray(value.body.run.artifacts)) issues.push({ path: "$.body.run.artifacts", message: "must be an array" });
      if (!Array.isArray(value.body.run.toolEvents)) issues.push({ path: "$.body.run.toolEvents", message: "must be an array" });
    }
    if (!Array.isArray(value.body.checkers)) issues.push({ path: "$.body.checkers", message: "must be an array" });
    if (!Array.isArray(value.body.limitations) || value.body.limitations.some((item) => typeof item !== "string")) issues.push({ path: "$.body.limitations", message: "must be an array of strings" });
  }
  if (!isRecord(value.signature)) issues.push({ path: "$.signature", message: "must be an object" });
  else {
    if (value.signature.algorithm !== "Ed25519") issues.push({ path: "$.signature.algorithm", message: "must be Ed25519" });
    for (const field of ["keyId", "signedBodyHash", "value"] as const) if (typeof value.signature[field] !== "string" || !value.signature[field]) issues.push({ path: `$.signature.${field}`, message: "must be a non-empty string" });
    if (!isRecord(value.signature.publicKeyJwk)) issues.push({ path: "$.signature.publicKeyJwk", message: "must be a public JWK" });
  }
  return issues;
}

export function sanitizeFinding(finding: Finding): Finding {
  return {
    ...finding,
    message: redactPotentialSecrets(finding.message),
    remediation: finding.remediation ? redactPotentialSecrets(finding.remediation) : undefined,
    claimText: finding.claimText ? redactPotentialSecrets(finding.claimText) : undefined,
    evidence: finding.evidence?.map((item) => ({ ...item, sourceUrl: redactPotentialSecrets(item.sourceUrl), excerpt: redactPotentialSecrets(item.excerpt) }))
  };
}

export function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter(Boolean).map((value) => redactPotentialSecrets(value)))];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export type { CheckerResult, EvidenceDocument, ReceiptBody, SignedReceipt, TaskManifest };
