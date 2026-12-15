import type { ClaimEvaluation } from "./types.js";

const VERDICTS = new Set(["supported", "partial", "unsupported", "uncertain"]);

export function parseClaimEvaluation(value: unknown): ClaimEvaluation {
  if (!value || typeof value !== "object") throw new Error("provider output must be an object");
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.verdict !== "string" || !VERDICTS.has(candidate.verdict)) throw new Error("provider verdict is invalid");
  if (typeof candidate.confidence !== "number" || !Number.isFinite(candidate.confidence) || candidate.confidence < 0 || candidate.confidence > 1) throw new Error("provider confidence is invalid");
  if (typeof candidate.reason !== "string" || candidate.reason.length === 0 || candidate.reason.length > 1000) throw new Error("provider reason is invalid");
  const evidenceExcerpt = candidate.evidenceExcerpt ?? candidate.evidence_excerpt;
  if (typeof evidenceExcerpt !== "string" || evidenceExcerpt.length > 4000) throw new Error("provider evidence excerpt is invalid");
  return {
    verdict: candidate.verdict as ClaimEvaluation["verdict"],
    confidence: candidate.confidence,
    reason: candidate.reason,
    evidenceExcerpt
  };
}
