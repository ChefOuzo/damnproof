export type EvaluationJobMessage = {
  schemaVersion: 1;
  tenantId: string;
  installationId: string;
  repositoryId: string;
  githubRepository: string;
  pullRequestNumber: number;
  commitSha: string;
  deliveryId: string;
  changedFiles: string[];
  policyId: string;
  attempt: number;
  limits: {
    maxFiles: number;
    maxUrls: number;
    maxDurationMs: number;
    maxModelCalls: number;
  };
};

export function parseEvaluationJobMessage(value: unknown): EvaluationJobMessage | undefined {
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as Record<string, unknown>;
  const limits = candidate.limits;
  if (candidate.schemaVersion !== 1 || typeof candidate.tenantId !== "string" || typeof candidate.installationId !== "string" || typeof candidate.repositoryId !== "string" || typeof candidate.githubRepository !== "string" || typeof candidate.pullRequestNumber !== "number" || !Number.isInteger(candidate.pullRequestNumber) || typeof candidate.commitSha !== "string" || typeof candidate.deliveryId !== "string" || !Array.isArray(candidate.changedFiles) || candidate.changedFiles.some((file) => typeof file !== "string") || typeof candidate.policyId !== "string" || typeof candidate.attempt !== "number" || !Number.isInteger(candidate.attempt) || !limits || typeof limits !== "object") return undefined;
  const numericLimits = limits as Record<string, unknown>;
  if (!["maxFiles", "maxUrls", "maxDurationMs"].every((key) => typeof numericLimits[key] === "number" && Number.isInteger(numericLimits[key]) && (numericLimits[key] as number) > 0)) return undefined;
  if (typeof numericLimits.maxModelCalls !== "number" || !Number.isInteger(numericLimits.maxModelCalls) || numericLimits.maxModelCalls < 0) return undefined;
  return {
    schemaVersion: 1,
    tenantId: candidate.tenantId,
    installationId: candidate.installationId,
    repositoryId: candidate.repositoryId,
    githubRepository: candidate.githubRepository,
    pullRequestNumber: candidate.pullRequestNumber,
    commitSha: candidate.commitSha,
    deliveryId: candidate.deliveryId,
    changedFiles: candidate.changedFiles,
    policyId: candidate.policyId,
    attempt: candidate.attempt,
    limits: {
      maxFiles: numericLimits.maxFiles as number,
      maxUrls: numericLimits.maxUrls as number,
      maxDurationMs: numericLimits.maxDurationMs as number,
      maxModelCalls: numericLimits.maxModelCalls as number
    }
  };
}
