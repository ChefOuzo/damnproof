export type D1Result = { success: boolean; meta?: { changes?: number; [key: string]: unknown } };

export type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<D1Result>;
  all<T = unknown>(): Promise<{ results: T[] }>;
};

export type D1Like = { prepare(query: string): D1Statement };

export type AccountRecord = { id: string; owner_github_id: string; plan: string; status: string };

export async function upsertAccountForGithubUser(db: D1Like, githubUserId: string): Promise<string> {
  const tenantId = `acct:github:${githubUserId}`;
  const now = new Date().toISOString();
  await db.prepare("INSERT INTO accounts (id, owner_github_id, plan, status, created_at, updated_at) VALUES (?, ?, 'free', 'active', ?, ?) ON CONFLICT(owner_github_id) DO UPDATE SET updated_at = excluded.updated_at").bind(tenantId, githubUserId, now, now).run();
  return tenantId;
}

export async function findAccountByTenant(db: D1Like, tenantId: string): Promise<AccountRecord | null> {
  return db.prepare("SELECT id, owner_github_id, plan, status FROM accounts WHERE id = ? LIMIT 1").bind(tenantId).first<AccountRecord>();
}

export async function findInstallationTenant(db: D1Like, githubInstallationId: number): Promise<string | null> {
  const row = await db.prepare("SELECT tenant_id FROM installations WHERE github_installation_id = ? AND uninstalled_at IS NULL LIMIT 1").bind(String(githubInstallationId)).first<{ tenant_id: string }>();
  return row?.tenant_id ?? null;
}

export async function countPrivateRepositories(db: D1Like, tenantId: string): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS count FROM repositories WHERE tenant_id = ? AND is_private = 1").bind(tenantId).first<{ count: number }>();
  return typeof row?.count === "number" ? row.count : 0;
}

export async function bindInstallationToTenant(db: D1Like, tenantId: string, githubInstallationId: number, installerGithubId?: string): Promise<boolean> {
  const result = await db.prepare("UPDATE installations SET tenant_id = ?, uninstalled_at = NULL, updated_at = ? WHERE github_installation_id = ? AND uninstalled_at IS NULL AND (installer_github_id = ? OR installer_github_id IS NULL)").bind(tenantId, new Date().toISOString(), String(githubInstallationId), installerGithubId ?? "").run();
  return result.success && (result.meta?.changes ?? 0) > 0;
}

export async function markInstallationUninstalled(db: D1Like, githubInstallationId: number): Promise<void> {
  await db.prepare("UPDATE installations SET uninstalled_at = ?, updated_at = ? WHERE github_installation_id = ?").bind(new Date().toISOString(), new Date().toISOString(), String(githubInstallationId)).run();
}

export async function ensurePendingInstallation(db: D1Like, githubInstallationId: number, installerGithubId?: number): Promise<void> {
  const now = new Date().toISOString();
  await db.prepare("INSERT OR IGNORE INTO installations (id, tenant_id, github_installation_id, installer_github_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").bind(`gh-installation:${githubInstallationId}`, `pending-installation:${githubInstallationId}`, String(githubInstallationId), installerGithubId ? String(installerGithubId) : null, now, now).run();
}

export async function getSquareBillingCustomer(db: D1Like, tenantId: string): Promise<string | undefined> {
  const row = await db.prepare("SELECT square_customer_id FROM square_billing_customers WHERE tenant_id = ? LIMIT 1").bind(tenantId).first<{ square_customer_id: string }>();
  return row?.square_customer_id;
}

export async function findTenantBySquareCustomer(db: D1Like, squareCustomerId: string): Promise<string | null> {
  const row = await db.prepare("SELECT tenant_id FROM square_billing_customers WHERE square_customer_id = ? LIMIT 1").bind(squareCustomerId).first<{ tenant_id: string }>();
  return row?.tenant_id ?? null;
}

export async function findTenantBySquareSubscription(db: D1Like, squareSubscriptionId: string): Promise<string | null> {
  const row = await db.prepare("SELECT tenant_id FROM square_subscriptions WHERE square_subscription_id = ? LIMIT 1").bind(squareSubscriptionId).first<{ tenant_id: string }>();
  return row?.tenant_id ?? null;
}

export async function reserveEvaluationUsage(db: D1Like, tenantId: string, periodStart: string, maxEvaluations: number): Promise<boolean> {
  const now = new Date().toISOString();
  const result = await db.prepare("INSERT INTO usage_counters (id, tenant_id, period_start, metric, value, created_at, updated_at) VALUES (?, ?, ?, 'evaluations', 1, ?, ?) ON CONFLICT(tenant_id, period_start, metric) DO UPDATE SET value = value + 1, updated_at = excluded.updated_at WHERE usage_counters.value < ?").bind(`usage:${tenantId}:${periodStart}:evaluations`, tenantId, periodStart, now, now, maxEvaluations).run();
  return result.success && (result.meta?.changes ?? 0) === 1;
}

export async function healthCheck(db: D1Like): Promise<boolean> {
  try {
    const row = await db.prepare("SELECT 1 AS ok").first<{ ok: number }>();
    return row?.ok === 1;
  } catch {
    return false;
  }
}

export async function claimIdempotencyKey(db: D1Like, tenantId: string, key: string): Promise<boolean> {
  const result = await db.prepare("INSERT OR IGNORE INTO idempotency_keys (tenant_id, key, created_at) VALUES (?, ?, ?)").bind(tenantId, key, new Date().toISOString()).run();
  return result.success && result.meta?.changes === 1;
}

export type StoredJob = { id: string; repository_id: string; delivery_id: string; commit_sha: string; payload_json: string; status: string };

export async function findJobByDelivery(db: D1Like, tenantId: string, deliveryId: string): Promise<StoredJob | null> {
  return db.prepare("SELECT id, repository_id, delivery_id, commit_sha, payload_json, status FROM jobs WHERE tenant_id = ? AND delivery_id = ? LIMIT 1").bind(tenantId, deliveryId).first<StoredJob>();
}

export async function findJobByCommit(db: D1Like, tenantId: string, repositoryId: string, commitSha: string): Promise<StoredJob | null> {
  return db.prepare("SELECT id, repository_id, delivery_id, commit_sha, payload_json, status FROM jobs WHERE tenant_id = ? AND repository_id = ? AND commit_sha = ? LIMIT 1").bind(tenantId, repositoryId, commitSha).first<StoredJob>();
}

export async function markJobEnqueued(db: D1Like, tenantId: string, deliveryId: string): Promise<void> {
  await db.prepare("UPDATE jobs SET status = 'enqueued', updated_at = ? WHERE tenant_id = ? AND delivery_id = ?").bind(new Date().toISOString(), tenantId, deliveryId).run();
}

export async function claimPublicationLease(db: D1Like, key: string, leaseMs = 300_000): Promise<string | undefined> {
  const now = Date.now();
  const expiresAt = new Date(now + leaseMs).toISOString();
  const ownerToken = globalThis.crypto.randomUUID();
  const result = await db.prepare("INSERT INTO publication_leases (lease_key, owner_token, expires_at, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(lease_key) DO UPDATE SET owner_token = excluded.owner_token, expires_at = excluded.expires_at WHERE publication_leases.expires_at <= ?").bind(key, ownerToken, expiresAt, new Date(now).toISOString(), new Date(now).toISOString()).run();
  return result.success && result.meta?.changes === 1 ? ownerToken : undefined;
}

export async function releasePublicationLease(db: D1Like, key: string, ownerToken: string): Promise<void> {
  await db.prepare("DELETE FROM publication_leases WHERE lease_key = ? AND owner_token = ?").bind(key, ownerToken).run();
}

export type PersistedEvaluation = {
  evaluationId: string;
  tenantId: string;
  jobId: string;
  status: string;
  score?: number;
  resultHash: string;
  metadataJson: string;
  findings: Array<{ id: string; category: string; severity: string; file: string; lineStart?: number; lineEnd?: number; message: string; remediation?: string; claimText?: string; evidenceJson?: string }>;
};

export async function persistEvaluation(db: D1Like, input: PersistedEvaluation): Promise<void> {
  const now = new Date().toISOString();
  await db.prepare("INSERT OR REPLACE INTO evaluations (id, tenant_id, job_id, status, score, result_hash, metadata_json, created_at, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(input.evaluationId, input.tenantId, input.jobId, input.status, input.score ?? null, input.resultHash, input.metadataJson, now, now).run();
  for (const finding of input.findings) {
    await db.prepare("INSERT OR REPLACE INTO findings (id, tenant_id, evaluation_id, category, severity, file, line_start, line_end, message, remediation, claim_text, evidence_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(`${input.tenantId}:${input.evaluationId}:${finding.id}`, input.tenantId, input.evaluationId, finding.category, finding.severity, finding.file, finding.lineStart ?? null, finding.lineEnd ?? null, finding.message, finding.remediation ?? null, finding.claimText ?? null, finding.evidenceJson ?? null, now).run();
  }
  await db.prepare("UPDATE jobs SET status = 'completed', updated_at = ? WHERE id = ? AND tenant_id = ?").bind(now, input.jobId, input.tenantId).run();
}

export async function listEvaluationsForTenant(db: D1Like, tenantId: string): Promise<Array<Record<string, unknown>>> {
  const result = await db.prepare("SELECT id, status, score, metadata_json, created_at, completed_at FROM evaluations WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 100").bind(tenantId).all<Record<string, unknown>>();
  return result.results;
}

export async function deleteEvaluationForTenant(db: D1Like, tenantId: string, evaluationId: string): Promise<void> {
  await db.prepare("DELETE FROM findings WHERE tenant_id = ? AND evaluation_id = ?").bind(tenantId, evaluationId).run();
  await db.prepare("DELETE FROM evaluations WHERE tenant_id = ? AND id = ?").bind(tenantId, evaluationId).run();
}

export async function insertJob(db: D1Like, input: { id: string; tenantId: string; repositoryId: string; deliveryId: string; commitSha: string; payloadJson: string }): Promise<boolean> {
  const result = await db.prepare("INSERT OR IGNORE INTO jobs (id, tenant_id, repository_id, delivery_id, commit_sha, status, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, ?)").bind(input.id, input.tenantId, input.repositoryId, input.deliveryId, input.commitSha, input.payloadJson, new Date().toISOString(), new Date().toISOString()).run();
  return result.success && result.meta?.changes === 1;
}

export async function ensureInstallation(db: D1Like, input: { id: string; tenantId: string; githubInstallationId: number }): Promise<void> {
  await db.prepare("INSERT OR IGNORE INTO installations (id, tenant_id, github_installation_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").bind(input.id, input.tenantId, String(input.githubInstallationId), new Date().toISOString(), new Date().toISOString()).run();
}

export async function ensureRepository(db: D1Like, input: { id: string; tenantId: string; installationId: string; githubRepositoryId: number; fullName: string; policyId: string; isPrivate?: boolean }): Promise<void> {
  await db.prepare("INSERT INTO repositories (id, tenant_id, installation_id, github_repo_id, full_name, policy_id, is_private, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(tenant_id, github_repo_id) DO UPDATE SET is_private = excluded.is_private, updated_at = excluded.updated_at").bind(input.id, input.tenantId, input.installationId, String(input.githubRepositoryId), input.fullName, input.policyId, input.isPrivate === true ? 1 : 0, new Date().toISOString(), new Date().toISOString()).run();
}

export async function upsertSquareBillingCustomer(db: D1Like, tenantId: string, squareCustomerId: string): Promise<void> {
  await db.prepare("INSERT INTO square_billing_customers (tenant_id, square_customer_id, created_at) VALUES (?, ?, ?) ON CONFLICT(tenant_id) DO UPDATE SET square_customer_id = excluded.square_customer_id").bind(tenantId, squareCustomerId, new Date().toISOString()).run();
}

export async function upsertSquareSubscription(db: D1Like, input: { id: string; tenantId: string; squareSubscriptionId: string; squareCustomerId: string; plan: string; status: string; currentPeriodEnd?: string }): Promise<void> {
  const now = new Date().toISOString();
  await db.prepare("INSERT INTO square_subscriptions (id, tenant_id, square_subscription_id, square_customer_id, plan, status, current_period_end, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(square_subscription_id) DO UPDATE SET tenant_id = excluded.tenant_id, square_customer_id = excluded.square_customer_id, plan = excluded.plan, status = excluded.status, current_period_end = excluded.current_period_end, updated_at = excluded.updated_at").bind(input.id, input.tenantId, input.squareSubscriptionId, input.squareCustomerId, input.plan, input.status, input.currentPeriodEnd ?? null, now, now).run();
  await db.prepare("DELETE FROM square_pending_subscriptions WHERE square_subscription_id = ?").bind(input.squareSubscriptionId).run();
  await db.prepare("UPDATE accounts SET plan = ?, status = ?, updated_at = ? WHERE id = ?").bind(input.plan, input.status, now, input.tenantId).run();
}

export async function upsertPendingSquareSubscription(db: D1Like, input: { squareSubscriptionId: string; squareCustomerId: string; planVariationId?: string; status: string; currentPeriodEnd?: string }): Promise<void> {
  const now = new Date().toISOString();
  await db.prepare("INSERT INTO square_pending_subscriptions (square_subscription_id, square_customer_id, plan_variation_id, status, current_period_end, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(square_subscription_id) DO UPDATE SET square_customer_id = excluded.square_customer_id, plan_variation_id = excluded.plan_variation_id, status = excluded.status, current_period_end = excluded.current_period_end, updated_at = excluded.updated_at").bind(input.squareSubscriptionId, input.squareCustomerId, input.planVariationId ?? null, input.status, input.currentPeriodEnd ?? null, now, now).run();
}

export async function linkPendingSquareSubscriptions(db: D1Like, tenantId: string, squareCustomerId: string, planForVariation: (variationId?: string) => string): Promise<void> {
  const result = await db.prepare("SELECT square_subscription_id, plan_variation_id, status, current_period_end FROM square_pending_subscriptions WHERE square_customer_id = ?").bind(squareCustomerId).all<{ square_subscription_id: string; plan_variation_id?: string; status: string; current_period_end?: string }>();
  for (const row of result.results) await upsertSquareSubscription(db, { id: `square:${row.square_subscription_id}`, tenantId, squareSubscriptionId: row.square_subscription_id, squareCustomerId, plan: planForVariation(row.plan_variation_id), status: row.status, currentPeriodEnd: row.current_period_end });
}
