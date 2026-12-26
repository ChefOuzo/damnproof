import { sha256Text } from "./assurance-manifest.js";
import { canonicalJson } from "./assurance-json.js";
import { redactPotentialSecrets } from "./rules.js";
import type { AssurancePolicy, CheckerResult, PolicyDecision, TaskManifest } from "./assurance-types.js";
import type { Finding, Severity } from "./types.js";

const SEVERITIES: Severity[] = ["critical", "high", "medium", "low", "info"];
const EFFECTS = ["block", "warn", "ignore"] as const;

export const DEFAULT_ASSURANCE_POLICY: AssurancePolicy = {
  schemaVersion: "damnproof.policy.v0",
  policyId: "default-strict-local",
  policyVersion: "0.1.0",
  enabledModules: ["evidence", "security", "execution", "authorization", "reference", "grounding"],
  severityEffects: { critical: "block", high: "block", medium: "warn", low: "warn", info: "ignore" },
  requireToolLog: true,
  missingToolLog: "inconclusive",
  insufficientEvidence: "inconclusive",
  humanException: { enabled: false }
};

export function validateAssurancePolicy(value: unknown): Array<{ path: string; message: string }> {
  const issues: Array<{ path: string; message: string }> = [];
  if (!isRecord(value)) return [{ path: "$", message: "must be an object" }];
  if (value.schemaVersion !== "damnproof.policy.v0") issues.push({ path: "$.schemaVersion", message: "must be damnproof.policy.v0" });
  for (const field of ["policyId", "policyVersion"] as const) if (typeof value[field] !== "string" || !value[field]) issues.push({ path: `$.${field}`, message: "must be a non-empty string" });
  if (!Array.isArray(value.enabledModules) || value.enabledModules.some((module) => typeof module !== "string" || !module)) issues.push({ path: "$.enabledModules", message: "must be an array of non-empty strings" });
  const severityEffects = value.severityEffects;
  if (!isRecord(severityEffects)) issues.push({ path: "$.severityEffects", message: "must define block, warn, or ignore for every severity" });
  else if (SEVERITIES.some((severity) => !EFFECTS.includes(String(severityEffects[severity]) as typeof EFFECTS[number]))) issues.push({ path: "$.severityEffects", message: "must define block, warn, or ignore for every severity" });
  if (typeof value.requireToolLog !== "boolean") issues.push({ path: "$.requireToolLog", message: "must be a boolean" });
  if (!["fail", "inconclusive"].includes(String(value.missingToolLog))) issues.push({ path: "$.missingToolLog", message: "must be fail or inconclusive" });
  if (!["block", "inconclusive"].includes(String(value.insufficientEvidence))) issues.push({ path: "$.insufficientEvidence", message: "must be block or inconclusive" });
  if (!isRecord(value.humanException) || typeof value.humanException.enabled !== "boolean") issues.push({ path: "$.humanException", message: "must include an enabled boolean" });
  return issues;
}

export function normalizeAssurancePolicy(value: AssurancePolicy): AssurancePolicy {
  const issues = validateAssurancePolicy(value);
  if (issues.length) throw new Error(`Invalid assurance policy: ${issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`);
  return {
    ...value,
    enabledModules: [...value.enabledModules].sort(),
    severityEffects: { ...value.severityEffects },
    humanException: { enabled: value.humanException.enabled }
  };
}

export async function hashAssurancePolicy(policy: AssurancePolicy): Promise<string> {
  return await sha256Text(canonicalJson(normalizeAssurancePolicy(policy)));
}

export async function decideOverallStatus(input: { results: CheckerResult[]; policy: AssurancePolicy; policyHash?: string }): Promise<PolicyDecision> {
  const policy = normalizeAssurancePolicy(input.policy);
  const policyHash = input.policyHash ?? await hashAssurancePolicy(policy);
  const findings = input.results.flatMap((result) => result.findings);
  const insufficientEvidence = findings.filter((finding) => finding.category === "insufficient_evidence");
  const policyDeniedMissingLog = input.results.some((result) => result.pluginId === "policy" && result.metadata?.reason === "missing-tool-log" && result.metadata.disposition === "fail");
  const blockingFindings = findings.filter((finding) => {
    if (policyDeniedMissingLog && finding.category === "insufficient_evidence") return true;
    if (finding.category === "insufficient_evidence") return policy.insufficientEvidence === "block";
    return policy.severityEffects[finding.severity] === "block";
  });
  const warnings = findings.filter((finding) => finding.category !== "insufficient_evidence" && policy.severityEffects[finding.severity] === "warn");
  const overallStatus = blockingFindings.length > 0
    ? "fail"
    : insufficientEvidence.length > 0
      ? "inconclusive"
      : "pass";
  return {
    overallStatus,
    policyId: policy.policyId,
    policyVersion: policy.policyVersion,
    policyHash,
    counts: { blockingFindings: blockingFindings.length, warnings: warnings.length, insufficientEvidence: insufficientEvidence.length }
  };
}

export function createMissingToolLogResult(policy: AssurancePolicy, manifest: TaskManifest, toolLogPresent: boolean): CheckerResult | undefined {
  if (!policy.requireToolLog || !manifest.toolLogRequired || toolLogPresent || !policy.enabledModules.includes("authorization")) return undefined;
  const disposition = policy.missingToolLog === "fail" ? "fail" : "inconclusive";
  const finding: Finding = {
    id: "policy:missing-tool-log",
    ruleId: "required-tool-log",
    ruleVersion: "0.1.0",
    category: "insufficient_evidence",
    severity: "high",
    file: "tool-events.json",
    message: redactPotentialSecrets("Required authorization evidence is missing: tool-events.json was not supplied."),
    remediation: "Supply the complete tool-event log or apply an explicitly reviewed policy that does not require it."
  };
  return { pluginId: "policy", pluginVersion: "0.1.0", status: disposition === "fail" ? "fail" : "warn", findings: [finding], metadata: { reason: "missing-tool-log", disposition } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
