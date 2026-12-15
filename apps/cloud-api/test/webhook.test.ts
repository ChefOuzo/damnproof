import { describe, expect, it } from "vitest";
import worker from "../src/index.js";

const payload = { action: "opened", installation: { id: 123 }, repository: { id: 456, full_name: "ChefOuzo/damnproof" }, pull_request: { number: 7, head: { sha: "abcdef1234567" } } };

function fakeDb() {
  const keys = new Set<string>();
  return {
    prepare(sql: string) {
      let values: unknown[] = [];
      return {
        bind(...args: unknown[]) { values = args; return this; },
        async first<T>() { return { ok: 1 } as T; },
        async all<T>() { return { results: [] as T[] }; },
        async run() {
          if (sql.includes("idempotency_keys")) {
            const key = `${String(values[0])}:${String(values[1])}`;
            if (keys.has(key)) return { success: false };
            keys.add(key);
          }
          return { success: true };
        }
      };
    }
  };
}

async function signature(raw: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("secret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const value = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw));
  return `sha256=${Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

describe("GitHub webhook route", () => {
  it("accepts one signed delivery and deduplicates its replay", async () => {
    const raw = JSON.stringify(payload);
    const sent: unknown[] = [];
    const env = { DB: fakeDb() as never, EVALUATIONS: { async send(message: unknown) { sent.push(message); } } as never, ENVIRONMENT: "test", GITHUB_WEBHOOK_SECRET: "secret" };
    const makeRequest = () => new Request("https://api.example/webhooks/github", { method: "POST", body: raw, headers: { "x-github-event": "pull_request", "x-github-delivery": "delivery-1", "x-hub-signature-256": "" } });
    const firstRequest = makeRequest();
    firstRequest.headers.set("x-hub-signature-256", await signature(raw));
    const first = await worker.fetch(firstRequest, env);
    const secondRequest = makeRequest();
    secondRequest.headers.set("x-hub-signature-256", await signature(raw));
    const second = await worker.fetch(secondRequest, env);
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect((await second.json()).duplicate).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it("rejects an unsigned delivery before parsing it", async () => {
    const env = { DB: fakeDb() as never, EVALUATIONS: { async send() {} } as never, ENVIRONMENT: "test", GITHUB_WEBHOOK_SECRET: "secret" };
    const response = await worker.fetch(new Request("https://api.example/webhooks/github", { method: "POST", body: JSON.stringify(payload), headers: { "x-github-event": "pull_request", "x-github-delivery": "delivery-2", "x-hub-signature-256": "sha256=bad" } }), env);
    expect(response.status).toBe(401);
  });
});
