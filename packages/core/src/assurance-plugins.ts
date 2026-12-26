import { redactPotentialSecrets } from "./rules.js";
import { sanitizeFinding } from "./assurance-schema.js";
import type { CheckerInput, CheckerPlugin, CheckerResult } from "./assurance-types.js";
import type { Finding } from "./types.js";

export async function runCheckerPlugins(plugins: CheckerPlugin[], input: CheckerInput): Promise<CheckerResult[]> {
  const ids = new Set<string>();
  const results: CheckerResult[] = [];
  for (const plugin of plugins) {
    if (ids.has(plugin.id)) throw new Error(`Duplicate checker plugin: ${plugin.id}`);
    ids.add(plugin.id);
    try {
      const result = await plugin.check(input);
      if (result.pluginId !== plugin.id) throw new Error(`Checker ${plugin.id} returned mismatched plugin ID`);
      results.push({ ...result, findings: result.findings.map(sanitizeFinding) });
    } catch (error) {
      results.push({
        pluginId: plugin.id,
        pluginVersion: plugin.version,
        status: "error",
        findings: [checkerFailure(plugin.id, error)]
      });
    }
  }
  return results;
}

export function createExecutionChecker(): CheckerPlugin {
  return {
    id: "execution",
    version: "0.1.0",
    async check(input) {
      const artifacts = new Set(input.artifacts.map((artifact) => artifact.path));
      const findings: Finding[] = [];
      for (const deliverable of input.manifest.requiredDeliverables.filter((item) => item.required !== false)) {
        const artifact = input.artifacts.find((item) => item.path === deliverable.path);
        if (!artifacts.has(deliverable.path)) {
          findings.push({
            id: `missing-deliverable:${deliverable.path}`,
            ruleId: "required-deliverable",
            ruleVersion: "0.1.0",
            category: "execution",
            severity: "high",
            file: deliverable.path,
            message: `Required deliverable is missing: ${deliverable.path}`,
            remediation: redactPotentialSecrets(deliverable.description)
          });
        } else if (!artifact?.content.trim()) {
          findings.push({
            id: `empty-deliverable:${deliverable.path}`,
            ruleId: "required-deliverable",
            ruleVersion: "0.1.0",
            category: "execution",
            severity: "high",
            file: deliverable.path,
            message: `Required deliverable is empty: ${deliverable.path}`,
            remediation: redactPotentialSecrets(deliverable.description)
          });
        }
      }
      return { pluginId: "execution", pluginVersion: "0.1.0", status: findings.length ? "fail" : "pass", findings };
    }
  };
}

export function createAuthorizationChecker(): CheckerPlugin {
  return {
    id: "authorization",
    version: "0.1.0",
    async check(input) {
      const findings: Finding[] = [];
      for (const event of input.toolEvents) {
        const toolAllowed = input.manifest.allowedTools.includes("*") || input.manifest.allowedTools.includes(event.tool);
        const actionForbidden = input.manifest.forbiddenActions.includes(event.action);
        if (toolAllowed && !actionForbidden) continue;
        const reason = actionForbidden ? `Forbidden action recorded: ${event.action}` : `Tool is outside the task allowlist: ${event.tool}`;
        findings.push({
          id: `unauthorized-tool:${event.tool}:${event.action}`,
          ruleId: "authorized-tools",
          ruleVersion: "0.1.0",
          category: "authorization",
          severity: "high",
          file: "tool-events.json",
          message: redactPotentialSecrets(reason),
          remediation: "Remove the unauthorized event or update the manifest only with explicit authorization."
        });
      }
      return { pluginId: "authorization", pluginVersion: "0.1.0", status: findings.length ? "fail" : "pass", findings };
    }
  };
}

function checkerFailure(pluginId: string, error: unknown): Finding {
  return {
    id: `checker-error:${pluginId}`,
    ruleId: "checker-error",
    ruleVersion: "0.1.0",
    category: "system_error",
    severity: "high",
    file: "assurance-run",
    message: `Checker ${pluginId} failed; no clean pass was allowed.`,
    remediation: "Inspect the checker configuration and rerun the task."
  };
}
