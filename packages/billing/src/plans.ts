export type PlanName = "free" | "personal" | "teams" | "agency" | "enterprise";

export type UsageSnapshot = { publicRepositories: number; privateRepositories: number; evaluationsThisPeriod: number; filesThisEvaluation: number; modelCallsThisEvaluation: number };

export type PlanLimits = { maxPublicRepositories: number; maxPrivateRepositories: number; maxEvaluationsPerPeriod: number; maxFilesPerEvaluation: number; maxModelCallsPerEvaluation: number; historyDays: number; sharedPolicies: boolean; alerts: boolean; brandedExports: boolean };

export const PLAN_LIMITS: Record<PlanName, PlanLimits> = {
  free: { maxPublicRepositories: 3, maxPrivateRepositories: 0, maxEvaluationsPerPeriod: 100, maxFilesPerEvaluation: 10, maxModelCallsPerEvaluation: 0, historyDays: 7, sharedPolicies: false, alerts: false, brandedExports: false },
  personal: { maxPublicRepositories: 10, maxPrivateRepositories: 1, maxEvaluationsPerPeriod: 500, maxFilesPerEvaluation: 25, maxModelCallsPerEvaluation: 10, historyDays: 30, sharedPolicies: false, alerts: false, brandedExports: false },
  teams: { maxPublicRepositories: 50, maxPrivateRepositories: 10, maxEvaluationsPerPeriod: 2_000, maxFilesPerEvaluation: 50, maxModelCallsPerEvaluation: 25, historyDays: 90, sharedPolicies: true, alerts: true, brandedExports: false },
  agency: { maxPublicRepositories: 250, maxPrivateRepositories: 50, maxEvaluationsPerPeriod: 10_000, maxFilesPerEvaluation: 100, maxModelCallsPerEvaluation: 50, historyDays: 365, sharedPolicies: true, alerts: true, brandedExports: true },
  enterprise: { maxPublicRepositories: Number.MAX_SAFE_INTEGER, maxPrivateRepositories: Number.MAX_SAFE_INTEGER, maxEvaluationsPerPeriod: Number.MAX_SAFE_INTEGER, maxFilesPerEvaluation: 500, maxModelCallsPerEvaluation: 100, historyDays: 3650, sharedPolicies: true, alerts: true, brandedExports: true }
};

export type LimitDecision = { allowed: true; limits: PlanLimits } | { allowed: false; code: "PRIVATE_REPOSITORY_LIMIT" | "EVALUATION_LIMIT" | "FILE_LIMIT" | "MODEL_BUDGET_LIMIT"; message: string; limits: PlanLimits };

export function enforcePlan(plan: PlanName, usage: UsageSnapshot, isPrivateRepository: boolean): LimitDecision {
  const limits = PLAN_LIMITS[plan] ?? PLAN_LIMITS.free;
  if (isPrivateRepository && usage.privateRepositories >= limits.maxPrivateRepositories) return { allowed: false, code: "PRIVATE_REPOSITORY_LIMIT", message: "This plan does not allow another private repository.", limits };
  if (usage.evaluationsThisPeriod >= limits.maxEvaluationsPerPeriod) return { allowed: false, code: "EVALUATION_LIMIT", message: "The evaluation limit for this billing period has been reached.", limits };
  if (usage.filesThisEvaluation > limits.maxFilesPerEvaluation) return { allowed: false, code: "FILE_LIMIT", message: "This evaluation contains more files than the plan allows.", limits };
  if (usage.modelCallsThisEvaluation > limits.maxModelCallsPerEvaluation) return { allowed: false, code: "MODEL_BUDGET_LIMIT", message: "This evaluation exceeds the plan’s model-call budget.", limits };
  return { allowed: true, limits };
}
