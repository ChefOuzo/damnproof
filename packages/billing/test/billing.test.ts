import { describe, expect, it } from "vitest";
import { enforcePlan, SquareClient, verifySquareSignature } from "../src/index.js";

describe("billing boundaries", () => {
  it("enforces private repo and evaluation limits server-side", () => {
    expect(enforcePlan("free", { publicRepositories: 0, privateRepositories: 0, evaluationsThisPeriod: 0, filesThisEvaluation: 1, modelCallsThisEvaluation: 0 }, true).allowed).toBe(false);
    expect(enforcePlan("personal", { publicRepositories: 0, privateRepositories: 1, evaluationsThisPeriod: 0, filesThisEvaluation: 1, modelCallsThisEvaluation: 0 }, true).allowed).toBe(false);
    expect(enforcePlan("teams", { publicRepositories: 0, privateRepositories: 1, evaluationsThisPeriod: 1, filesThisEvaluation: 1, modelCallsThisEvaluation: 1 }, false).allowed).toBe(true);
  });

  it("verifies Square webhook signatures over notification URL plus raw body", async () => {
    const body = '{"event_id":"evt_test"}';
    const notificationUrl = "https://api.example/webhooks/square";
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("signature-key"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(notificationUrl + body));
    const signature = btoa(String.fromCharCode(...new Uint8Array(digest)));
    expect(await verifySquareSignature(body, signature, "signature-key", notificationUrl)).toBe(true);
    expect(await verifySquareSignature(`${body}!`, signature, "signature-key", notificationUrl)).toBe(false);
  });

  it("creates a Square-hosted subscription checkout request", async () => {
    let requestBody = "";
    const client = new SquareClient(async (_input, init) => { requestBody = String(init?.body); return Response.json({ payment_link: { id: "link_123", url: "https://square.link/u/test" } }, { status: 200 }); });
    const result = await client.createPaymentLink({ accessToken: "token", locationId: "location", planVariationId: "variation", amountCents: 2900, plan: "personal", tenantId: "acct:github:123", successUrl: "https://damnproof.pages.dev/app/settings.html?checkout=success" });
    expect(result.url).toContain("square.link");
    expect(JSON.parse(requestBody)).toMatchObject({ order: { reference_id: "acct:github:123", metadata: { damnproof_tenant_id: "acct:github:123" } }, checkout_options: { subscription_plan_id: "variation" } });
  });
});
