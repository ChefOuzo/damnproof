export type D1Result = { success: boolean; meta?: Record<string, unknown> };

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
  return result.success;
}

export async function insertJob(db: D1Like, input: { id: string; tenantId: string; repositoryId: string; deliveryId: string; commitSha: string; payloadJson: string }): Promise<void> {
  await db.prepare("INSERT INTO jobs (id, tenant_id, repository_id, delivery_id, commit_sha, status, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, ?)").bind(input.id, input.tenantId, input.repositoryId, input.deliveryId, input.commitSha, input.payloadJson, new Date().toISOString(), new Date().toISOString()).run();
}
