export type D1Result = { success: boolean; meta?: { changes?: number; [key: string]: unknown } };

export type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<D1Result>;
  all<T = unknown>(): Promise<{ results: T[] }>;
};

export type D1Like = { prepare(query: string): D1Statement };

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
  await db.prepare("INSERT OR IGNORE INTO installations (id, tenant_id, github_installation_id, created_at) VALUES (?, ?, ?, ?)").bind(input.id, input.tenantId, String(input.githubInstallationId), new Date().toISOString()).run();
}

export async function ensureRepository(db: D1Like, input: { id: string; tenantId: string; installationId: string; githubRepositoryId: number; fullName: string; policyId: string }): Promise<void> {
  await db.prepare("INSERT OR IGNORE INTO repositories (id, tenant_id, installation_id, github_repo_id, full_name, policy_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(input.id, input.tenantId, input.installationId, String(input.githubRepositoryId), input.fullName, input.policyId, new Date().toISOString(), new Date().toISOString()).run();
}

export async function upsertBillingCustomer(db: D1Like, tenantId: string, stripeCustomerId: string): Promise<void> {
  await db.prepare("INSERT INTO billing_customers (tenant_id, stripe_customer_id, created_at) VALUES (?, ?, ?) ON CONFLICT(tenant_id) DO UPDATE SET stripe_customer_id = excluded.stripe_customer_id").bind(tenantId, stripeCustomerId, new Date().toISOString()).run();
}

export async function upsertSubscription(db: D1Like, input: { id: string; tenantId: string; stripeSubscriptionId: string; plan: string; status: string; currentPeriodEnd?: string }): Promise<void> {
  await db.prepare("INSERT INTO subscriptions (id, tenant_id, stripe_subscription_id, plan, status, current_period_end, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(stripe_subscription_id) DO UPDATE SET plan = excluded.plan, status = excluded.status, current_period_end = excluded.current_period_end, updated_at = excluded.updated_at").bind(input.id, input.tenantId, input.stripeSubscriptionId, input.plan, input.status, input.currentPeriodEnd ?? null, new Date().toISOString(), new Date().toISOString()).run();
  await db.prepare("UPDATE accounts SET plan = ?, status = ?, updated_at = ? WHERE id = ?").bind(input.plan, input.status, new Date().toISOString(), input.tenantId).run();
}
