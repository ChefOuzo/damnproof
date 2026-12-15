import { claimIdempotencyKey, ensureInstallation, ensureRepository, healthCheck, insertJob, upsertBillingCustomer, upsertSubscription, type D1Like } from "@damnproof/database";
import { parseStripeEvent, verifyStripeSignature, type StripeEvent } from "@damnproof/billing";
import { parsePullRequestEvent, verifyGithubSignature } from "@damnproof/github";
import type { EvaluationJobMessage } from "@damnproof/schemas";
import { SlidingWindowRateLimiter, StructuredLogger } from "@damnproof/ops";

export type ApiEnv = { DB: D1Database; EVALUATIONS?: Queue; ENVIRONMENT: string; GITHUB_WEBHOOK_SECRET?: string; STRIPE_WEBHOOK_SECRET?: string };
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
      if (url.pathname === "/v1/jobs") return json({ error: "GITHUB_APP_NOT_ENABLED", message: "Job creation is enabled in the GitHub integration phase." }, 501, requestId);
      return json({ error: "NOT_FOUND", requestId }, 404);
    } catch {
      logger.error("request_error", { requestId, route: url.pathname, environment: env.ENVIRONMENT });
      return json({ error: "INTERNAL_ERROR", requestId }, 500);
    }
  }
};

function json(body: Record<string, unknown>, status = 200, requestId?: string): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(), "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...(requestId ? { "x-request-id": requestId } : {}) } });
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
  const deliveryKey = `github:delivery:${event.deliveryId}`;
  const commitKey = `github:commit:${event.repository}:${event.pullRequestNumber}:${event.commitSha}`;
  if (!await claimIdempotencyKey(env.DB as unknown as D1Like, tenantId, deliveryKey) || !await claimIdempotencyKey(env.DB as unknown as D1Like, tenantId, commitKey)) return json({ duplicate: true }, 202);

  const installationId = `gh-installation:${event.installationId}`;
  const repositoryId = `gh-repository:${event.repositoryId}`;
  await ensureInstallation(env.DB as unknown as D1Like, { id: installationId, tenantId, githubInstallationId: event.installationId });
  await ensureRepository(env.DB as unknown as D1Like, { id: repositoryId, tenantId, installationId, githubRepositoryId: event.repositoryId, fullName: event.repository, policyId: "research-report" });
  const message: EvaluationJobMessage = { schemaVersion: 1, tenantId, installationId, repositoryId, githubRepository: event.repository, pullRequestNumber: event.pullRequestNumber, commitSha: event.commitSha, deliveryId: event.deliveryId, changedFiles: [], policyId: "research-report", attempt: 0, limits: { maxFiles: 20, maxUrls: 50, maxDurationMs: 60_000, maxModelCalls: 5 } };
  await insertJob(env.DB as unknown as D1Like, { id: `job:${event.deliveryId}`, tenantId, repositoryId, deliveryId: event.deliveryId, commitSha: event.commitSha, payloadJson: JSON.stringify(message) });
  await env.EVALUATIONS.send(message);
  return json({ accepted: true, deliveryId: event.deliveryId }, 202);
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
  return { "access-control-allow-origin": "https://damnproof.pages.dev", "access-control-allow-methods": "GET,OPTIONS", "access-control-allow-headers": "content-type,authorization" };
}
