import { claimIdempotencyKey, countPrivateRepositories, deleteEvaluationForTenant, ensureInstallation, ensurePendingInstallation, ensureRepository, findAccountByTenant, findInstallationTenant, findJobByCommit, findJobByDelivery, findTenantBySquareCustomer, findTenantBySquareSubscription, healthCheck, insertJob, linkPendingSquareSubscriptions, listEvaluationsForTenant, markInstallationUninstalled, markJobEnqueued, reserveEvaluationUsage, upsertAccountForGithubUser, upsertPendingSquareSubscription, upsertSquareBillingCustomer, upsertSquareSubscription, bindInstallationToTenant, type D1Like } from "@damnproof/database";
import { parseSquareEvent, SquareClient, verifySquareSignature, type SquareEvent } from "@damnproof/billing";
import { parseInstallationEvent, parsePullRequestEvent, verifyGithubSignature } from "@damnproof/github";
import type { EvaluationJobMessage } from "@damnproof/schemas";
import { SlidingWindowRateLimiter, StructuredLogger } from "@damnproof/ops";
import { clearSessionCookie, installStateCookieName, issueSession, issueSignedState, oauthStateCookieName, sessionCookie, sessionCookieName, stateCookie, verifyCookie, verifyCookieClaims, verifySession, verifySessionClaims, verifySignedState } from "./auth.js";

export type ApiEnv = { DB: D1Database; EVALUATIONS?: Queue; ENVIRONMENT: string; GITHUB_WEBHOOK_SECRET?: string; GITHUB_APP_INSTALL_URL?: string; GITHUB_OAUTH_CLIENT_ID?: string; GITHUB_OAUTH_CLIENT_SECRET?: string; GITHUB_OAUTH_REDIRECT_URI?: string; SQUARE_ACCESS_TOKEN?: string; SQUARE_WEBHOOK_SIGNATURE_KEY?: string; SQUARE_WEBHOOK_URL?: string; SQUARE_LOCATION_ID?: string; SQUARE_API_BASE_URL?: string; SQUARE_PLAN_PERSONAL?: string; SQUARE_PLAN_TEAMS?: string; SQUARE_PLAN_AGENCY?: string; SQUARE_AMOUNT_PERSONAL_CENTS?: string; SQUARE_AMOUNT_TEAMS_CENTS?: string; SQUARE_AMOUNT_AGENCY_CENTS?: string; APP_ORIGIN?: string; AUTH_SESSION_SECRET?: string };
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
      if (url.pathname === "/webhooks/square" && request.method === "POST") return await handleSquareWebhook(request, env);
      if (url.pathname === "/auth/github/start" && request.method === "GET") return await handleGithubOAuthStart(request, env);
      if (url.pathname === "/auth/github/callback" && request.method === "GET") return await handleGithubOAuthCallback(request, env);
      if (url.pathname === "/auth/github/install" && request.method === "GET") return await handleGithubInstall(request, env);
      if (url.pathname === "/auth/github/setup" && request.method === "GET") return await handleGithubSetup(request, env);
      if (url.pathname === "/auth/me" && request.method === "GET") return await handleAuthMe(request, env);
      if (url.pathname === "/auth/logout" && request.method === "POST") return new Response(null, { status: 204, headers: { ...corsHeaders(), "set-cookie": clearSessionCookie() } });
      if (url.pathname === "/v1/evaluations" && request.method === "GET") return await handleEvaluationList(request, env);
      if (url.pathname.startsWith("/v1/evaluations/") && request.method === "DELETE") return await handleEvaluationDelete(request, env);
      if (url.pathname === "/v1/billing/checkout" && request.method === "POST") return await handleCheckout(request, env);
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
  const tenantId = await verifySession(request.headers.get("authorization"), env.AUTH_SESSION_SECRET) ?? await verifyCookie(request.headers.get("cookie"), "damnproof_session", env.AUTH_SESSION_SECRET);
  return tenantId ?? json({ error: "UNAUTHORIZED" }, 401);
}

async function handleAuthMe(request: Request, env: ApiEnv): Promise<Response> {
  const tenant = await authenticatedTenant(request, env);
  if (tenant instanceof Response) return tenant;
  const account = await findAccountByTenant(env.DB as unknown as D1Like, tenant);
  return account ? json({ authenticated: true, tenantId: tenant, plan: account.plan, status: account.status }) : json({ error: "ACCOUNT_NOT_FOUND" }, 404);
}

async function handleGithubOAuthStart(request: Request, env: ApiEnv): Promise<Response> {
  if (!env.AUTH_SESSION_SECRET) return json({ error: "CONFIGURATION_REQUIRED", missing: "AUTH_SESSION_SECRET" }, 503);
  if (!env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_REDIRECT_URI) return json({ error: "CONFIGURATION_REQUIRED", missing: "GITHUB_OAUTH_CLIENT_ID,GITHUB_OAUTH_REDIRECT_URI" }, 503);
  const state = await issueSignedState(globalThis.crypto.randomUUID(), env.AUTH_SESSION_SECRET);
  const target = new URL("https://github.com/login/oauth/authorize");
  target.searchParams.set("client_id", env.GITHUB_OAUTH_CLIENT_ID);
  target.searchParams.set("redirect_uri", env.GITHUB_OAUTH_REDIRECT_URI);
  target.searchParams.set("scope", "read:user user:email");
  target.searchParams.set("state", state);
  return new Response(null, { status: 302, headers: { location: target.toString(), "set-cookie": stateCookie(oauthStateCookieName(), state) } });
}

async function handleGithubOAuthCallback(request: Request, env: ApiEnv): Promise<Response> {
  if (!env.AUTH_SESSION_SECRET || !env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_CLIENT_SECRET || !env.GITHUB_OAUTH_REDIRECT_URI) return json({ error: "CONFIGURATION_REQUIRED", missing: "GITHUB_OAUTH_CLIENT_ID,GITHUB_OAUTH_CLIENT_SECRET,GITHUB_OAUTH_REDIRECT_URI,AUTH_SESSION_SECRET" }, 503);
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieStateToken = await cookieValue(request.headers.get("cookie"), oauthStateCookieName());
  const cookieState = await verifySignedState(cookieStateToken, env.AUTH_SESSION_SECRET);
  const stateValue = await verifySignedState(state ?? undefined, env.AUTH_SESSION_SECRET);
  if (!code || !state || !cookieState || !stateValue || cookieState !== stateValue) return json({ error: "INVALID_OAUTH_STATE" }, 400);
  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", { method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify({ client_id: env.GITHUB_OAUTH_CLIENT_ID, client_secret: env.GITHUB_OAUTH_CLIENT_SECRET, code, redirect_uri: env.GITHUB_OAUTH_REDIRECT_URI }) });
  if (!tokenResponse.ok) return json({ error: "GITHUB_OAUTH_FAILED" }, 502);
  const token = await tokenResponse.json() as { access_token?: string };
  if (!token.access_token) return json({ error: "GITHUB_OAUTH_FAILED" }, 502);
  const userResponse = await fetch("https://api.github.com/user", { headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token.access_token}`, "x-github-api-version": "2022-11-28", "user-agent": "DamnProof/0.1" } });
  if (!userResponse.ok) return json({ error: "GITHUB_IDENTITY_FAILED" }, 502);
  const user = await userResponse.json() as { id?: number };
  if (!user.id) return json({ error: "GITHUB_IDENTITY_FAILED" }, 502);
  const tenantId = await upsertAccountForGithubUser(env.DB as unknown as D1Like, String(user.id));
  const session = await issueSession({ tenantId, githubUserId: String(user.id), expiresAt: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7 }, env.AUTH_SESSION_SECRET);
  const target = new URL(env.APP_ORIGIN ?? "https://damnproof.pages.dev");
  target.pathname = `${target.pathname.replace(/\/$/, "")}/app/index.html`;
  return new Response(null, { status: 302, headers: { location: target.toString(), "set-cookie": sessionCookie(session) } });
}

async function handleGithubInstall(request: Request, env: ApiEnv): Promise<Response> {
  if (!env.AUTH_SESSION_SECRET) return json({ error: "CONFIGURATION_REQUIRED", missing: "AUTH_SESSION_SECRET" }, 503);
  const tenant = await authenticatedTenant(request, env);
  if (tenant instanceof Response) return tenant;
  if (!env.GITHUB_APP_INSTALL_URL) return json({ error: "CONFIGURATION_REQUIRED", missing: "GITHUB_APP_INSTALL_URL" }, 503);
  const state = await issueSignedState(tenant, env.AUTH_SESSION_SECRET);
  const target = new URL(env.GITHUB_APP_INSTALL_URL);
  target.searchParams.set("state", state);
  return new Response(null, { status: 302, headers: { location: target.toString(), "set-cookie": stateCookie(installStateCookieName(), state) } });
}

async function handleGithubSetup(request: Request, env: ApiEnv): Promise<Response> {
  if (!env.AUTH_SESSION_SECRET) return json({ error: "CONFIGURATION_REQUIRED", missing: "AUTH_SESSION_SECRET" }, 503);
  const url = new URL(request.url);
  const installationId = Number(url.searchParams.get("installation_id"));
  const returnedState = url.searchParams.get("state");
  const tenant = await authenticatedTenant(request, env);
  const stateTenant = await verifySignedState(await cookieValue(request.headers.get("cookie"), installStateCookieName()), env.AUTH_SESSION_SECRET);
  const sessionClaims = await verifyCookieClaims(request.headers.get("cookie"), sessionCookieName(), env.AUTH_SESSION_SECRET);
  const resolvedTenant = tenant instanceof Response ? stateTenant : tenant;
  const installState = await cookieValue(request.headers.get("cookie"), installStateCookieName());
  if (!resolvedTenant || !stateTenant || !returnedState || returnedState !== installState || stateTenant !== resolvedTenant || !sessionClaims?.githubUserId || !Number.isSafeInteger(installationId) || installationId <= 0) return json({ error: "UNAUTHORIZED_INSTALLATION" }, 401);
  if (!await bindInstallationToTenant(env.DB as unknown as D1Like, resolvedTenant, installationId, sessionClaims.githubUserId)) return json({ error: "INSTALLATION_NOT_FOUND" }, 404);
  const target = new URL(`${env.APP_ORIGIN ?? "https://damnproof.pages.dev"}/app/index.html`);
  target.searchParams.set("installed", "1");
  return new Response(null, { status: 302, headers: { location: target.toString() } });
}

async function cookieValue(header: string | null, name: string): Promise<string | undefined> {
  return header?.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`))?.slice(name.length + 1);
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

async function handleCheckout(request: Request, env: ApiEnv): Promise<Response> {
  const tenant = await authenticatedTenant(request, env);
  if (tenant instanceof Response) return tenant;
  if (!env.SQUARE_ACCESS_TOKEN || !env.SQUARE_LOCATION_ID) return json({ error: "CONFIGURATION_REQUIRED", missing: "SQUARE_ACCESS_TOKEN,SQUARE_LOCATION_ID" }, 503);
  const account = await findAccountByTenant(env.DB as unknown as D1Like, tenant);
  if (!account) return json({ error: "ACCOUNT_NOT_FOUND" }, 404);
  const rawBody = await readBoundedBody(request, 16_000);
  if (rawBody === undefined) return json({ error: "PAYLOAD_TOO_LARGE" }, 413);
  let requested: unknown;
  try { requested = JSON.parse(rawBody || "{}"); } catch { return json({ error: "INVALID_JSON" }, 400); }
  const plan = requested && typeof requested === "object" && typeof (requested as Record<string, unknown>).plan === "string" ? String((requested as Record<string, unknown>).plan) : "";
  const squarePlan = squarePlanConfig(env, plan);
  if (!squarePlan) return json({ error: "INVALID_OR_UNCONFIGURED_PLAN" }, 400);
  const origin = env.APP_ORIGIN ?? "https://damnproof.pages.dev";
  try {
    const link = await new SquareClient(undefined, env.SQUARE_API_BASE_URL).createPaymentLink({ accessToken: env.SQUARE_ACCESS_TOKEN, locationId: env.SQUARE_LOCATION_ID, planVariationId: squarePlan.variationId, amountCents: squarePlan.amountCents, plan, tenantId: tenant, successUrl: `${origin}/app/settings.html?checkout=success&provider=square` });
    return json({ id: link.id, url: link.url });
  } catch { return json({ error: "CHECKOUT_UNAVAILABLE" }, 502); }
}

type SquarePlanConfig = { variationId: string; amountCents: number };

function squarePlanConfig(env: ApiEnv, plan: string): SquarePlanConfig | undefined {
  const values: Record<string, [string | undefined, string | undefined]> = {
    personal: [env.SQUARE_PLAN_PERSONAL, env.SQUARE_AMOUNT_PERSONAL_CENTS],
    teams: [env.SQUARE_PLAN_TEAMS, env.SQUARE_AMOUNT_TEAMS_CENTS],
    agency: [env.SQUARE_PLAN_AGENCY, env.SQUARE_AMOUNT_AGENCY_CENTS]
  };
  const [variationId, amount] = values[plan] ?? [];
  const amountCents = Number(amount);
  return variationId && Number.isSafeInteger(amountCents) && amountCents > 0 ? { variationId, amountCents } : undefined;
}

function squarePlanForVariation(env: ApiEnv, variationId?: string): string {
  if (variationId && variationId === env.SQUARE_PLAN_PERSONAL) return "personal";
  if (variationId && variationId === env.SQUARE_PLAN_TEAMS) return "teams";
  if (variationId && variationId === env.SQUARE_PLAN_AGENCY) return "agency";
  return "personal";
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" ? value as Record<string, unknown> : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

async function handleSquareWebhook(request: Request, env: ApiEnv): Promise<Response> {
  if (!env.SQUARE_WEBHOOK_SIGNATURE_KEY || !env.SQUARE_WEBHOOK_URL) return json({ error: "CONFIGURATION_REQUIRED", missing: "SQUARE_WEBHOOK_SIGNATURE_KEY,SQUARE_WEBHOOK_URL" }, 503);
  const rawBody = await readBoundedBody(request, 1_000_000);
  if (rawBody === undefined) return json({ error: "PAYLOAD_TOO_LARGE" }, 413);
  if (!await verifySquareSignature(rawBody, request.headers.get("x-square-hmacsha256-signature"), env.SQUARE_WEBHOOK_SIGNATURE_KEY, env.SQUARE_WEBHOOK_URL)) return json({ error: "INVALID_SIGNATURE" }, 401);
  const event = parseSquareEvent(rawBody);
  if (!event) return json({ error: "INVALID_EVENT" }, 400);
  const db = env.DB as unknown as D1Like;
  if (!await claimIdempotencyKey(db, "square-system", `square:event:${event.event_id}`)) return json({ duplicate: true }, 200);
  await applySquareEvent(db, event, env);
  return json({ received: true }, 200);
}

async function applySquareEvent(db: D1Like, event: SquareEvent, env: ApiEnv): Promise<void> {
  const root = event.data.object ?? {};
  if (event.type === "order.updated") {
    const order = recordValue(root.order) ?? root;
    const metadata = recordValue(order.metadata) ?? {};
    const tenantId = stringValue(metadata.damnproof_tenant_id) ?? (stringValue(order.reference_id)?.startsWith("acct:github:") ? stringValue(order.reference_id) : undefined);
    const customerId = stringValue(order.customer_id);
    if (tenantId && customerId) {
      await upsertSquareBillingCustomer(db, tenantId, customerId);
      await linkPendingSquareSubscriptions(db, tenantId, customerId, (variationId) => squarePlanForVariation(env, variationId));
    }
    return;
  }
  if (event.type === "invoice.scheduled_charge_failed") {
    const invoice = recordValue(root.invoice) ?? root;
    const subscriptionId = stringValue(invoice.subscription_id);
    const tenantId = subscriptionId ? await findTenantBySquareSubscription(db, subscriptionId) : null;
    if (tenantId) await db.prepare("UPDATE accounts SET status = ?, updated_at = ? WHERE id = ?").bind("past_due", new Date().toISOString(), tenantId).run();
    return;
  }
  if (!["subscription.created", "subscription.updated"].includes(event.type)) return;
  const subscription = recordValue(root.subscription) ?? root;
  const subscriptionId = stringValue(subscription.id);
  const customerId = stringValue(subscription.customer_id);
  if (!subscriptionId || !customerId) return;
  const variationId = stringValue(subscription.plan_variation_id);
  const rawStatus = stringValue(subscription.status)?.toLowerCase() ?? "active";
  const status = rawStatus === "canceled" || rawStatus === "deactivated" ? "canceled" : rawStatus === "paused" ? "past_due" : "active";
  const periodEnd = stringValue(subscription.charged_through_date) ?? stringValue(subscription.next_bill_date);
  const tenantId = await findTenantBySquareCustomer(db, customerId);
  if (!tenantId) {
    await upsertPendingSquareSubscription(db, { squareSubscriptionId: subscriptionId, squareCustomerId: customerId, planVariationId: variationId, status, currentPeriodEnd: periodEnd });
    return;
  }
  await upsertSquareSubscription(db, { id: `square:${subscriptionId}`, tenantId, squareSubscriptionId: subscriptionId, squareCustomerId: customerId, plan: status === "canceled" ? "free" : squarePlanForVariation(env, variationId), status, currentPeriodEnd: periodEnd });
}

async function handleGithubWebhook(request: Request, env: ApiEnv): Promise<Response> {
  if (!env.GITHUB_WEBHOOK_SECRET) return json({ error: "CONFIGURATION_REQUIRED", missing: "GITHUB_WEBHOOK_SECRET" }, 503);
  const rawBody = await readBoundedBody(request, 2_000_000);
  if (rawBody === undefined) return json({ error: "PAYLOAD_TOO_LARGE" }, 413);
  const valid = await verifyGithubSignature(rawBody, request.headers.get("x-hub-signature-256"), env.GITHUB_WEBHOOK_SECRET);
  if (!valid) return json({ error: "INVALID_SIGNATURE" }, 401);
  let payload: unknown;
  try { payload = JSON.parse(rawBody); } catch { return json({ error: "INVALID_JSON" }, 400); }
  const installationEvent = parseInstallationEvent(request.headers.get("x-github-event"), payload);
  if (installationEvent) {
    const db = env.DB as unknown as D1Like;
    if (installationEvent.action === "deleted") await markInstallationUninstalled(db, installationEvent.installationId);
    else await ensurePendingInstallation(db, installationEvent.installationId, installationEvent.installerGithubId);
    return json({ received: true }, 202);
  }
  if (!env.EVALUATIONS) return json({ error: "CONFIGURATION_REQUIRED", missing: "EVALUATIONS" }, 503);
  const event = parsePullRequestEvent(request.headers.get("x-github-event"), request.headers.get("x-github-delivery"), payload);
  if (!event) return json({ ignored: true }, 202);

  const db = env.DB as unknown as D1Like;
  const boundTenant = await findInstallationTenant(db, event.installationId);
  const accountTenant = boundTenant ? await findAccountByTenant(db, boundTenant) : null;
  if (env.ENVIRONMENT !== "test" && (!boundTenant || !accountTenant || accountTenant.status !== "active")) {
    logger.warn("github_installation_not_bound", { installationId: event.installationId, repository: event.repository, deliveryId: event.deliveryId });
    return json({ error: "INSTALLATION_NOT_BOUND" }, 403);
  }
  const tenantId = boundTenant ?? `github-installation:${event.installationId}`;
  const installationId = `gh-installation:${event.installationId}`;
  const repositoryId = `gh-repository:${event.repositoryId}`;
  if (!boundTenant) await ensureInstallation(db, { id: installationId, tenantId, githubInstallationId: event.installationId });
  const limits = accountTenant ? planLimits(accountTenant.plan) : { maxFiles: 20, maxUrls: 50, maxDurationMs: 60_000, maxModelCalls: 5 };
  const message: EvaluationJobMessage = { schemaVersion: 1, tenantId, installationId, repositoryId, githubRepository: event.repository, pullRequestNumber: event.pullRequestNumber, commitSha: event.commitSha, deliveryId: event.deliveryId, changedFiles: [], policyId: "research-report", attempt: 0, limits };
  const existingByCommit = await findJobByCommit(db, tenantId, repositoryId, event.commitSha);
  if (existingByCommit) return await recoverExistingJob(existingByCommit, env, tenantId);
  const existingByDelivery = await findJobByDelivery(db, tenantId, event.deliveryId);
  if (existingByDelivery) return await recoverExistingJob(existingByDelivery, env, tenantId);
  if (accountTenant && event.isPrivate && await countPrivateRepositories(db, tenantId) >= planPrivateRepositoryLimit(accountTenant.plan)) return json({ error: "PRIVATE_REPOSITORY_LIMIT" }, 403);
  await ensureRepository(db, { id: repositoryId, tenantId, installationId, githubRepositoryId: event.repositoryId, fullName: event.repository, policyId: "research-report", isPrivate: event.isPrivate });
  if (accountTenant && !await reserveEvaluationUsage(db, tenantId, currentPeriodStart(), planEvaluationLimit(accountTenant.plan))) return json({ error: "EVALUATION_LIMIT" }, 429);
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

function currentPeriodStart(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function planLimits(plan: string): EvaluationJobMessage["limits"] {
  const limits: Record<string, EvaluationJobMessage["limits"]> = {
    free: { maxFiles: 10, maxUrls: 25, maxDurationMs: 60_000, maxModelCalls: 0 },
    personal: { maxFiles: 25, maxUrls: 75, maxDurationMs: 90_000, maxModelCalls: 10 },
    teams: { maxFiles: 50, maxUrls: 150, maxDurationMs: 120_000, maxModelCalls: 25 },
    agency: { maxFiles: 100, maxUrls: 300, maxDurationMs: 180_000, maxModelCalls: 50 },
    enterprise: { maxFiles: 500, maxUrls: 1000, maxDurationMs: 300_000, maxModelCalls: 100 }
  };
  return limits[plan] ?? limits.free;
}

function planEvaluationLimit(plan: string): number {
  return ({ free: 100, personal: 500, teams: 2_000, agency: 10_000, enterprise: Number.MAX_SAFE_INTEGER } as Record<string, number>)[plan] ?? 100;
}

function planPrivateRepositoryLimit(plan: string): number {
  return ({ free: 0, personal: 1, teams: 10, agency: 50, enterprise: Number.MAX_SAFE_INTEGER } as Record<string, number>)[plan] ?? 0;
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
  return { "access-control-allow-origin": "https://damnproof.pages.dev", "access-control-allow-methods": "GET,POST,DELETE,OPTIONS", "access-control-allow-headers": "content-type,authorization", "access-control-allow-credentials": "true", "vary": "Origin" };
}
