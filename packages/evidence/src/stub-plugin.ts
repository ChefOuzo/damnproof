import type { CheckerInput, CheckerPlugin, CheckerResult } from "@damnproof/core";

export function createStubChecker(id = "stub"): CheckerPlugin {
  return {
    id,
    version: "0.1.0",
    async check(_input: CheckerInput): Promise<CheckerResult> {
      return { pluginId: id, pluginVersion: "0.1.0", status: "pass", findings: [], metadata: { stub: true } };
    }
  };
}
