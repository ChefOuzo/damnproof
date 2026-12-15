import { parseEvaluationJobMessage } from "@damnproof/schemas";
import { processGithubQueueMessage } from "./evaluate.js";
import { StructuredLogger } from "@damnproof/ops";

type WorkerEnv = { ENVIRONMENT: string; GITHUB_APP_ID?: string; GITHUB_PRIVATE_KEY?: string; DB?: D1Database; githubClient?: import("@damnproof/github").GitHubClient; githubToken?: string; fetcher?: import("@damnproof/core").CitationFetcher };
type QueueMessage = { body: unknown; ack(): void; retry(): void };
type QueueBatch = { queue: string; messages: QueueMessage[] };
const logger = new StructuredLogger({ service: "damnproof-evaluator" });

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") return new Response(JSON.stringify({ status: "ok", service: "damnproof-evaluator", environment: env.ENVIRONMENT }), { headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({ error: "NOT_FOUND" }), { status: 404, headers: { "content-type": "application/json" } });
  },

  async queue(batch: QueueBatch, env: WorkerEnv): Promise<void> {
    for (const message of batch.messages) {
      const job = parseEvaluationJobMessage(message.body);
      if (!job) {
        logger.error("queue_invalid_message", { queue: batch.queue, environment: env.ENVIRONMENT });
        message.retry();
        continue;
      }
      try {
        await processGithubQueueMessage(job, env);
        logger.info("queue_job_completed", { queue: batch.queue, environment: env.ENVIRONMENT, tenantId: job.tenantId, repositoryId: job.repositoryId, commitSha: job.commitSha, attempt: job.attempt });
        message.ack();
      } catch (error) {
        logger.error("queue_job_failed", { queue: batch.queue, environment: env.ENVIRONMENT, tenantId: job.tenantId, repositoryId: job.repositoryId, commitSha: job.commitSha, attempt: job.attempt, errorType: error instanceof Error ? error.name : "unknown" });
        if (job.attempt < 3) message.retry();
        else message.ack();
      }
    }
  }
};
