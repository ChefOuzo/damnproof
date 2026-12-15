#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { evaluate, NativeCitationFetcher, type CitationFetcher, type EvaluationResult, defaultResearchReportPolicy } from "@damnproof/core";

type Format = "terminal" | "json" | "sarif";

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args[0] !== "check" || !args[1]) {
    console.error("Usage: damnproof check <markdown-file> [--format terminal|json|sarif] [--offline]");
    return 2;
  }

  const path = resolve(args[1]);
  const format = (args.includes("--format") ? args[args.indexOf("--format") + 1] : "terminal") as Format;
  const offline = args.includes("--offline");
  const content = await readFile(path, "utf8");
  const fetcher: CitationFetcher = offline ? { async fetch() { return { ok: true, status: 200 }; } } : new NativeCitationFetcher();
  const result = await evaluate({ path: args[1], content }, defaultResearchReportPolicy, { fetcher });

  if (format === "json") console.log(JSON.stringify(result, null, 2));
  else if (format === "sarif") console.log(JSON.stringify(toSarif(result), null, 2));
  else printTerminal(result);
  return result.status === "error" ? 2 : result.status === "fail" ? 1 : 0;
}

function printTerminal(result: EvaluationResult): void {
  const icon = result.status === "pass" ? "✓" : result.status === "warn" ? "!" : "×";
  console.log(`${icon} DamnProof ${result.status.toUpperCase()} · score ${result.score ?? "n/a"}`);
  console.log(`${result.statistics.citationsChecked} citations · ${result.statistics.secretsFound} secrets · ${result.findings.length} findings`);
  for (const finding of result.findings) {
    console.log(`  ${finding.severity.toUpperCase()} ${finding.file}:${finding.lineStart ?? "?"} ${finding.message}`);
    if (finding.remediation) console.log(`    fix: ${finding.remediation}`);
  }
}

function toSarif(result: EvaluationResult) {
  return {
    version: "2.1.0",
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    runs: [{
      tool: { driver: { name: "DamnProof", version: "0.1.0", informationUri: "https://damnproof.pages.dev" } },
      results: result.findings.map((finding) => ({
        ruleId: finding.ruleId,
        level: finding.severity === "critical" || finding.severity === "high" ? "error" : finding.severity === "medium" ? "warning" : "note",
        message: { text: finding.message },
        locations: [{ physicalLocation: { artifactLocation: { uri: finding.file }, region: { startLine: finding.lineStart ?? 1, endLine: finding.lineEnd ?? finding.lineStart ?? 1 } } }]
      }))
    }]
  };
}

main().then((code) => { process.exitCode = code; }).catch((error) => {
  console.error(`DamnProof error: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 2;
});
