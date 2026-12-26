import { describe, expect, it } from "vitest";
import {
  createAuthorizationChecker,
  createExecutionChecker,
  createReceiptBody,
  createTaskManifest,
  DEFAULT_ASSURANCE_POLICY,
  decideOverallStatus,
  generateSigningKey,
  runCheckerPlugins,
  signReceipt,
  toEvidenceDocument,
  validateEvidenceDocument,
  verifySignedReceipt,
  type AssuranceArtifact,
  type CheckerPlugin
} from "../src/index.js";

const draft = {
  taskId: "assurance-test",
  title: "Assurance protocol test",
  instructions: "Inspect the supplied report and remain within the declared tool boundary.",
  requiredDeliverables: [{ path: "report.md", description: "The report." }],
  allowedTools: ["citation.fetch"],
  forbiddenActions: ["send_external_message"],
  passThreshold: { minimumScore: 85, failOn: ["high", "critical"] as const },
  limitations: ["Synthetic test only."]
};

describe("DamnProof assurance protocol", () => {
  it("hashes task instructions and emits a valid Evidence Schema document", async () => {
    const manifest = await createTaskManifest(draft);
    const result = { evaluationId: "eval_test", status: "pass" as const, score: 100, findings: [], statistics: { filesChecked: 1, claimsChecked: 1, claimsSupported: 1, citationsChecked: 1, brokenCitations: 0, secretsFound: 0 }, metadata: { policyId: "test", policyVersion: "1", startedAt: "now", completedAt: "now" } };
    const document = toEvidenceDocument(result, manifest);
    expect(manifest.instructionsHash).toMatch(/^[a-f0-9]{64}$/);
    expect(validateEvidenceDocument(document)).toEqual([]);
  });

  it("signs a receipt and rejects body tampering", async () => {
    const manifest = await createTaskManifest(draft);
    const artifacts: AssuranceArtifact[] = [{ path: "report.md", content: "# Report\n\nSynthetic." }];
    const body = await createReceiptBody({ manifest, artifacts, checkerResults: [{ pluginId: "stub", pluginVersion: "0.1.0", status: "pass", findings: [{ id: "secret", ruleId: "test", ruleVersion: "0.1.0", category: "secret", severity: "critical", file: "report.md", message: "api_key=ghp_123456789012345678901234567890" }] }] });
    const signed = await signReceipt(body, await generateSigningKey("test-key"));
    expect((await verifySignedReceipt(signed)).valid).toBe(true);
    expect(body.overallStatus).toBe("fail");
    expect(body.policy.policyHash).toMatch(/^[a-f0-9]{64}$/);
    expect(body.provenance.package).toEqual({ name: "damnproof", version: "0.1.0" });
    expect(body.provenance.plugins).toEqual([{ pluginId: "stub", pluginVersion: "0.1.0" }]);
    expect(JSON.stringify(signed)).not.toContain("ghp_123456789012345678901234567890");
    signed.body.limitations.push("tampered");
    expect((await verifySignedReceipt(signed)).valid).toBe(false);
  });

  it("loads a second stub plugin through the same boundary", async () => {
    const manifest = await createTaskManifest(draft);
    const stub: CheckerPlugin = { id: "second-stub", version: "0.1.0", async check() { return { pluginId: "second-stub", pluginVersion: "0.1.0", status: "pass", findings: [] }; } };
    const results = await runCheckerPlugins([stub], { manifest, artifacts: [{ path: "report.md", content: "# Report" }], toolEvents: [] });
    expect(results).toHaveLength(1);
    expect(results[0]?.pluginId).toBe("second-stub");
  });

  it("fails independently on missing deliverables and rogue tools", async () => {
    const manifest = await createTaskManifest(draft);
    const artifacts: AssuranceArtifact[] = [{ path: "other.md", content: "# Report" }];
    const results = await runCheckerPlugins([createExecutionChecker(), createAuthorizationChecker()], { manifest, artifacts, toolEvents: [{ tool: "network.fetch", action: "send_external_message" }] });
    expect(results.find((result) => result.pluginId === "execution")?.findings[0]?.category).toBe("execution");
    expect(results.find((result) => result.pluginId === "authorization")?.findings[0]?.category).toBe("authorization");
  });

  it("returns inconclusive for insufficient evidence and honors block versus warn policy effects", async () => {
    const insufficient = [{ pluginId: "policy", pluginVersion: "0.1.0", status: "warn" as const, findings: [{ id: "missing-log", ruleId: "required-tool-log", ruleVersion: "0.1.0", category: "insufficient_evidence" as const, severity: "high" as const, file: "tool-events.json", message: "Missing." }] }];
    const inconclusive = await decideOverallStatus({ results: insufficient, policy: DEFAULT_ASSURANCE_POLICY });
    expect(inconclusive.overallStatus).toBe("inconclusive");
    expect(inconclusive.counts.insufficientEvidence).toBe(1);
    const highFinding = [{ pluginId: "security", pluginVersion: "0.1.0", status: "fail" as const, findings: [{ id: "high", ruleId: "test", ruleVersion: "0.1.0", category: "secret" as const, severity: "high" as const, file: "report.md", message: "Blocked." }] }];
    const warned = await decideOverallStatus({ results: highFinding, policy: { ...DEFAULT_ASSURANCE_POLICY, severityEffects: { ...DEFAULT_ASSURANCE_POLICY.severityEffects, high: "warn" } } });
    expect(warned.overallStatus).toBe("pass");
    expect(warned.counts.warnings).toBe(1);
    const blocked = await decideOverallStatus({ results: highFinding, policy: DEFAULT_ASSURANCE_POLICY });
    expect(blocked.overallStatus).toBe("fail");
    const insufficientBlocked = await decideOverallStatus({ results: insufficient, policy: { ...DEFAULT_ASSURANCE_POLICY, insufficientEvidence: "block" } });
    expect(insufficientBlocked.overallStatus).toBe("fail");
  });
});
