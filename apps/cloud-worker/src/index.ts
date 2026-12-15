import { parseEvaluationJobMessage } from "@damnproof/schemas";

type WorkerEnv = { ENVIRONMENT: string };
type QueueMessage = { body: unknown; ack(): void; retry(): void };
type QueueBatch = { queue: string; messages: QueueMessage[] };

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
        console.error(JSON.stringify({ event: "queue_invalid_message", queue: batch.queue, environment: env.ENVIRONMENT }));
        message.ack();
        continue;
      }
      console.log(JSON.stringify({ event: "queue_job_received", queue: batch.queue, environment: env.ENVIRONMENT, tenantId: job.tenantId, repositoryId: job.repositoryId, commitSha: job.commitSha, attempt: job.attempt }));
      message.ack();
    }
  }
};
