import { parse } from "yaml";
import { defaultResearchReportPolicy, type Policy } from "./types.js";

export function loadPolicy(text: string): Policy {
  const value = parse(text) as Partial<Policy>;
  return normalizePolicy(value);
}

export function normalizePolicy(value: Partial<Policy>): Policy {
  return {
    ...defaultResearchReportPolicy,
    ...value,
    rules: { ...defaultResearchReportPolicy.rules, ...(value.rules ?? {}) },
    failure_policy: {
      ...defaultResearchReportPolicy.failure_policy,
      ...(value.failure_policy ?? {})
    },
    provider: { ...defaultResearchReportPolicy.provider, ...(value.provider ?? {}) },
    retention: { ...defaultResearchReportPolicy.retention, ...(value.retention ?? {}) }
  };
}
