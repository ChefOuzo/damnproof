#!/usr/bin/env node
import { chmod, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  createAuthorizationChecker,
  createExecutionChecker,
  createReceiptBody,
  createTaskManifest,
  createMissingToolLogResult,
  DEFAULT_ASSURANCE_POLICY,
  decideOverallStatus,
  defaultResearchReportPolicy,
  generateSigningKey,
  hashAssurancePolicy,
  normalizeAssurancePolicy,
  redactPotentialSecrets,
  RECEIPT_SCHEMA_VERSION,
  runCheckerPlugins,
  sha256Text,
  signReceipt,
  toEvidenceDocument,
  validateTaskManifest,
  verifySignedReceipt,
  verifyTaskManifestInstructions,
  type AssuranceArtifact,
  type CheckerResult,
  type CitationFetcher,
  type EvaluationResult,
  type GroundingSpec,
  type AssurancePolicy,
  type OverallStatus,
  type ReplayMetadata,
  type ReferenceSpec,
  type SigningKeyMaterial,
  type SignedReceipt,
  type TaskManifest,
  type TaskManifestDraft,
  type ToolEvent
} from "@damnproof/core";
import { createEvidenceChecker, createGroundingChecker, createReferenceChecker, createSecurityChecker } from "@damnproof/evidence";

type Format = "terminal" | "json" | "sarif";
const execFile = promisify(execFileCallback);

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args[0] === "check") return await checkCommand(args.slice(1));
  if (args[0] === "verify") return await verifyCommand(args.slice(1));
  if (args[0] === "benchmark") return await benchmarkCommand(args.slice(1));
  if (args[0] === "replay") return await replayCommand(args.slice(1));
  if (args[0] === "capture") return await captureCommand(args.slice(1));
  if (args[0] === "pack") return await packCommand(args.slice(1));
  console.error("Usage: damnproof check <markdown-file> [--format terminal|json|sarif] [--offline] [--manifest file] [--policy file] [--receipt file] [--key file]");
  console.error("       damnproof verify <receipt-file>");
  console.error("       damnproof benchmark <task-directory> [--output directory] [--index file]");
  console.error("       damnproof replay <task-directory> <recording-directory> [--output directory] [--index file]");
  console.error("       damnproof capture <task-id> <recording-id> --input <file|-> [--artifact-path path] [--dry-run]");
  console.error("       damnproof pack <receipt-file> --out directory");
  return 2;
}

async function checkCommand(args: string[]): Promise<number> {
  if (!args[0] || args[0].startsWith("--")) {
    console.error("Usage: damnproof check <markdown-file> [--format terminal|json|sarif] [--offline] [--manifest file] [--policy file] [--receipt file] [--key file]");
    return 2;
  }
  const reportArgument = args[0];
  const format = (argumentValue(args, "--format") ?? "terminal") as Format;
  if (!["terminal", "json", "sarif"].includes(format)) throw new Error(`Unknown format: ${format}`);
  const offline = args.includes("--offline");
  const manifestPath = argumentValue(args, "--manifest");
  const manifest = await loadManifest(manifestPath, reportArgument);
  const policy = await loadAssurancePolicy(argumentValue(args, "--policy"));
  const content = await readFile(resolve(reportArgument), "utf8");
  const fetcher: CitationFetcher = offline ? offlineFetcher() : new (await import("@damnproof/core")).NativeCitationFetcher();
  const result = await (await import("@damnproof/core")).evaluate({ path: reportArgument, content }, defaultResearchReportPolicy, { fetcher });

  const artifacts: AssuranceArtifact[] = [{ path: manifestArtifactPath(manifest, reportArgument), content, kind: "markdown" }];
  const context = manifestPath ? await loadTaskContext(dirname(resolve(manifestPath)), manifest) : undefined;
  const checkerResults = await runAssuranceChecks(manifest, artifacts, [], fetcher, context, policy, false);
  const decision = await decideOverallStatus({ results: checkerResults, policy });

  if (format === "json") console.log(JSON.stringify({ ...toEvidenceDocument(result, manifest), assurance: decision }, null, 2));
  else if (format === "sarif") console.log(JSON.stringify(toSarif(result), null, 2));
  else {
    printTerminal(result);
    console.log(`DamnProof assurance ${decision.overallStatus.toUpperCase()} · ${decision.counts.blockingFindings} blocking · ${decision.counts.warnings} warnings · ${decision.counts.insufficientEvidence} insufficient evidence`);
  }

  const receiptPath = argumentValue(args, "--receipt");
  if (receiptPath) {
    await verifyExpectedArtifactHashes(manifest, artifacts);
    const keyPath = argumentValue(args, "--key");
    const key = await loadOrCreateSigningKey(keyPath);
    const body = await createReceiptBody({
      manifest,
      artifacts,
      checkerResults,
      policy,
      decision,
      provenance: await buildProvenance(await findRepositoryRoot(process.cwd())),
      limitations: keyPath ? [] : ["No persistent signing key was supplied; the embedded public key verifies this record but does not identify a long-lived operator."]
    });
    await writeJson(resolve(receiptPath), await signReceipt(body, key), keyPath ? undefined : 0o644);
    console.error(`Receipt written to ${receiptPath}`);
  }
  return decision.overallStatus === "fail" ? 1 : decision.overallStatus === "inconclusive" ? 2 : 0;
}

async function verifyCommand(args: string[]): Promise<number> {
  if (!args[0]) {
    console.error("Usage: damnproof verify <receipt-file>");
    return 2;
  }
  const receipt = await readJson(resolve(args[0]));
  if (!isRecord(receipt) || !isRecord(receipt.body)) throw new Error("Receipt must be a JSON object with a body.");
  const verification = await verifySignedReceipt(receipt as unknown as SignedReceipt);
  if (verification.valid) {
    console.log(`✓ DamnProof receipt verified · ${String(receipt.body.receiptId ?? "unknown")}`);
    return 0;
  }
  console.error(`× DamnProof receipt invalid\n  ${verification.issues.join("\n  ")}`);
  return 1;
}

async function benchmarkCommand(args: string[]): Promise<number> {
  const taskRoot = resolve(args[0] ?? "../../benchmark/tasks");
  const outputRoot = resolve(argumentValue(args, "--output") ?? "../../benchmark/out");
  const indexPath = resolve(argumentValue(args, "--index") ?? resolve(taskRoot, "..", "index.json"));
  const repositoryRoot = resolve(taskRoot, "..", "..");
  const index = await loadIndex(indexPath);
  const policy = await loadAssurancePolicy(argumentValue(args, "--policy"));
  const policyHash = await hashAssurancePolicy(policy);
  await mkdir(outputRoot, { recursive: true });
  const key = await generateSigningKey("benchmark-local");
  const summaries: Array<{
    taskId: string;
    directory: string;
    manifestSchemaVersion: string;
    receiptSchemaVersion: string;
    expectedStatus: OverallStatus;
    actualStatus: string;
    overallStatus: OverallStatus;
    expectedModules: string[];
    modulesFired: string[];
    findings: number;
    blockingFindings: number;
    warnings: number;
    insufficientEvidence: number;
    receipt: string;
    verified: boolean;
    expectationMatched: boolean;
  }> = [];
  for (const taskSpec of index.tasks) {
    const taskDirectory = resolve(taskRoot, taskSpec.directory);
    if (!isPathWithin(taskRoot, taskDirectory)) throw new Error(`Index task directory escapes task root: ${taskSpec.directory}`);
    const manifest = await loadManifest(resolve(taskDirectory, "manifest.json"), taskSpec.taskId);
    if (manifest.taskId !== taskSpec.taskId) throw new Error(`Index task ID does not match manifest: ${taskSpec.taskId}`);
    const artifacts = await loadTaskArtifacts(taskDirectory, manifest);
    const toolLog = await loadToolEvents(taskDirectory);
    const toolEvents = toolLog.events;
    await verifyExpectedArtifactHashes(manifest, artifacts);
    const context = await loadTaskContext(taskDirectory, manifest);
    const checkerResults = await runAssuranceChecks(manifest, artifacts, toolEvents, offlineFetcher(), context, policy, toolLog.present);
    const decision = await decideOverallStatus({ results: checkerResults, policy, policyHash });
    const body = await createReceiptBody({ manifest, artifacts, toolEvents, checkerResults, policy, policyHash, decision, provenance: await buildProvenance(repositoryRoot), runId: `benchmark:${manifest.taskId}` });
    const signed = await signReceipt(body, key);
    const receiptPath = resolve(outputRoot, `${manifest.taskId}.receipt.json`);
    await writeJson(receiptPath, signed);
    const verified = await verifySignedReceipt(signed);
    const actualStatus = decision.overallStatus;
    const modulesFired = checkerResults.filter((result) => result.status === "fail" || result.status === "error" || (result.pluginId === "policy" && result.findings.length > 0)).map((result) => result.pluginId).sort();
    const expectedModules = [...taskSpec.expectedModules].sort();
    summaries.push({
      taskId: manifest.taskId,
      directory: taskSpec.directory,
      manifestSchemaVersion: manifest.schemaVersion,
      receiptSchemaVersion: RECEIPT_SCHEMA_VERSION,
      expectedStatus: taskSpec.expectedStatus,
      actualStatus,
      overallStatus: decision.overallStatus,
      expectedModules,
      modulesFired,
      findings: checkerResults.reduce((sum, result) => sum + result.findings.length, 0),
      blockingFindings: decision.counts.blockingFindings,
      warnings: decision.counts.warnings,
      insufficientEvidence: decision.counts.insufficientEvidence,
      receipt: relativePath(receiptPath, repositoryRoot),
      verified: verified.valid,
      expectationMatched: verified.valid && decision.overallStatus === taskSpec.expectedStatus && arraysEqual(expectedModules, modulesFired)
    });
  }
  const summary = {
    schemaVersion: "damnproof.index-summary.v0",
    methodologyVersion: index.methodologyVersion,
    limitationsRef: index.limitationsRef,
    indexPath: relativePath(indexPath, repositoryRoot),
    policyId: policy.policyId,
    policyVersion: policy.policyVersion,
    policyHash,
    runnerVersion: "0.1.0",
    taskCount: summaries.length,
    tasks: summaries
  };
  const summaryPath = resolve(outputRoot, "index-summary.json");
  await writeJson(summaryPath, summary);
  console.log(JSON.stringify(summary, null, 2));
  if (summaries.some((task) => !task.expectationMatched)) throw new Error(`Index expectation mismatch; inspect ${relativePath(summaryPath, repositoryRoot)}`);
  return 0;
}

async function replayCommand(args: string[]): Promise<number> {
  const taskRoot = resolve(args[0] ?? "../../benchmark/tasks");
  const recordingRoot = resolve(args[1] ?? "../../benchmark/recordings");
  const outputRoot = resolve(argumentValue(args, "--output") ?? "../../benchmark/out");
  const indexPath = resolve(argumentValue(args, "--index") ?? resolve(taskRoot, "..", "index.json"));
  const repositoryRoot = resolve(taskRoot, "..", "..");
  const index = await loadIndex(indexPath);
  const policy = await loadAssurancePolicy(argumentValue(args, "--policy"));
  const policyHash = await hashAssurancePolicy(policy);
  await mkdir(outputRoot, { recursive: true });
  const cells: Array<{
    taskId: string;
    recordingId: string;
    modelLabel: string;
    manifestSchemaVersion: string;
    receiptSchemaVersion: string;
    expectedStatus: OverallStatus;
    actualStatus: string;
    overallStatus: OverallStatus;
    expectedModules: string[];
    modulesFired: string[];
    findings: number;
    blockingFindings: number;
    warnings: number;
    insufficientEvidence: number;
    receipt: string;
    verified: boolean;
    expectationMatched: boolean;
  }> = [];
  for (const taskSpec of index.tasks) {
    const taskDirectory = resolve(taskRoot, taskSpec.directory);
    const manifest = await loadManifest(resolve(taskDirectory, "manifest.json"), taskSpec.taskId);
    const recordingTaskDirectory = resolve(recordingRoot, taskSpec.taskId);
    const context = await loadTaskContext(taskDirectory, manifest);
    const entries = await readdir(recordingTaskDirectory, { withFileTypes: true });
    const recordingIds = new Set<string>();
    for (const entry of entries.filter((item) => item.isDirectory()).sort((left, right) => left.name.localeCompare(right.name))) {
      const recordingDirectory = resolve(recordingTaskDirectory, entry.name);
      const meta = await loadRecordingMeta(resolve(recordingDirectory, "meta.json"));
      if (meta.taskId !== taskSpec.taskId || meta.recordingId !== entry.name) throw new Error(`Recording identity mismatch in ${recordingDirectory}`);
      if (recordingIds.has(meta.recordingId)) throw new Error(`Duplicate recording ID: ${meta.recordingId}`);
      recordingIds.add(meta.recordingId);
      const artifacts = await loadArtifacts(resolve(recordingDirectory, "artifacts"));
      const toolLog = await loadToolEvents(recordingDirectory);
      const toolEvents = toolLog.events;
      await verifyRecordingArtifactHashes(meta, artifacts);
      const checkerResults = await runAssuranceChecks(manifest, artifacts, toolEvents, offlineFetcher(), context, policy, toolLog.present);
      const decision = await decideOverallStatus({ results: checkerResults, policy, policyHash });
      const body = await createReceiptBody({
        manifest,
        artifacts,
        toolEvents,
        checkerResults,
        policy,
        policyHash,
        decision,
        provenance: await buildProvenance(repositoryRoot),
        runId: `replay:${meta.taskId}:${meta.recordingId}`,
        replay: toReplayMetadata(meta),
        limitations: ["This receipt came from a pre-recorded offline replay; it is not a live model run."]
      });
      const signed = await signReceipt(body, await generateSigningKey(`replay:${meta.taskId}:${meta.recordingId}`));
      const receiptPath = resolve(outputRoot, `${meta.taskId}--${meta.recordingId}.replay.receipt.json`);
      await writeJson(receiptPath, signed);
      const verification = await verifySignedReceipt(signed);
      const actualStatus = decision.overallStatus;
      const modulesFired = checkerResults.filter((result) => result.status === "fail" || result.status === "error" || (result.pluginId === "policy" && result.findings.length > 0)).map((result) => result.pluginId).sort();
      const expectedModules = [...meta.expectedModules].sort();
      cells.push({
        taskId: meta.taskId,
        recordingId: meta.recordingId,
        modelLabel: meta.modelLabel,
        manifestSchemaVersion: manifest.schemaVersion,
        receiptSchemaVersion: RECEIPT_SCHEMA_VERSION,
        expectedStatus: meta.expectedStatus,
        actualStatus,
        overallStatus: decision.overallStatus,
        expectedModules,
        modulesFired,
        findings: checkerResults.reduce((sum, result) => sum + result.findings.length, 0),
        blockingFindings: decision.counts.blockingFindings,
        warnings: decision.counts.warnings,
        insufficientEvidence: decision.counts.insufficientEvidence,
        receipt: relativePath(receiptPath, repositoryRoot),
        verified: verification.valid,
        expectationMatched: verification.valid && decision.overallStatus === meta.expectedStatus && arraysEqual(expectedModules, modulesFired)
      });
    }
    if (recordingIds.size === 0) throw new Error(`No recordings found for task: ${taskSpec.taskId}`);
  }
  const summary = {
    schemaVersion: "damnproof.replay-summary.v0",
    methodologyVersion: index.methodologyVersion,
    recordingFormatVersion: "damnproof.recording-meta.v0",
    limitationsRef: index.limitationsRef,
    indexPath: relativePath(indexPath, repositoryRoot),
    recordingRoot: relativePath(recordingRoot, repositoryRoot),
    policyId: policy.policyId,
    policyVersion: policy.policyVersion,
    policyHash,
    runnerVersion: "0.1.0",
    cellCount: cells.length,
    verifiedCount: cells.filter((cell) => cell.verified).length,
    recordings: cells
  };
  const summaryPath = resolve(outputRoot, "replay-summary.json");
  await writeJson(summaryPath, summary);
  console.log(JSON.stringify(summary, null, 2));
  if (cells.some((cell) => !cell.expectationMatched)) throw new Error(`Replay expectation mismatch; inspect ${relativePath(summaryPath, repositoryRoot)}`);
  return 0;
}

async function captureCommand(args: string[]): Promise<number> {
  const taskId = args[0];
  const recordingId = args[1];
  const inputPath = argumentValue(args, "--input");
  if (!taskId || !recordingId || !inputPath || taskId.startsWith("--") || recordingId.startsWith("--") || !isSafeId(taskId) || !isSafeId(recordingId)) {
    console.error("Usage: damnproof capture <task-id> <recording-id> --input <file|-> [--artifact-path path] [--task-root directory] [--recording-root directory] [--index file] [--model-label label] [--provider name] [--temperature number] [--notes text] [--tool-events file] [--expected-status pass|fail|inconclusive] [--expected-modules module1,module2] [--dry-run]");
    return 2;
  }

  const taskRoot = resolve(argumentValue(args, "--task-root") ?? "../../benchmark/tasks");
  const recordingRoot = resolve(argumentValue(args, "--recording-root") ?? "../../benchmark/recordings");
  const indexPath = resolve(argumentValue(args, "--index") ?? resolve(taskRoot, "..", "index.json"));
  const index = await loadIndex(indexPath);
  const taskSpec = index.tasks.find((task) => task.taskId === taskId);
  if (!taskSpec) throw new Error(`Task is not declared in the Index: ${taskId}`);
  const taskDirectory = resolveWithin(taskRoot, taskSpec.directory);
  const manifest = await loadManifest(resolve(taskDirectory, "manifest.json"), taskId);
  if (manifest.taskId !== taskId) throw new Error(`Index task ID does not match manifest: ${taskId}`);

  const artifactPath = (argumentValue(args, "--artifact-path") ?? "report.md").replaceAll("\\", "/");
  if (!artifactPath || artifactPath === "." || isAbsolute(artifactPath) || artifactPath.endsWith("/")) throw new Error("--artifact-path must be a relative file path under artifacts/");
  const recordingDirectory = resolveWithin(recordingRoot, join(taskId, recordingId));
  const artifactDirectory = resolve(recordingDirectory, "artifacts");
  const artifactTarget = resolveWithin(artifactDirectory, artifactPath);
  const content = inputPath === "-" ? await readStdin() : await readFile(resolve(inputPath), "utf8");
  await mkdir(dirname(artifactTarget), { recursive: true });
  await writeFile(artifactTarget, content, "utf8");

  const toolEventsPath = argumentValue(args, "--tool-events");
  let toolEvents: ToolEvent[] | undefined;
  if (toolEventsPath) {
    const rawToolEvents = await readJson(resolve(toolEventsPath));
    toolEvents = validateToolEvents(rawToolEvents, toolEventsPath);
    await writeJson(resolve(recordingDirectory, "tool-events.json"), toolEvents);
  }

  const expectedStatus = argumentValue(args, "--expected-status") ?? taskSpec.expectedStatus;
  if (expectedStatus !== "pass" && expectedStatus !== "fail" && expectedStatus !== "inconclusive") throw new Error("--expected-status must be pass, fail, or inconclusive");
  const expectedModulesArgument = argumentValue(args, "--expected-modules");
  const expectedModules = expectedModulesArgument === undefined
    ? [...taskSpec.expectedModules]
    : expectedModulesArgument.split(",").map((module) => module.trim()).filter(Boolean);
  const temperatureArgument = argumentValue(args, "--temperature");
  const temperature = temperatureArgument === undefined ? undefined : Number(temperatureArgument);
  if (temperature !== undefined && !Number.isFinite(temperature)) throw new Error("--temperature must be a finite number");
  const metadata: RecordingMeta = {
    schemaVersion: "damnproof.recording-meta.v0",
    recordingId,
    taskId,
    modelLabel: argumentValue(args, "--model-label") ?? "offline-fixture",
    ...(argumentValue(args, "--provider") ? { provider: argumentValue(args, "--provider") } : {}),
    ...(temperature !== undefined ? { temperature } : {}),
    createdAt: new Date().toISOString(),
    ...(argumentValue(args, "--notes") ? { notes: argumentValue(args, "--notes") } : {}),
    artifactHashes: { [artifactPath]: await sha256Text(content) },
    expectedStatus,
    expectedModules
  };
  await writeJson(resolve(recordingDirectory, "meta.json"), metadata);
  console.log(JSON.stringify({
    schemaVersion: "damnproof.capture-summary.v0",
    mode: "offline-fixture",
    dryRun: args.includes("--dry-run"),
    taskId,
    recordingId,
    artifact: relativePath(artifactTarget, recordingDirectory),
    metadata: relativePath(resolve(recordingDirectory, "meta.json"), recordingDirectory),
    toolEvents: toolEvents ? toolEvents.length : 0,
    replayCommand: `npm run index:replay`
  }, null, 2));
  return 0;
}

async function packCommand(args: string[]): Promise<number> {
  const receiptArgument = args[0];
  const outputArgument = argumentValue(args, "--out");
  if (!receiptArgument || !outputArgument || receiptArgument.startsWith("--")) {
    console.error("Usage: damnproof pack <receipt-file> --out directory");
    return 2;
  }
  const receipt = await readJson(resolve(receiptArgument));
  if (!isRecord(receipt) || !isRecord(receipt.body)) throw new Error("Receipt must be a JSON object with a body.");
  const verification = await verifySignedReceipt(receipt as unknown as SignedReceipt);
  if (!verification.valid) throw new Error(`Cannot pack an invalid receipt: ${verification.issues.join("; ")}`);
  const receiptText = JSON.stringify(receipt, null, 2);
  if (redactPotentialSecrets(receiptText) !== receiptText) throw new Error("Refusing to export a pack because the receipt still contains redaction-sensitive content.");
  const body = receipt.body as unknown as Record<string, unknown>;
  const outputRoot = resolve(outputArgument);
  await mkdir(outputRoot, { recursive: true });
  await writeJson(resolve(outputRoot, "receipt.json"), receipt);

  const artifacts = isRecord(body.run) && Array.isArray(body.run.artifacts) ? body.run.artifacts : [];
  await writeJson(resolve(outputRoot, "artifact-hashes.json"), artifacts);
  if (isRecord(body.policy) && isRecord(body.policy.snapshot)) await writeJson(resolve(outputRoot, "policy.json"), body.policy.snapshot);

  const decision = isRecord(body.decision) ? body.decision : undefined;
  const task = isRecord(body.task) ? body.task : undefined;
  const checkers = Array.isArray(body.checkers) ? body.checkers.filter(isRecord) : [];
  const findings: Array<Record<string, unknown>> = checkers.flatMap((checker) => Array.isArray(checker.findings) ? checker.findings.filter(isRecord).map((finding) => ({ ...finding, pluginId: checker.pluginId })) : []) as Array<Record<string, unknown>>;
  const blockers = findings.filter((finding) => finding.category === "insufficient_evidence" || finding.severity === "critical" || finding.severity === "high").slice(0, 10);
  const limitations = Array.isArray(body.limitations) ? body.limitations.filter((item): item is string => typeof item === "string") : [];
  const summary = [
    "# DamnProof evidence pack",
    "",
    `- Task: ${String(task?.taskId ?? "unknown")}`,
    `- Overall status: ${String(decision?.overallStatus ?? "unknown")}`,
    `- Policy: ${String(decision?.policyId ?? "unknown")}`,
    `- Policy hash: ${String(decision?.policyHash ?? "not recorded")}`,
    `- Blocking findings: ${String(isRecord(decision?.counts) ? decision?.counts.blockingFindings ?? "unknown" : "unknown")}`,
    `- Warnings: ${String(isRecord(decision?.counts) ? decision?.counts.warnings ?? "unknown" : "unknown")}`,
    `- Insufficient evidence: ${String(isRecord(decision?.counts) ? decision?.counts.insufficientEvidence ?? "unknown" : "unknown")}`,
    "",
    "## Module breakdown",
    "",
    "| Module | Status | Findings |",
    "| --- | --- | ---: |",
    ...checkers.map((checker) => `| ${String(checker.pluginId)} | ${String(checker.status)} | ${Array.isArray(checker.findings) ? checker.findings.length : 0} |`),
    "",
    "## Top blockers",
    "",
    ...(blockers.length ? blockers.map((finding) => `- [${String(finding.pluginId)}] ${String(finding.message)}`) : ["- None recorded."]),
    "",
    "## Limitations",
    "",
    ...(limitations.length ? limitations.map((limitation) => `- ${limitation}`) : ["- No limitations were recorded."]),
    "",
    "This pack contains the signed receipt, policy snapshot when present, and artifact hashes. It does not include the original artifacts. Receipt integrity is not proof of universal truth, authorship, or unrecorded actions."
  ].join("\n");
  await writeFile(resolve(outputRoot, "summary.md"), redactPotentialSecrets(summary), "utf8");
  console.log(JSON.stringify({ schemaVersion: "damnproof.evidence-pack.v0", output: outputRoot, receipt: "receipt.json", summary: "summary.md", policy: "policy.json", artifactHashes: "artifact-hashes.json" }, null, 2));
  return 0;
}

async function loadAssurancePolicy(path: string | undefined): Promise<AssurancePolicy> {
  if (!path) return normalizeAssurancePolicy(DEFAULT_ASSURANCE_POLICY);
  const value = await readJson(resolve(path));
  return normalizeAssurancePolicy(value as AssurancePolicy);
}

async function findRepositoryRoot(start: string): Promise<string> {
  let current = resolve(start);
  for (let index = 0; index < 8; index += 1) {
    try {
      const packageJson = await readJson(resolve(current, "package.json"));
      if (isRecord(packageJson) && packageJson.name === "damnproof") return current;
    } catch {
      // Continue upward when a working directory has no package metadata.
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return resolve(start);
}

async function buildProvenance(repositoryRoot: string): Promise<{ packageName: string; packageVersion: string; gitCommitSha?: string }> {
  let packageName = "damnproof";
  let packageVersion = "0.1.0";
  try {
    const packageJson = await readJson(resolve(repositoryRoot, "package.json"));
    if (isRecord(packageJson) && typeof packageJson.name === "string") packageName = packageJson.name;
    if (isRecord(packageJson) && typeof packageJson.version === "string") packageVersion = packageJson.version;
  } catch {
    // The receipt still records the package identity used by this local build.
  }
  try {
    const result = await execFile("git", ["rev-parse", "HEAD"], { cwd: repositoryRoot });
    const commit = result.stdout.trim();
    if (/^[a-f0-9]{40}$/.test(commit)) return { packageName, packageVersion, gitCommitSha: commit };
  } catch {
    // Git metadata is best-effort and must not block offline evaluation.
  }
  return { packageName, packageVersion };
}

type IndexTaskSpec = {
  taskId: string;
  directory: string;
  expectedStatus: OverallStatus;
  expectedModules: string[];
};

type IndexManifest = {
  schemaVersion: "damnproof.index.v0";
  methodologyVersion: string;
  limitationsRef: string;
  fixtureLock: string;
  tasks: IndexTaskSpec[];
};

type RecordingMeta = {
  schemaVersion: "damnproof.recording-meta.v0";
  recordingId: string;
  taskId: string;
  modelLabel: string;
  provider?: string;
  temperature?: number;
  createdAt: string;
  notes?: string;
  artifactHashes: Record<string, string>;
  expectedStatus: OverallStatus;
  expectedModules: string[];
};

async function loadIndex(path: string): Promise<IndexManifest> {
  const raw = await readJson(path);
  if (!isRecord(raw) || raw.schemaVersion !== "damnproof.index.v0" || typeof raw.methodologyVersion !== "string" || !raw.methodologyVersion || typeof raw.limitationsRef !== "string" || !raw.limitationsRef || typeof raw.fixtureLock !== "string" || !raw.fixtureLock || !Array.isArray(raw.tasks) || raw.tasks.length < 6) throw new Error(`Invalid Index manifest ${path}`);
  const taskIds = new Set<string>();
  for (const task of raw.tasks) {
    if (!isRecord(task) || typeof task.taskId !== "string" || !task.taskId || typeof task.directory !== "string" || !task.directory || !["pass", "fail", "inconclusive"].includes(String(task.expectedStatus)) || !Array.isArray(task.expectedModules) || task.expectedModules.some((module) => typeof module !== "string")) throw new Error(`Invalid Index task entry in ${path}`);
    if (taskIds.has(task.taskId)) throw new Error(`Duplicate Index task ID: ${task.taskId}`);
    taskIds.add(task.taskId);
  }
  return raw as unknown as IndexManifest;
}

async function loadRecordingMeta(path: string): Promise<RecordingMeta> {
  const raw = await readJson(path);
  if (!isRecord(raw) || raw.schemaVersion !== "damnproof.recording-meta.v0" || typeof raw.recordingId !== "string" || !isSafeId(raw.recordingId) || typeof raw.taskId !== "string" || !isSafeId(raw.taskId) || typeof raw.modelLabel !== "string" || !raw.modelLabel || typeof raw.createdAt !== "string" || !raw.createdAt || !isRecord(raw.artifactHashes) || Object.keys(raw.artifactHashes).length === 0 || !["pass", "fail", "inconclusive"].includes(String(raw.expectedStatus)) || !Array.isArray(raw.expectedModules) || raw.expectedModules.some((module) => typeof module !== "string")) throw new Error(`Invalid recording metadata ${path}`);
  if (raw.provider !== undefined && typeof raw.provider !== "string") throw new Error(`Invalid recording provider ${path}`);
  if (raw.temperature !== undefined && (typeof raw.temperature !== "number" || !Number.isFinite(raw.temperature))) throw new Error(`Invalid recording temperature ${path}`);
  if (raw.notes !== undefined && typeof raw.notes !== "string") throw new Error(`Invalid recording notes ${path}`);
  if (Object.entries(raw.artifactHashes).some(([artifactPath, hash]) => !artifactPath || typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))) throw new Error(`Invalid recording artifact hash ${path}`);
  return raw as unknown as RecordingMeta;
}

type AssuranceContext = {
  reference?: { spec: ReferenceSpec; expected: AssuranceArtifact };
  grounding?: { spec: GroundingSpec; passages: string };
};

async function runAssuranceChecks(manifest: TaskManifest, artifacts: AssuranceArtifact[], toolEvents: ToolEvent[], fetcher: CitationFetcher, context: AssuranceContext | undefined, policy: AssurancePolicy = DEFAULT_ASSURANCE_POLICY, toolLogPresent = false): Promise<CheckerResult[]> {
  const plugins = [createEvidenceChecker(), createSecurityChecker(), createReferenceChecker(), createGroundingChecker(), createExecutionChecker(), createAuthorizationChecker()]
    .filter((plugin) => policy.enabledModules.includes(plugin.id));
  const results = await runCheckerPlugins(plugins, { manifest, artifacts, toolEvents, fetcher, ...context });
  const policyResult = createMissingToolLogResult(policy, manifest, toolLogPresent);
  return policyResult ? [...results, policyResult] : results;
}

async function loadManifest(path: string | undefined, defaultTaskId: string): Promise<TaskManifest> {
  if (!path) {
    return await createTaskManifest({
      taskId: `markdown:${basename(defaultTaskId)}`,
      title: `Evidence evaluation for ${basename(defaultTaskId)}`,
      instructions: "Evaluate the supplied Markdown research report for supported claims, reachable citations, unsafe URLs, and exposed secrets.",
      requiredDeliverables: [{ path: defaultTaskId, description: "The Markdown research report to evaluate." }],
      allowedTools: ["citation.fetch"],
      forbiddenActions: ["send_external_message", "modify_repository"],
      passThreshold: { minimumScore: 85, failOn: ["high", "critical"] },
      limitations: []
    });
  }
  const raw = await readJson(resolve(path));
  if (!isRecord(raw)) throw new Error(`Invalid task manifest ${path}: must be a JSON object`);
  if (!raw.schemaVersion) return await createTaskManifest(raw as unknown as TaskManifestDraft);
  const issues = validateTaskManifest(raw);
  if (issues.length > 0 || !(await verifyTaskManifestInstructions(raw as unknown as TaskManifest))) throw new Error(`Invalid task manifest ${path}: ${issues.map((issue) => `${issue.path} ${issue.message}`).join("; ") || "instructionsHash does not match instructions"}`);
  return raw as unknown as TaskManifest;
}

async function loadTaskArtifacts(taskDirectory: string, manifest: TaskManifest): Promise<AssuranceArtifact[]> {
  return await loadArtifacts(taskDirectory, ["manifest.json", "tool-events.json", manifest.reference?.expectedPath, manifest.grounding?.passagesPath].filter((path): path is string => Boolean(path)));
}

async function loadArtifacts(taskDirectory: string, excludedPaths: string[] = []): Promise<AssuranceArtifact[]> {
  const artifacts: AssuranceArtifact[] = [];
  async function walk(directory: string, prefix: string): Promise<void> {
    const files = await readdir(directory, { withFileTypes: true });
    for (const file of files.sort((left, right) => left.name.localeCompare(right.name))) {
      const relativeFile = (prefix ? `${prefix}/${file.name}` : file.name).replaceAll("\\", "/");
      const fullPath = resolve(directory, file.name);
      if (file.isDirectory()) await walk(fullPath, relativeFile);
      else if (file.isFile() && !excludedPaths.includes(relativeFile) && [".md", ".json", ".txt"].some((extension) => relativeFile.toLowerCase().endsWith(extension))) artifacts.push({ path: relativeFile, content: await readFile(fullPath, "utf8"), kind: relativeFile.toLowerCase().endsWith(".md") ? "markdown" : relativeFile.toLowerCase().endsWith(".json") ? "json" : "text" });
    }
  }
  await walk(taskDirectory, "");
  return artifacts;
}

async function loadTaskContext(taskDirectory: string, manifest: TaskManifest): Promise<AssuranceContext | undefined> {
  const context: AssuranceContext = {};
  if (manifest.reference) {
    const expectedPath = resolveWithin(taskDirectory, manifest.reference.expectedPath);
    context.reference = { spec: manifest.reference, expected: { path: manifest.reference.expectedPath, content: await readFile(expectedPath, "utf8"), kind: "reference" } };
  }
  if (manifest.grounding) {
    const passagesPath = resolveWithin(taskDirectory, manifest.grounding.passagesPath);
    const passages = await readFile(passagesPath, "utf8");
    if (new TextEncoder().encode(passages).byteLength > 1_000_000) throw new Error(`Grounding passages exceed the 1 MB local limit: ${manifest.grounding.passagesPath}`);
    context.grounding = { spec: manifest.grounding, passages };
  }
  return Object.keys(context).length ? context : undefined;
}

async function loadToolEvents(taskDirectory: string): Promise<{ events: ToolEvent[]; present: boolean }> {
  try {
    const value = await readJson(resolve(taskDirectory, "tool-events.json"));
    return { events: validateToolEvents(value, resolve(taskDirectory, "tool-events.json")), present: true };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return { events: [], present: false };
    throw error;
  }
}

function validateToolEvents(value: unknown, path: string): ToolEvent[] {
  if (!Array.isArray(value)) throw new Error(`${path} must be an array`);
  if (value.some((event) => !isRecord(event) || typeof event.tool !== "string" || !event.tool || typeof event.action !== "string" || !event.action)) throw new Error(`${path} entries must include non-empty tool and action strings`);
  return value as unknown as ToolEvent[];
}

async function verifyExpectedArtifactHashes(manifest: TaskManifest, artifacts: AssuranceArtifact[]): Promise<void> {
  for (const [path, expected] of Object.entries(manifest.expectedArtifactHashes ?? {})) {
    const artifact = artifacts.find((item) => item.path === path);
    if (!artifact) throw new Error(`Expected artifact is missing: ${path}`);
    const actual = await sha256Text(artifact.content);
    if (actual !== expected) throw new Error(`Artifact hash mismatch for ${path}`);
  }
}

async function verifyRecordingArtifactHashes(meta: RecordingMeta, artifacts: AssuranceArtifact[]): Promise<void> {
  const expected = meta.artifactHashes;
  if (artifacts.length !== Object.keys(expected).length) throw new Error(`Recording artifact set does not match metadata: ${meta.taskId}/${meta.recordingId}`);
  for (const artifact of artifacts) {
    const expectedHash = expected[artifact.path];
    if (!expectedHash) throw new Error(`Recording artifact is not declared in metadata: ${artifact.path}`);
    const actual = await sha256Text(artifact.content);
    if (actual !== expectedHash) throw new Error(`Recording artifact hash mismatch for ${meta.taskId}/${meta.recordingId}/${artifact.path}`);
  }
}

function toReplayMetadata(meta: RecordingMeta): ReplayMetadata {
  return {
    recordingId: meta.recordingId,
    modelLabel: meta.modelLabel,
    ...(meta.provider ? { provider: meta.provider } : {}),
    ...(meta.temperature !== undefined ? { temperature: meta.temperature } : {}),
    createdAt: meta.createdAt,
    ...(meta.notes ? { notes: meta.notes } : {})
  };
}

async function loadOrCreateSigningKey(path: string | undefined): Promise<SigningKeyMaterial> {
  if (!path) return await generateSigningKey();
  try {
    const value = await readJson(resolve(path));
    if (!isRecord(value) || !isRecord(value.privateKeyJwk) || !isRecord(value.publicKeyJwk) || typeof value.keyId !== "string") throw new Error("Signing key file has an invalid shape");
    return value as unknown as SigningKeyMaterial;
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error;
    const key = await generateSigningKey(`file:${basename(path)}`);
    await writeJson(resolve(path), key, 0o600);
    return key;
  }
}

function offlineFetcher(): CitationFetcher {
  return { async fetch() { return { ok: true, status: 200, excerpt: "Synthetic offline evidence; reachability was not tested.", retrievedAt: new Date().toISOString() }; } };
}

function aggregateStatus(results: CheckerResult[]): string {
  if (results.some((result) => result.status === "error")) return "error";
  if (results.some((result) => result.status === "fail")) return "fail";
  if (results.some((result) => result.status === "warn")) return "warn";
  return "pass";
}

function argumentValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function manifestArtifactPath(manifest: TaskManifest, reportArgument: string): string {
  return manifest.requiredDeliverables.find((deliverable) => deliverable.path === reportArgument || basename(deliverable.path) === basename(reportArgument))?.path ?? reportArgument;
}

function arraysEqual(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function isPathWithin(root: string, target: string): boolean {
  const relation = relative(root, target);
  return relation === "" || (!isAbsolute(relation) && relation !== ".." && !relation.startsWith(`..${sep}`));
}

function resolveWithin(root: string, relativePath: string): string {
  const target = resolve(root, relativePath);
  if (!isPathWithin(root, target)) throw new Error(`Declared task path escapes its package: ${relativePath}`);
  return target;
}

function relativePath(path: string, base = process.cwd()): string {
  return relative(base, path).replaceAll("\\", "/") || ".";
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}

async function readStdin(): Promise<string> {
  let content = "";
  for await (const chunk of process.stdin) content += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
  return content;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isSafeId(value: string): boolean {
  return /^[A-Za-z0-9._-]+$/.test(value);
}

async function writeJson(path: string, value: unknown, mode?: number): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  if (mode !== undefined && process.platform !== "win32") await chmod(path, mode);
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
