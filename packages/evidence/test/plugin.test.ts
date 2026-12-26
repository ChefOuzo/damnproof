import { describe, expect, it } from "vitest";
import { createTaskManifest, runCheckerPlugins, type AssuranceArtifact } from "@damnproof/core";
import { createEvidenceChecker, createGroundingChecker, createReferenceChecker, createSecurityChecker, createStubChecker } from "../src/index.js";

const draft: Parameters<typeof createTaskManifest>[0] = {
  taskId: "closed-world-plugin-test",
  title: "Closed-world plugin test",
  instructions: "Inspect the declared output against local constraints.",
  requiredDeliverables: [{ path: "report.md", description: "The report." }],
  allowedTools: [],
  forbiddenActions: [],
  passThreshold: { failOn: ["high", "critical"] },
  limitations: []
};

describe("Evidence checker plugin", () => {
  it("runs the existing Markdown evaluator through the checker boundary", async () => {
    const manifest = await createTaskManifest({
      taskId: "evidence-plugin-test",
      title: "Evidence plugin test",
      instructions: "Evaluate the supplied Markdown report.",
      requiredDeliverables: [{ path: "report.md", description: "The report." }],
      allowedTools: ["citation.fetch"],
      forbiddenActions: ["send_external_message"],
      passThreshold: { minimumScore: 85, failOn: ["high", "critical"] },
      limitations: []
    });
    const artifacts: AssuranceArtifact[] = [{ path: "report.md", content: "# Report\n\nThis is a synthetic report with no citations." }];
    const result = await createEvidenceChecker().check({ manifest, artifacts, toolEvents: [] });
    expect(result.pluginId).toBe("evidence");
    expect(result.evaluation?.statistics.filesChecked).toBe(1);
    expect(result.evaluation).toBeDefined();
    expect(result.findings.length).toBeGreaterThan(0);
  });

  it("loads security and a second stub checker through the same boundary", async () => {
    const manifest = await createTaskManifest({
      taskId: "plugin-boundary-test",
      title: "Plugin boundary test",
      instructions: "Inspect the report.",
      requiredDeliverables: [{ path: "report.md", description: "The report." }],
      allowedTools: [],
      forbiddenActions: [],
      passThreshold: { failOn: ["high", "critical"] },
      limitations: []
    });
    const artifacts: AssuranceArtifact[] = [{ path: "report.md", content: "# Report\n\napi_key=ghp_123456789012345678901234567890" }];
    const results = await runCheckerPlugins([createEvidenceChecker(), createSecurityChecker(), createStubChecker()], { manifest, artifacts, toolEvents: [] });
    expect(results.map((result) => result.pluginId)).toEqual(["evidence", "security", "stub"]);
    expect(results.find((result) => result.pluginId === "security")?.status).toBe("fail");
    expect(JSON.stringify(results)).not.toContain("ghp_123456789012345678901234567890");
  });

  it("matches normalized declared references and rejects mismatches", async () => {
    const manifest = await createTaskManifest({ ...draft, taskId: "reference-plugin-test" });
    const expected = { path: "reference-answer.json", content: '{"year":1843,"name":"Ada Lovelace"}' };
    const result = await createReferenceChecker().check({
      manifest,
      artifacts: [{ path: "answer.json", content: '{ "name": "Ada Lovelace", "year": 1843 }' }],
      toolEvents: [],
      reference: { spec: { expectedPath: expected.path, targetPath: "answer.json", match: "normalized" }, expected }
    });
    expect(result.status).toBe("pass");
    const mismatch = await createReferenceChecker().check({
      manifest,
      artifacts: [{ path: "answer.json", content: '{ "name": "Ada Lovelace", "year": 1844 }' }],
      toolEvents: [],
      reference: { spec: { expectedPath: expected.path, targetPath: "answer.json", match: "normalized" }, expected }
    });
    expect(mismatch.findings[0]?.category).toBe("reference");
  });

  it("fails grounding when a sentence lacks overlap with local passages", async () => {
    const manifest = await createTaskManifest({ ...draft, taskId: "grounding-plugin-test" });
    const result = await createGroundingChecker().check({
      manifest,
      artifacts: [{ path: "report.md", content: "The moon orbits Earth.\nMars is made of glass." }],
      toolEvents: [],
      grounding: { spec: { passagesPath: "passages.txt", targetPaths: ["report.md"], minOverlapTokens: 2 }, passages: "The moon orbits Earth and reflects sunlight." }
    });
    expect(result.status).toBe("fail");
    expect(result.findings[0]?.category).toBe("grounding");
  });
});
