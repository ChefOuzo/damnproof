import { duplicateCitationFindings, detectSecrets, missingCitationFindings, redactPotentialSecrets, requiredSectionFindings, unsafeUrlFindings } from "./rules.js";
import { parseMarkdown } from "./parser.js";
import { NativeCitationFetcher } from "./fetcher.js";
import { extractClaims } from "./claims.js";
import { parseClaimEvaluation } from "./provider.js";
import type { CitationFetcher, EvaluateOptions, EvaluationResult, Finding, InputFile, Policy, FetchOutcome } from "./types.js";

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
  const fetchedEvidence = new Map<string, FetchOutcome>();
  if (policy.rules.broken_citations !== false) {
    const safeCitations = document.citations.filter((citation) => !unsafeUrlFindings(input.path, [citation], true).length);
    for (const citation of safeCitations) {
      const result = await fetcher.fetch(citation.url);
      fetchedEvidence.set(citation.url, result);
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

  let claimsSupported = 0;
  if (policy.provider?.enabled && options.provider) {
    if (options.providerConsent !== true) {
      findings.push(systemFinding(input.path, "External provider use requires explicit consent; no model call was made."));
    } else {
      const budget = options.modelBudget ?? { maxCalls: 5, maxInputCharacters: 20_000, callsUsed: 0, inputCharactersUsed: 0 };
      for (const claim of extractClaims(document)) {
        const citation = claim.citations.find((item) => fetchedEvidence.get(item.url)?.ok && fetchedEvidence.get(item.url)?.excerpt);
        if (!citation) continue;
        const evidence = fetchedEvidence.get(citation.url);
        if (!evidence?.excerpt) continue;
        const evidenceExcerpt = redactPotentialSecrets(evidence.excerpt);
        const inputCharacters = claim.text.length + evidenceExcerpt.length;
        if (budget.callsUsed >= budget.maxCalls || (budget.maxInputCharacters !== undefined && budget.inputCharactersUsed + inputCharacters > budget.maxInputCharacters)) {
          findings.push(systemFinding(input.path, "Model budget exceeded; evaluation stopped before another provider call."));
          break;
        }
        budget.callsUsed += 1;
        budget.inputCharactersUsed += inputCharacters;
        try {
          const evaluation = parseClaimEvaluation(await options.provider.evaluateClaim({
            claimText: redactPotentialSecrets(claim.text),
            sourceUrl: citation.url,
            evidenceExcerpt,
            evidenceRetrievedAt: evidence.retrievedAt
          }));
          if (evaluation.verdict === "supported") claimsSupported += 1;
          if (evaluation.verdict !== "supported") {
            const category = evaluation.verdict === "partial" ? "partial_support" : "unsupported_claim";
            const severity = evaluation.verdict === "unsupported" && evaluation.confidence >= 0.8 ? "high" : "medium";
            findings.push({
              id: `${category}:${input.path}:${claim.line}`,
              ruleId: "claim-evidence",
              ruleVersion: "1.0.0",
              category,
              severity,
              file: input.path,
              lineStart: claim.line,
              lineEnd: claim.line,
              message: redactPotentialSecrets(evaluation.reason),
              remediation: "Review the claim against the cited source and correct, qualify, or remove it.",
              claimText: redactPotentialSecrets(claim.text),
              confidence: evaluation.confidence,
              evidence: [{ sourceUrl: citation.url, excerpt: redactPotentialSecrets(evaluation.evidenceExcerpt), retrievedAt: evidence.retrievedAt ?? new Date().toISOString(), contentHash: evidence.contentHash }]
            });
          }
        } catch (error) {
          findings.push(systemFinding(input.path, `Provider output was invalid or unavailable: ${error instanceof Error ? error.message : "unknown provider error"}`));
        }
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
    evaluationId: `eval_${globalThis.crypto.randomUUID()}`,
    status,
    score,
    findings,
    statistics: {
      filesChecked: 1,
      claimsChecked: document.lines.filter(looksLikeClaimForStats).length,
      claimsSupported,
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

function systemFinding(file: string, message: string): Finding {
  return {
    id: `system-error:${file}:${message.slice(0, 32)}`,
    ruleId: "system-error",
    ruleVersion: "1.0.0",
    category: "system_error",
    severity: "high",
    file,
    lineStart: 1,
    lineEnd: 1,
    message: redactPotentialSecrets(message),
    remediation: "Review configuration and retry after the underlying limit or provider failure is resolved."
  };
}

function looksLikeClaimForStats(line: string): boolean {
  return /\b(?:19|20)\d{2}\b|\b\d+(?:\.\d+)?%?|\b(?:increased|decreased|accounts for|is|was|were|will)\b/i.test(line) && line.trim().length > 0;
}

export async function resultHash(result: EvaluationResult): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(result)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
