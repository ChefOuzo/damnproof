import { detectSecrets, evaluate, parseMarkdown, type CheckerInput, type CheckerPlugin, type CheckerResult, defaultResearchReportPolicy, type Policy } from "@damnproof/core";

export function createEvidenceChecker(policy = defaultResearchReportPolicy): CheckerPlugin {
  return {
    id: "evidence",
    version: "0.1.0",
    async check(input: CheckerInput): Promise<CheckerResult> {
      const markdown = input.artifacts.filter((artifact) => artifact.path.toLowerCase().endsWith(".md"));
      if (markdown.length === 0) {
        return {
          pluginId: "evidence",
          pluginVersion: "0.1.0",
          status: "pass",
          findings: [],
          metadata: { skipped: true, reason: "No Markdown artifact was declared for this structured-output task." }
        };
      }
      const results = [];
      for (const artifact of markdown) results.push(await evaluate({ path: artifact.path, content: artifact.content }, policy, { fetcher: input.fetcher, now: input.now }));
      const result = combine(results);
      return { pluginId: "evidence", pluginVersion: "0.1.0", status: result.status, findings: result.findings, evaluation: result };
    }
  };
}

function combine(results: Awaited<ReturnType<typeof evaluate>>[]): Awaited<ReturnType<typeof evaluate>> {
  if (results.length === 1) return results[0];
  const first = results[0];
  const findings = results.flatMap((result) => result.findings);
  const status = findings.some((finding) => finding.category === "system_error") ? "error" : findings.some((finding) => finding.severity === "high" || finding.severity === "critical") ? "fail" : findings.length ? "warn" : "pass";
  return {
    ...first,
    status,
    findings,
    statistics: {
      filesChecked: results.length,
      claimsChecked: results.reduce((sum, result) => sum + result.statistics.claimsChecked, 0),
      claimsSupported: results.reduce((sum, result) => sum + result.statistics.claimsSupported, 0),
      citationsChecked: results.reduce((sum, result) => sum + result.statistics.citationsChecked, 0),
      brokenCitations: results.reduce((sum, result) => sum + result.statistics.brokenCitations, 0),
      secretsFound: results.reduce((sum, result) => sum + result.statistics.secretsFound, 0)
    }
  };
}

export function createSecurityChecker(policy: Policy = defaultResearchReportPolicy): CheckerPlugin {
  return {
    id: "security",
    version: "0.1.0",
    async check(input: CheckerInput): Promise<CheckerResult> {
      const findings = input.artifacts
        .filter((artifact) => artifact.path.toLowerCase().endsWith(".md"))
        .flatMap((artifact) => detectSecrets(artifact.path, parseMarkdown({ path: artifact.path, content: artifact.content }), policy.rules.secret_detection !== false));
      return { pluginId: "security", pluginVersion: "0.1.0", status: findings.length ? "fail" : "pass", findings };
    }
  };
}
