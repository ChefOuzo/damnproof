import { describe, expect, it } from "vitest";
import worker from "../src/index.js";

function fakeDb() {
  const keys = new Set<string>();
  return { prepare(sql: string) { let values: unknown[] = []; return { bind(...args: unknown[]) { values = args; return this; }, async first<T>() { return { ok: 1 } as T; }, async run() { if (sql.includes("idempotency_keys")) { const key = `${String(values[0])}:${String(values[1])}`; if (keys.has(key)) return { success: false, meta: { changes: 0 } }; keys.add(key); } return { success: true, meta: { changes: 1 } }; }, async all<T>() { return { results: [] as T[] }; } }; } };
}

async function sign(body: string, notificationUrl: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("signature-key"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(notificationUrl + body));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

describe("Square webhook route", () => {
  it("accepts a verified event once and deduplicates a replay", async () => {
    const body = JSON.stringify({ event_id: "evt_123", type: "subscription.updated", data: { object: { subscription: { id: "sub_123", customer_id: "cus_123", status: "ACTIVE", plan_variation_id: "variation" } } } });
    const notificationUrl = "https://api.example/webhooks/square";
    const header = await sign(body, notificationUrl);
    const env = { DB: fakeDb() as never, ENVIRONMENT: "test", SQUARE_WEBHOOK_SIGNATURE_KEY: "signature-key", SQUARE_WEBHOOK_URL: notificationUrl, SQUARE_PLAN_PERSONAL: "variation" };
    const first = await worker.fetch(new Request(notificationUrl, { method: "POST", body, headers: { "x-square-hmacsha256-signature": header } }), env);
    const second = await worker.fetch(new Request(notificationUrl, { method: "POST", body, headers: { "x-square-hmacsha256-signature": header } }), env);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect((await second.json()).duplicate).toBe(true);
  });
});
