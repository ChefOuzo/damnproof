import type { ClaimEvaluation, ClaimEvaluationInput, ModelProvider } from "@damnproof/core";

export type MockProviderHandler = (input: ClaimEvaluationInput) => ClaimEvaluation | Error;

export class MockProvider implements ModelProvider {
  readonly name = "mock";
  calls: ClaimEvaluationInput[] = [];

  constructor(private readonly handler: MockProviderHandler = () => ({
    verdict: "uncertain",
    confidence: 0.25,
    reason: "MockProvider has no configured evidence judgment.",
    evidenceExcerpt: ""
  })) {}

  async evaluateClaim(input: ClaimEvaluationInput): Promise<ClaimEvaluation> {
    this.calls.push({ ...input, claimText: input.claimText.slice(0, 4000), evidenceExcerpt: input.evidenceExcerpt.slice(0, 4000) });
    const result = this.handler(input);
    if (result instanceof Error) throw result;
    return result;
  }
}
