import { defaultResearchReportPolicy, evaluate, isUnsafeUrl, NativeCitationFetcher, parseMarkdown, resultHash, type CitationFetcher, type EvaluationResult, type Finding, type ModelBudget } from "@damnproof/core";
import { GithubAppAuthenticator, GithubApiClient, publishEvaluation, selectChangedMarkdownFiles, type GitHubClient } from "@damnproof/github";
import { claimPublicationLease, persistEvaluation, releasePublicationLease } from "@damnproof/database";
import { parseEvaluationJobMessage, type EvaluationJobMessage } from "@damnproof/schemas";
import { isUnsafeResolvedHost } from "./egress.js";

export type GithubJobEnv = {
  GITHUB_APP_ID?: string;
  GITHUB_PRIVATE_KEY?: string;
  DB?: D1Database;
  githubClient?: GitHubClient;
  githubToken?: string;
  fetcher?: CitationFetcher;
};

export type GithubJobDependencies = {
  github: GitHubClient;
  token: string;
  fetcher?: CitationFetcher;
};

export async function evaluateGithubJob(message: EvaluationJobMessage, dependencies: GithubJobDependencies): Promise<EvaluationResult> {
  const startedAt = Date.now();
  let files: string[];
  if (message.changedFiles.length > 0) files = message.changedFiles;
  else {
    const listedFiles = await withDeadline(dependencies.github.listPullRequestFiles(message.githubRepository, message.pullRequestNumber, dependencies.token), message.limits.maxDurationMs);
    if (!listedFiles) return limitResult("Evaluation time limit exceeded while listing changed files.");
    files = selectChangedMarkdownFiles(listedFiles.filter((file) => file.status !== "removed").map((file) => file.filename));
  }
  if (files.length > message.limits.maxFiles) return combineResults([limitResult("File evaluation limit exceeded; the pull request was not evaluated completely.")], message);
  const results: EvaluationResult[] = [];
  let urlsUsed = 0;
  const modelBudget: ModelBudget = { maxCalls: message.limits.maxModelCalls, callsUsed: 0, inputCharactersUsed: 0 };
  for (const file of files) {
    const remainingDurationMs = message.limits.maxDurationMs - (Date.now() - startedAt);
    if (remainingDurationMs <= 0) return combineResults([...results, limitResult("Evaluation time limit exceeded before all changed files were checked.")], message);
    const content = await withDeadline(dependencies.github.getFile(message.githubRepository, file, message.commitSha, dependencies.token), remainingDurationMs);
    const remainingAfterFileFetchMs = message.limits.maxDurationMs - (Date.now() - startedAt);
    if (content === undefined || remainingAfterFileFetchMs <= 0) return combineResults([...results, limitResult("Evaluation time limit exceeded before evidence checks completed.")], message);
    const safeCitationCount = parseMarkdown({ path: file, content }).citations.filter((citation) => !isUnsafeUrl(citation.url)).length;
    if (urlsUsed + safeCitationCount > message.limits.maxUrls) return combineResults([...results, limitResult("URL evaluation limit exceeded across this job; the pull request was not evaluated completely.")], message);
    urlsUsed += safeCitationCount;
    results.push(await evaluate({ path: file, content }, { ...defaultResearchReportPolicy, id: message.policyId }, { fetcher: dependencies.fetcher ?? new NativeCitationFetcher({ hostGuard: isUnsafeResolvedHost }), limits: { maxUrls: safeCitationCount, maxDurationMs: remainingAfterFileFetchMs }, modelBudget, repository: message.githubRepository, commitSha: message.commitSha }));
  }
  return combineResults(results, message);
}

function limitResult(message: string): EvaluationResult {
  const now = new Date().toISOString();
  return {
    evaluationId: `eval_${globalThis.crypto.randomUUID()}`,
    status: "error",
    score: 0,
    findings: [{ id: "system-error:limits", ruleId: "system-error", ruleVersion: "1.0.0", category: "system_error", severity: "high", file: "pull-request", lineStart: 1, lineEnd: 1, message, remediation: "Reduce the change set or increase the plan limit." }],
    statistics: { filesChecked: 0, claimsChecked: 0, claimsSupported: 0, citationsChecked: 0, brokenCitations: 0, secretsFound: 0 },
    metadata: { policyId: "system", policyVersion: "1", startedAt: now, completedAt: now }
  };
}

export async function processGithubQueueMessage(body: unknown, env: GithubJobEnv): Promise<void> {
  const message = parseEvaluationJobMessage(body);
  if (!message) throw new Error("INVALID_QUEUE_MESSAGE");
  const db = env.DB as unknown as import("@damnproof/database").D1Like | undefined;
  let leaseKey: string | undefined;
  let leaseToken: string | undefined;
  const authenticator = new GithubAppAuthenticator({ appId: env.GITHUB_APP_ID ?? "", privateKeyPem: env.GITHUB_PRIVATE_KEY ?? "" });
  const token = env.githubToken ?? await authenticator.installationToken(Number(message.installationId.replace("gh-installation:", "")));
  const github = env.githubClient ?? new GithubApiClient();
  const result = await evaluateGithubJob(message, { github, token, fetcher: env.fetcher });
  if (env.DB) await persistEvaluation(env.DB as unknown as import("@damnproof/database").D1Like, { evaluationId: result.evaluationId, tenantId: message.tenantId, jobId: `job:${message.deliveryId}`, status: result.status, score: result.score, resultHash: await resultHash(result), metadataJson: JSON.stringify(result.metadata), findings: result.findings.map((finding) => ({ id: finding.id, category: finding.category, severity: finding.severity, file: finding.file, lineStart: finding.lineStart, lineEnd: finding.lineEnd, message: finding.message, remediation: finding.remediation, claimText: finding.claimText, evidenceJson: finding.evidence ? JSON.stringify(finding.evidence) : undefined })) });
  leaseKey = `${message.tenantId}:${message.githubRepository}:${message.pullRequestNumber}`;
  leaseToken = db ? await claimPublicationLease(db, leaseKey) : undefined;
  if (db && !leaseToken) throw new Error("PUBLICATION_LEASE_BUSY");
  try {
    await publishEvaluation(github, message.githubRepository, message.pullRequestNumber, message.commitSha, result, token);
  } finally {
    if (db && leaseKey && leaseToken) await releasePublicationLease(db, leaseKey, leaseToken);
  }
}

async function withDeadline<T>(promise: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  const timeout = Symbol("timeout");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([promise, new Promise<T | typeof timeout>((resolve) => { timer = setTimeout(() => resolve(timeout), Math.max(1, timeoutMs)); })]);
    return result === timeout ? undefined : result;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function combineResults(results: EvaluationResult[], message: EvaluationJobMessage): EvaluationResult {
  const findings: Finding[] = results.flatMap((result) => result.findings);
  const status = results.some((result) => result.status === "error") ? "error" : results.some((result) => result.status === "fail") ? "fail" : results.some((result) => result.status === "warn") ? "warn" : "pass";
  const score = results.length ? Math.min(...results.map((result) => result.score ?? 0)) : 100;
  return {
    evaluationId: `eval_${globalThis.crypto.randomUUID()}`,
    status,
    score,
    findings,
    statistics: {
      filesChecked: results.reduce((sum, result) => sum + result.statistics.filesChecked, 0),
      claimsChecked: results.reduce((sum, result) => sum + result.statistics.claimsChecked, 0),
      claimsSupported: results.reduce((sum, result) => sum + result.statistics.claimsSupported, 0),
      citationsChecked: results.reduce((sum, result) => sum + result.statistics.citationsChecked, 0),
      brokenCitations: results.reduce((sum, result) => sum + result.statistics.brokenCitations, 0),
      secretsFound: results.reduce((sum, result) => sum + result.statistics.secretsFound, 0)
    },
    metadata: { repository: message.githubRepository, commitSha: message.commitSha, policyId: message.policyId, policyVersion: "1", startedAt: results[0]?.metadata.startedAt ?? new Date().toISOString(), completedAt: results.at(-1)?.metadata.completedAt ?? new Date().toISOString() }
  };
}
