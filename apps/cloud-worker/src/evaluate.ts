import { evaluate, NativeCitationFetcher, type CitationFetcher, type EvaluationResult, type Finding } from "@damnproof/core";
import { GithubAppAuthenticator, GithubApiClient, publishEvaluation, selectChangedMarkdownFiles, type GitHubClient } from "@damnproof/github";
import { parseEvaluationJobMessage, type EvaluationJobMessage } from "@damnproof/schemas";

export type GithubJobEnv = {
  GITHUB_APP_ID?: string;
  GITHUB_PRIVATE_KEY?: string;
};

export type GithubJobDependencies = {
  github: GitHubClient;
  token: string;
  fetcher?: CitationFetcher;
};

export async function evaluateGithubJob(message: EvaluationJobMessage, dependencies: GithubJobDependencies): Promise<EvaluationResult> {
  const files = message.changedFiles.length > 0 ? message.changedFiles : selectChangedMarkdownFiles((await dependencies.github.listPullRequestFiles(message.githubRepository, message.pullRequestNumber, dependencies.token)).filter((file) => file.status !== "removed").map((file) => file.filename));
  const results: EvaluationResult[] = [];
  for (const file of files.slice(0, message.limits.maxFiles)) {
    const content = await dependencies.github.getFile(message.githubRepository, file, message.commitSha, dependencies.token);
    results.push(await evaluate({ path: file, content }, { version: 1, id: message.policyId, rules: { secret_detection: true, broken_citations: true, unsafe_urls: true, missing_citations: true, required_sections: ["sources", "limitations"], duplicate_citations: true }, failure_policy: { fail_on: ["high", "critical"], minimum_score: 85 } }, { fetcher: dependencies.fetcher ?? new NativeCitationFetcher(), repository: message.githubRepository, commitSha: message.commitSha }));
  }
  return combineResults(results, message);
}

export async function processGithubQueueMessage(body: unknown, env: GithubJobEnv): Promise<void> {
  const message = parseEvaluationJobMessage(body);
  if (!message) throw new Error("INVALID_QUEUE_MESSAGE");
  const authenticator = new GithubAppAuthenticator({ appId: env.GITHUB_APP_ID ?? "", privateKeyPem: env.GITHUB_PRIVATE_KEY ?? "" });
  const token = await authenticator.installationToken(Number(message.installationId.replace("gh-installation:", "")));
  const github = new GithubApiClient();
  const result = await evaluateGithubJob(message, { github, token });
  await publishEvaluation(github, message.githubRepository, message.pullRequestNumber, message.commitSha, result, token);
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
