import { describe, expect, it, vi } from "vitest";
import worker from "../src/index.js";
import { issueSignedState, oauthStateCookieName, stateCookie } from "../src/auth.js";

async function session(tenantId: string, secret: string, expiresAt = Math.floor(Date.now() / 1000) + 300): Promise<string> {
  const encode = (value: string) => btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const payload = encode(JSON.stringify({ tenantId, expiresAt }));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = encode(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)))));
  return `Bearer ${payload}.${signature}`;
}

function db() {
  return { prepare(sql: string) { return { bind() { return this; }, async first() { return { ok: 1 }; }, async all() { return { results: sql.includes("evaluations") ? [{ id: "eval_one", status: "fail" }] : [] }; }, async run() { return { success: true, meta: { changes: 1 } }; } }; } };
}

describe("tenant result routes", () => {
  it("fails closed without a valid signed session and scopes valid reads", async () => {
    const env = { DB: db() as never, ENVIRONMENT: "test", AUTH_SESSION_SECRET: "session-secret" };
    const missing = await worker.fetch(new Request("https://api.example/v1/evaluations"), env);
    expect(missing.status).toBe(401);
    const valid = await worker.fetch(new Request("https://api.example/v1/evaluations", { headers: { authorization: await session("tenant-a", "session-secret") } }), env);
    expect(valid.status).toBe(200);
    expect((await valid.json()).evaluations).toHaveLength(1);
  });

  it("requires configuration instead of accepting an unsigned delete", async () => {
    const env = { DB: db() as never, ENVIRONMENT: "test" };
    const response = await worker.fetch(new Request("https://api.example/v1/evaluations/eval_one", { method: "DELETE" }), env);
    expect(response.status).toBe(503);
  });

  it("accepts a valid OAuth callback when the signed state cookie binds to the signed state", async () => {
    const secret = "oauth-secret";
    const state = await issueSignedState("oauth-nonce", secret);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("login/oauth/access_token")) return Response.json({ access_token: "github-access-token" });
      return Response.json({ id: 12345 });
    });
    const response = await worker.fetch(new Request(`https://api.example/auth/github/callback?code=oauth-code&state=${state}`, { headers: { cookie: stateCookie(oauthStateCookieName(), state) } }), {
      DB: db() as never,
      ENVIRONMENT: "test",
      AUTH_SESSION_SECRET: secret,
      GITHUB_OAUTH_CLIENT_ID: "client-id",
      GITHUB_OAUTH_CLIENT_SECRET: "client-secret",
      GITHUB_OAUTH_REDIRECT_URI: "https://api.example/auth/github/callback"
    });
    fetchMock.mockRestore();
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toContain("/app/index.html");
    expect(response.headers.get("set-cookie")).toContain("damnproof_session=");
  });
});
