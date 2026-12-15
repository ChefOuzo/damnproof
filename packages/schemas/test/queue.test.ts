import { describe, expect, it } from "vitest";
import { parseEvaluationJobMessage } from "../src/index.js";

const valid = { schemaVersion: 1, tenantId: "tenant", installationId: "install", repositoryId: "repo", githubRepository: "ChefOuzo/damnproof", pullRequestNumber: 1, commitSha: "sha", deliveryId: "delivery", changedFiles: ["reports/example.md"], policyId: "research-report", attempt: 0, limits: { maxFiles: 10, maxUrls: 20, maxDurationMs: 30_000, maxModelCalls: 5 } };

describe("queue message schema", () => {
  it("accepts the versioned message", () => expect(parseEvaluationJobMessage(valid)?.policyId).toBe("research-report"));
  it("accepts the free-plan zero-model budget", () => expect(parseEvaluationJobMessage({ ...valid, limits: { ...valid.limits, maxModelCalls: 0 } })?.limits.maxModelCalls).toBe(0));
  it("rejects an invalid message", () => expect(parseEvaluationJobMessage({ ...valid, limits: { ...valid.limits, maxUrls: 0 } })).toBeUndefined());
});
