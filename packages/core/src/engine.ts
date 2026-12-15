import { createHash, randomUUID } from "node:crypto";
import { duplicateCitationFindings, detectSecrets, missingCitationFindings, requiredSectionFindings, unsafeUrlFindings } from "./rules.js";
import { parseMarkdown } from "./parser.js";
import { NativeCitationFetcher } from "./fetcher.js";
import type { CitationFetcher, EvaluateOptions, EvaluationResult, Finding, InputFile, Policy } from "./types.js";

const severityPenalty: Record<Finding["severity"], number> = { info: 0, low: 3, medium: 8, high: 20, critical: 40 };

export async function evaluate(input: InputFile, policy: Policy, options: EvaluateOptions = {}): Promise<EvaluationResult> {
  const startedAt = (options.now ?? (() => new Date()))().toISOString();
  const document = parseMarkdown(input);
  const findings: Finding[] = [
    ...detectSecrets(input.path, document, policy.rules.secret_detection !== false),
    ...unsafeUrlFindings(input.path, document.citations, policy.rules.unsafe_urls !== false),
    ...missingCitationFindings(input.path, document, policy.rules.missing_citations === true),
    ...requiredSectionFindings(input.path, document, policy.rules.required_sections),
    ...duplicateCitationFindings(input.path, document.citations, policy.rules.duplicate_citations === true)
  ];

  let brokenCitations = 0;
  const fetcher = options.fetcher ?? new NativeCitationFetcher();
  if (policy.rules.broken_citations !== false) {
    const safeCitations = document.citations.filter((citation) => !unsafeUrlFindings(input.path, [citation], true).length);
    for (const citation of safeCitations) {
      const result = await fetcher.fetch(citation.url);
      if (!result.ok) {
        brokenCitations += 1;
        findings.push({
          id: `broken-citation:${input.path}:${citation.line}`,
          ruleId: "broken-citation",
          ruleVersion: "1.0.0",
          category: "broken_citation",
          severity: "high",
          file: input.path,
          lineStart: citation.line,
          lineEnd: citation.line,
          message: `Citation could not be verified (${result.status || "network error"}).`,
          remediation: "Confirm the source is reachable, public, and supports the nearby claim."
        });
      }
    }
  }

  const score = Math.max(0, Math.round(100 - findings.reduce((sum, item) => sum + severityPenalty[item.severity], 0)));
  const failOn = new Set(policy.failure_policy.fail_on);
  const status = findings.some((item) => item.category === "system_error")
    ? "error"
    : findings.some((item) => failOn.has(item.severity) || (policy.failure_policy.minimum_score !== undefined && score < policy.failure_policy.minimum_score))
      ? "fail"
      : findings.length ? "warn" : "pass";
  const completedAt = (options.now ?? (() => new Date()))().toISOString();

  return {
    evaluationId: `eval_${randomUUID()}`,
    status,
    score,
    findings,
    statistics: {
      filesChecked: 1,
      claimsChecked: document.lines.filter(looksLikeClaimForStats).length,
      claimsSupported: 0,
      citationsChecked: document.citations.length,
      brokenCitations,
      secretsFound: findings.filter((item) => item.category === "secret").length
    },
    metadata: {
      repository: options.repository,
      commitSha: options.commitSha,
      policyId: policy.id,
      policyVersion: String(policy.version),
      startedAt,
      completedAt
    }
  };
}

function looksLikeClaimForStats(line: string): boolean {
  return /\b(?:19|20)\d{2}\b|\b\d+(?:\.\d+)?%?|\b(?:increased|decreased|accounts for|is|was|were|will)\b/i.test(line) && line.trim().length > 0;
}

export function resultHash(result: EvaluationResult): string {
  return createHash("sha256").update(JSON.stringify(result)).digest("hex");
}
