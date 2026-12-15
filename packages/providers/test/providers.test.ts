import { describe, expect, it } from "vitest";
import { MockProvider, OpenAIProvider } from "../src/index.js";

describe("providers", () => {
  it("records mock calls without a network request", async () => {
    const provider = new MockProvider(() => ({ verdict: "supported", confidence: 0.95, reason: "The source supports the claim.", evidenceExcerpt: "Revenue increased." }));
    const result = await provider.evaluateClaim({ claimText: "Revenue increased.", sourceUrl: "http://local.test", evidenceExcerpt: "Revenue increased." });
    expect(result.verdict).toBe("supported");
    expect(provider.calls).toHaveLength(1);
  });

  it("rejects malformed hosted-provider output", async () => {
    const provider = new OpenAIProvider({
      apiKey: "test-key",
      model: "test-model",
      fetchImpl: async () => new Response(JSON.stringify({ output_text: JSON.stringify({ verdict: "maybe" }) }), { status: 200, headers: { "content-type": "application/json" } })
    });
    await expect(provider.evaluateClaim({ claimText: "Claim", evidenceExcerpt: "Evidence" })).rejects.toThrow("provider verdict is invalid");
  });
});
