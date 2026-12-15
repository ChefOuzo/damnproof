import { claimIdempotencyKey, deleteEvaluationForTenant, ensureInstallation, ensureRepository, findJobByCommit, findJobByDelivery, healthCheck, insertJob, listEvaluationsForTenant, markJobEnqueued, upsertBillingCustomer, upsertSubscription, type D1Like } from "@damnproof/database";
import { parseStripeEvent, verifyStripeSignature, type StripeEvent } from "@damnproof/billing";
import { parsePullRequestEvent, verifyGithubSignature } from "@damnproof/github";
import type { EvaluationJobMessage } from "@damnproof/schemas";
import { SlidingWindowRateLimiter, StructuredLogger } from "@damnproof/ops";
import { verifySession } from "./auth.js";

export type ApiEnv = { DB: D1Database; EVALUATIONS?: Queue; ENVIRONMENT: string; GITHUB_WEBHOOK_SECRET?: string; STRIPE_WEBHOOK_SECRET?: string; AUTH_SESSION_SECRET?: string };
const requestLimiter = new SlidingWindowRateLimiter({ maxRequests: 120, windowMs: 60_000, maxKeys: 10_000 });
const logger = new StructuredLogger({ service: "damnproof-api" });

export default {
  async fetch(request: Request, env: ApiEnv): Promise<Response> {
    const requestId = globalThis.crypto.randomUUID();
    const url = new URL(request.url);
    try {
      if (!['/health', '/ready'].includes(url.pathname)) {
        const decision = requestLimiter.allow(request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for") ?? "unknown");
        if (!decision.allowed) return json({ error: "RATE_LIMITED", retryAfterSeconds: decision.retryAfterSeconds, requestId }, 429);
      }
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders() });
      if (url.pathname === "/health" && request.method === "GET") return json({ status: "ok", service: "damnproof-api", environment: env.ENVIRONMENT, requestId });
      if (url.pathname === "/ready" && request.method === "GET") {
        const ready = await healthCheck(env.DB as unknown as D1Like);
        return json({ status: ready ? "ready" : "not_ready", requestId }, ready ? 200 : 503);
      }
      if (url.pathname === "/webhooks/github" && request.method === "POST") return await handleGithubWebhook(request, env);
      if (url.pathname === "/webhooks/stripe" && request.method === "POST") return await handleStripeWebhook(request, env);
      if (url.pathname === "/v1/evaluations" && request.method === "GET") return await handleEvaluationList(request, env);
      if (url.pathname.startsWith("/v1/evaluations/") && request.method === "DELETE") return await handleEvaluationDelete(request, env);
      if (url.pathname === "/v1/jobs") return json({ error: "GITHUB_APP_NOT_ENABLED", message: "Job creation is enabled in the GitHub integration phase." }, 501, requestId);
      return json({ error: "NOT_FOUND", requestId }, 404);
    } catch (error) {
      logger.error("request_error", { requestId, route: url.pathname, environment: env.ENVIRONMENT, errorType: error instanceof Error ? error.name : "unknown" });
      return json({ error: "INTERNAL_ERROR", requestId }, 500);
    }
  }
};

function json(body: Record<string, unknown>, status = 200, requestId?: string): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(), "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...(requestId ? { "x-request-id": requestId } : {}) } });
}

async function authenticatedTenant(request: Request, env: ApiEnv): Promise<string | Response> {
  if (!env.AUTH_SESSION_SECRET) return json({ error: "CONFIGURATION_REQUIRED", missing: "AUTH_SESSION_SECRET" }, 503);
  const tenantId = await verifySession(request.headers.get("authorization"), env.AUTH_SESSION_SECRET);
  return tenantId ?? json({ error: "UNAUTHORIZED" }, 401);
}

async function handleEvaluationList(request: Request, env: ApiEnv): Promise<Response> {
  const tenant = await authenticatedTenant(request, env);
  if (tenant instanceof Response) return tenant;
  const evaluations = await listEvaluationsForTenant(env.DB as unknown as D1Like, tenant);
  return json({ evaluations });
}

async function handleEvaluationDelete(request: Request, env: ApiEnv): Promise<Response> {
  const tenant = await authenticatedTenant(request, env);
  if (tenant instanceof Response) return tenant;
  const evaluationId = decodeURIComponent(new URL(request.url).pathname.slice("/v1/evaluations/".length));
  if (!/^eval_[A-Za-z0-9_-]+$/.test(evaluationId)) return json({ error: "INVALID_EVALUATION_ID" }, 400);
  await deleteEvaluationForTenant(env.DB as unknown as D1Like, tenant, evaluationId);
  return new Response(null, { status: 204, headers: corsHeaders() });
}

async function handleStripeWebhook(request: Request, env: ApiEnv): Promise<Response> {
  if (!env.STRIPE_WEBHOOK_SECRET) return json({ error: "CONFIGURATION_REQUIRED", missing: "STRIPE_WEBHOOK_SECRET" }, 503);
  const rawBody = await readBoundedBody(request, 1_000_000);
  if (rawBody === undefined) return json({ error: "PAYLOAD_TOO_LARGE" }, 413);
  if (!await verifyStripeSignature(rawBody, request.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET)) return json({ error: "INVALID_SIGNATURE" }, 401);
  const event = parseStripeEvent(rawBody);
  if (!event) return json({ error: "INVALID_EVENT" }, 400);
  const object = event.data.object;
  const metadata = object.metadata && typeof object.metadata === "object" ? object.metadata as Record<string, unknown> : {};
  const customerId = typeof object.customer === "string" ? object.customer : undefined;
  const tenantId = typeof metadata.tenant_id === "string" ? metadata.tenant_id : customerId ? `stripe:${customerId}` : undefined;
  if (!tenantId) return json({ ignored: true }, 202);
  if (!await claimIdempotencyKey(env.DB as unknown as D1Like, "stripe-system", `stripe:event:${event.id}`)) return json({ duplicate: true }, 200);
  await applyStripeEvent(env.DB as unknown as D1Like, event, tenantId, customerId);
  return json({ received: true }, 200);
}

async function applyStripeEvent(db: D1Like, event: StripeEvent, tenantId: string, customerId?: string): Promise<void> {
  const object = event.data.object;
  if (customerId) await upsertBillingCustomer(db, tenantId, customerId);
  if (["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"].includes(event.type)) {
    const subscriptionId = typeof object.subscription === "string" ? object.subscription : typeof object.id === "string" && object.id.startsWith("sub_") ? object.id : undefined;
    if (!subscriptionId) return;
    const metadata = object.metadata && typeof object.metadata === "object" ? object.metadata as Record<string, unknown> : {};
    const plan = typeof metadata.plan === "string" ? metadata.plan : event.type.endsWith("deleted") ? "free" : "personal";
    const status = event.type.endsWith("deleted") ? "canceled" : typeof object.status === "string" ? object.status : "active";
    const periodEnd = typeof object.current_period_end === "number" ? new Date(object.current_period_end * 1000).toISOString() : undefined;
    await upsertSubscription(db, { id: `stripe:${subscriptionId}`, tenantId, stripeSubscriptionId: subscriptionId, plan, status, currentPeriodEnd: periodEnd });
  }
  if (event.type === "invoice.payment_failed") await db.prepare("UPDATE accounts SET status = ?, updated_at = ? WHERE id = ?").bind("past_due", new Date().toISOString(), tenantId).run();
}

async function handleGithubWebhook(request: Request, env: ApiEnv): Promise<Response> {
  if (!env.GITHUB_WEBHOOK_SECRET) return json({ error: "CONFIGURATION_REQUIRED", missing: "GITHUB_WEBHOOK_SECRET" }, 503);
  if (!env.EVALUATIONS) return json({ error: "CONFIGURATION_REQUIRED", missing: "EVALUATIONS" }, 503);
  const rawBody = await readBoundedBody(request, 2_000_000);
  if (rawBody === undefined) return json({ error: "PAYLOAD_TOO_LARGE" }, 413);
  const valid = await verifyGithubSignature(rawBody, request.headers.get("x-hub-signature-256"), env.GITHUB_WEBHOOK_SECRET);
  if (!valid) return json({ error: "INVALID_SIGNATURE" }, 401);
  let payload: unknown;
  try { payload = JSON.parse(rawBody); } catch { return json({ error: "INVALID_JSON" }, 400); }
  const event = parsePullRequestEvent(request.headers.get("x-github-event"), request.headers.get("x-github-delivery"), payload);
  if (!event) return json({ ignored: true }, 202);

  const tenantId = `github-installation:${event.installationId}`;
  const installationId = `gh-installation:${event.installationId}`;
  const repositoryId = `gh-repository:${event.repositoryId}`;
  await ensureInstallation(env.DB as unknown as D1Like, { id: installationId, tenantId, githubInstallationId: event.installationId });
  await ensureRepository(env.DB as unknown as D1Like, { id: repositoryId, tenantId, installationId, githubRepositoryId: event.repositoryId, fullName: event.repository, policyId: "research-report" });
  const message: EvaluationJobMessage = { schemaVersion: 1, tenantId, installationId, repositoryId, githubRepository: event.repository, pullRequestNumber: event.pullRequestNumber, commitSha: event.commitSha, deliveryId: event.deliveryId, changedFiles: [], policyId: "research-report", attempt: 0, limits: { maxFiles: 20, maxUrls: 50, maxDurationMs: 60_000, maxModelCalls: 5 } };
  const db = env.DB as unknown as D1Like;
  const existingByCommit = await findJobByCommit(db, tenantId, repositoryId, event.commitSha);
  if (existingByCommit) return await recoverExistingJob(existingByCommit, env, tenantId);
  const inserted = await insertJob(db, { id: `job:${event.deliveryId}`, tenantId, repositoryId, deliveryId: event.deliveryId, commitSha: event.commitSha, payloadJson: JSON.stringify(message) });
  if (!inserted) {
    const existing = await findJobByDelivery(db, tenantId, event.deliveryId);
    if (existing) return await recoverExistingJob(existing, env, tenantId);
    return json({ error: "JOB_NOT_DURABLE" }, 503);
  }
  try {
    await env.EVALUATIONS.send(message);
    await markJobEnqueued(env.DB as unknown as D1Like, tenantId, event.deliveryId);
  } catch {
    return json({ error: "QUEUE_UNAVAILABLE" }, 503);
  }
  return json({ accepted: true, deliveryId: event.deliveryId }, 202);
}

async function recoverExistingJob(job: { payload_json: string; status: string }, env: ApiEnv, tenantId: string): Promise<Response> {
  if (job.status === "queued" && job.payload_json) {
    try {
      await env.EVALUATIONS?.send(JSON.parse(job.payload_json));
      const parsed = JSON.parse(job.payload_json) as EvaluationJobMessage;
      await markJobEnqueued(env.DB as unknown as D1Like, tenantId, parsed.deliveryId);
    } catch {
      return json({ error: "QUEUE_UNAVAILABLE" }, 503);
    }
  }
  return json({ duplicate: true }, 202);
}

async function readBoundedBody(request: Request, maxBytes: number): Promise<string | undefined> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maxBytes) { await reader.cancel(); return undefined; }
      chunks.push(decoder.decode(next.value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return chunks.join("");
  } finally { reader.releaseLock(); }
}

function corsHeaders(): Record<string, string> {
  return { "access-control-allow-origin": "https://damnproof.pages.dev", "access-control-allow-methods": "GET,DELETE,OPTIONS", "access-control-allow-headers": "content-type,authorization" };
}
