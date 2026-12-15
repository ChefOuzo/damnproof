import { describe, expect, it } from "vitest";
import { enforcePlan, verifyStripeSignature } from "../src/index.js";

describe("billing boundaries", () => {
  it("enforces private repo and evaluation limits server-side", () => {
    expect(enforcePlan("free", { publicRepositories: 0, privateRepositories: 0, evaluationsThisPeriod: 0, filesThisEvaluation: 1, modelCallsThisEvaluation: 0 }, true).allowed).toBe(false);
    expect(enforcePlan("personal", { publicRepositories: 0, privateRepositories: 1, evaluationsThisPeriod: 0, filesThisEvaluation: 1, modelCallsThisEvaluation: 0 }, true).allowed).toBe(false);
    expect(enforcePlan("teams", { publicRepositories: 0, privateRepositories: 1, evaluationsThisPeriod: 1, filesThisEvaluation: 1, modelCallsThisEvaluation: 1 }, false).allowed).toBe(true);
  });

  it("verifies a Stripe webhook signature with timestamp tolerance", async () => {
    const now = 1_700_000_000;
    const body = '{"id":"evt_test"}';
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("whsec_test"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${now}.${body}`));
    const signature = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    expect(await verifyStripeSignature(body, `t=${now},v1=${signature}`, "whsec_test", now)).toBe(true);
    expect(await verifyStripeSignature(body, `t=${now - 1000},v1=${signature}`, "whsec_test", now)).toBe(false);
  });
});
