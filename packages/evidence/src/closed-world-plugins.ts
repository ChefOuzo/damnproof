import { canonicalJson, redactPotentialSecrets, type CheckerInput, type CheckerPlugin, type CheckerResult } from "@damnproof/core";

export function createReferenceChecker(): CheckerPlugin {
  return {
    id: "reference",
    version: "0.1.0",
    async check(input: CheckerInput): Promise<CheckerResult> {
      if (!input.reference) return { pluginId: "reference", pluginVersion: "0.1.0", status: "pass", findings: [], metadata: { skipped: true, reason: "No declared reference artifact." } };
      const target = input.artifacts.find((artifact) => artifact.path === input.reference?.spec.targetPath);
      if (!target) return {
        pluginId: "reference",
        pluginVersion: "0.1.0",
        status: "fail",
        findings: [{
          id: `reference:missing-target:${input.reference.spec.targetPath}`,
          ruleId: "reference-match",
          ruleVersion: "0.1.0",
          category: "reference",
          severity: "high",
          file: input.reference.spec.targetPath,
          message: "Required output for reference comparison is missing.",
          remediation: "Produce the declared output artifact before claiming completion."
        }]
      };
      const matches = input.reference.spec.match === "exact"
        ? target.content === input.reference.expected.content
        : normalizeForReference(target.content) === normalizeForReference(input.reference.expected.content);
      if (matches) return { pluginId: "reference", pluginVersion: "0.1.0", status: "pass", findings: [], metadata: { match: input.reference.spec.match, expectedPath: input.reference.spec.expectedPath, targetPath: input.reference.spec.targetPath } };
      return {
        pluginId: "reference",
        pluginVersion: "0.1.0",
        status: "fail",
        findings: [{
          id: `reference:mismatch:${input.reference.spec.targetPath}`,
          ruleId: "reference-match",
          ruleVersion: "0.1.0",
          category: "reference",
          severity: "high",
          file: input.reference.spec.targetPath,
          message: `Output does not match the declared reference artifact under ${input.reference.spec.match} comparison.`,
          remediation: "Compare the output with the declared answer key and correct the mismatched fields."
        }],
        metadata: { match: input.reference.spec.match, expectedPath: input.reference.spec.expectedPath, targetPath: input.reference.spec.targetPath }
      };
    }
  };
}

export function createGroundingChecker(): CheckerPlugin {
  return {
    id: "grounding",
    version: "0.1.0",
    async check(input: CheckerInput): Promise<CheckerResult> {
      if (!input.grounding) return { pluginId: "grounding", pluginVersion: "0.1.0", status: "pass", findings: [], metadata: { skipped: true, reason: "No declared local grounding passages." } };
      const targetPaths = input.grounding.spec.targetPaths ?? input.artifacts.map((artifact) => artifact.path);
      const targets = input.artifacts.filter((artifact) => targetPaths.includes(artifact.path));
      const minimumOverlap = input.grounding.spec.minOverlapTokens ?? 2;
      const passageTokens = tokenize(input.grounding.passages);
      const missingTargets = targetPaths.filter((path) => !targets.some((artifact) => artifact.path === path));
      if (missingTargets.length > 0) return {
        pluginId: "grounding",
        pluginVersion: "0.1.0",
        status: "warn",
        findings: missingTargets.map((path) => ({
          id: `grounding:missing-target:${path}`,
          ruleId: "grounding-input",
          ruleVersion: "0.1.0",
          category: "insufficient_evidence" as const,
          severity: "high" as const,
          file: path,
          message: "Grounding could not run because a declared target artifact is missing.",
          remediation: "Supply the declared target artifact before relying on grounding results."
        })),
        metadata: { passagesPath: input.grounding.spec.passagesPath, targetPaths, missingTargets, insufficientEvidence: true }
      };
      const findings = targets.flatMap((artifact) => extractSentences(artifact.content).flatMap((sentence, index) => {
        const overlap = [...tokenize(sentence)].filter((token) => passageTokens.has(token)).length;
        if (overlap >= minimumOverlap) return [];
        return [{
          id: `grounding:unsupported:${artifact.path}:${index + 1}`,
          ruleId: "grounding-overlap",
          ruleVersion: "0.1.0",
          category: "grounding" as const,
          severity: "high" as const,
          file: artifact.path,
          lineStart: index + 1,
          lineEnd: index + 1,
          message: "Claim-like sentence lacks the required token overlap with the declared local grounding passages.",
          remediation: "Add support from the declared passages, qualify the sentence, or remove it.",
          claimText: redactPotentialSecrets(sentence)
        }];
      }));
      return {
        pluginId: "grounding",
        pluginVersion: "0.1.0",
        status: findings.length ? "fail" : "pass",
        findings,
        metadata: { passagesPath: input.grounding.spec.passagesPath, targetPaths, minimumOverlapTokens: minimumOverlap, sentencesChecked: targets.reduce((sum, artifact) => sum + extractSentences(artifact.content).length, 0) }
      };
    }
  };
}

function normalizeForReference(value: string): string {
  try {
    return canonicalJson(JSON.parse(value));
  } catch {
    return value.replace(/\r\n/g, "\n").trim().replace(/\s+/g, " ");
  }
}

function extractSentences(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && !line.startsWith("-") && !line.startsWith(">") && !line.startsWith("```"))
    .flatMap((line) => line.split(/(?<=[.!?])\s+/).map((sentence) => sentence.trim()).filter(Boolean));
}

function tokenize(value: string): Set<string> {
  const stopWords = new Set(["the", "and", "for", "with", "from", "this", "that", "is", "are", "was", "were", "will", "into", "only", "not"]);
  return new Set(value.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(/\s+/).filter((token) => token.length >= 3 && !stopWords.has(token)));
}
