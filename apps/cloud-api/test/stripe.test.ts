import { describe, expect, it } from "vitest";
import worker from "../src/index.js";

function fakeDb() {
  const keys = new Set<string>();
  return { prepare(sql: string) { let values: unknown[] = []; return { bind(...args: unknown[]) { values = args; return this; }, async first<T>() { return { ok: 1 } as T; }, async run() { if (sql.includes("idempotency_keys")) { const key = `${String(values[0])}:${String(values[1])}`; if (keys.has(key)) return { success: false, meta: { changes: 0 } }; keys.add(key); } return { success: true, meta: { changes: 1 } }; }, async all<T>() { return { results: [] as T[] }; } }; } };
}

async function sign(body: string, timestamp: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("whsec_test"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`));
  return `t=${timestamp},v1=${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

describe("Stripe webhook route", () => {
  it("accepts a verified event once and deduplicates a replay", async () => {
    const body = JSON.stringify({ id: "evt_123", type: "customer.subscription.updated", data: { object: { id: "sub_123", customer: "cus_123", status: "active", metadata: { tenant_id: "tenant-123", plan: "personal" } } } });
    const header = await sign(body, Math.floor(Date.now() / 1000));
    const env = { DB: fakeDb() as never, ENVIRONMENT: "test", STRIPE_WEBHOOK_SECRET: "whsec_test" };
    const first = await worker.fetch(new Request("https://api.example/webhooks/stripe", { method: "POST", body, headers: { "stripe-signature": header } }), env);
    const second = await worker.fetch(new Request("https://api.example/webhooks/stripe", { method: "POST", body, headers: { "stripe-signature": header } }), env);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect((await second.json()).duplicate).toBe(true);
  });
});
