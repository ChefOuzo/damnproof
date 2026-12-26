import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

test("benchmark writes a verified eleven-task Index summary", async () => {
  const cliDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const repository = resolve(cliDirectory, "../..");
  const output = await mkdtemp(join(tmpdir(), "damnproof-index-"));
  try {
    const result = spawnSync(process.execPath, ["--import", "tsx", "src/index.ts", "benchmark", "../../benchmark/tasks", "--output", output], {
      cwd: cliDirectory,
      encoding: "utf8"
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const summary = JSON.parse(await readFile(join(output, "index-summary.json"), "utf8"));
    assert.equal(summary.schemaVersion, "damnproof.index-summary.v0");
    assert.equal(summary.methodologyVersion, "damnproof-index-v0.1");
    assert.equal(summary.taskCount, 11);
    assert.equal(summary.tasks.filter((task) => task.actualStatus === "pass").length, 1);
    assert.equal(summary.tasks.filter((task) => task.actualStatus === "fail").length, 8);
    assert.equal(summary.tasks.filter((task) => task.overallStatus === "inconclusive").length, 2);
    assert.ok(summary.tasks.filter((task) => task.overallStatus === "inconclusive").every((task) => task.modulesFired.includes("policy")));
    assert.ok(summary.tasks.every((task) => task.verified && task.expectationMatched));
    for (const task of summary.tasks) assert.ok((await readdir(output)).includes(task.receipt.split("/").at(-1)));
    for (const task of summary.tasks) assert.ok(resolve(repository, task.receipt).startsWith(output));
    const inconclusiveReceipt = JSON.parse(await readFile(join(output, "auth-log-required.receipt.json"), "utf8"));
    assert.equal(inconclusiveReceipt.body.overallStatus, "inconclusive");
    assert.equal(inconclusiveReceipt.body.decision.counts.insufficientEvidence, 1);
    assert.equal(inconclusiveReceipt.body.provenance.package.name, "damnproof");
    assert.match(inconclusiveReceipt.body.policy.policyHash, /^[a-f0-9]{64}$/);
    const packOutput = join(output, "pack");
    const packed = spawnSync(process.execPath, ["--import", "tsx", "src/index.ts", "pack", join(output, "security-secret.receipt.json"), "--out", packOutput], { cwd: cliDirectory, encoding: "utf8" });
    assert.equal(packed.status, 0, `${packed.stdout}\n${packed.stderr}`);
    assert.ok((await readdir(packOutput)).includes("summary.md"));
    assert.ok((await readdir(packOutput)).includes("receipt.json"));
    assert.ok((await readdir(packOutput)).includes("policy.json"));
    assert.ok((await readdir(packOutput)).includes("artifact-hashes.json"));
    assert.doesNotMatch(await readFile(join(packOutput, "summary.md"), "utf8"), /ghp_123456789012345678901234567890/);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test("offline capture writes a replay-compatible recording from stdin", async () => {
  const cliDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const output = await mkdtemp(join(tmpdir(), "damnproof-capture-"));
  const recordingRoot = join(output, "recordings");
  try {
    const result = spawnSync(process.execPath, ["--import", "tsx", "src/index.ts", "capture", "clean-research", "stdin-fixture", "--input", "-", "--recording-root", recordingRoot, "--artifact-path", "report.md", "--model-label", "stdin-fixture", "--dry-run"], {
      cwd: cliDirectory,
      input: "# Report\n\nA captured fixture.\n",
      encoding: "utf8"
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const summary = JSON.parse(result.stdout);
    assert.equal(summary.schemaVersion, "damnproof.capture-summary.v0");
    assert.equal(summary.mode, "offline-fixture");
    assert.equal(summary.dryRun, true);
    const recording = join(recordingRoot, "clean-research", "stdin-fixture");
    const meta = JSON.parse(await readFile(join(recording, "meta.json"), "utf8"));
    assert.equal(meta.schemaVersion, "damnproof.recording-meta.v0");
    assert.equal(meta.taskId, "clean-research");
    assert.equal(meta.recordingId, "stdin-fixture");
    assert.equal(meta.modelLabel, "stdin-fixture");
    assert.match(meta.artifactHashes["report.md"], /^[a-f0-9]{64}$/);
    assert.equal(await readFile(join(recording, "artifacts", "report.md"), "utf8"), "# Report\n\nA captured fixture.\n");
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test("recorded replay writes verified cells without network access", async () => {
  const cliDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const repository = resolve(cliDirectory, "../..");
  const output = await mkdtemp(join(tmpdir(), "damnproof-replay-"));
  try {
    const result = spawnSync(process.execPath, ["--import", "tsx", "src/index.ts", "replay", "../../benchmark/tasks", "../../benchmark/recordings", "--output", output], {
      cwd: cliDirectory,
      encoding: "utf8"
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const summary = JSON.parse(await readFile(join(output, "replay-summary.json"), "utf8"));
    assert.equal(summary.schemaVersion, "damnproof.replay-summary.v0");
    assert.equal(summary.recordingFormatVersion, "damnproof.recording-meta.v0");
    assert.equal(summary.cellCount, 13);
    assert.equal(summary.verifiedCount, 13);
    assert.ok(summary.recordings.every((cell) => cell.verified && cell.expectationMatched));
    assert.ok(summary.recordings.some((cell) => cell.taskId === "clean-research" && cell.actualStatus === "fail" && cell.modulesFired.includes("evidence")));
    assert.ok(summary.recordings.some((cell) => cell.taskId === "reference-key" && cell.modulesFired.includes("reference")));
    assert.ok(summary.recordings.some((cell) => cell.taskId === "grounding-task" && cell.modulesFired.includes("grounding")));
    assert.equal(summary.recordings.filter((cell) => cell.overallStatus === "inconclusive").length, 2);
    assert.ok(summary.recordings.filter((cell) => cell.overallStatus === "inconclusive").every((cell) => cell.modulesFired.includes("policy")));
    const receipt = JSON.parse(await readFile(join(output, "clean-research--model-a-pass.replay.receipt.json"), "utf8"));
    assert.equal(receipt.body.run.replay.recordingId, "model-a-pass");
    assert.equal(receipt.body.run.replay.modelLabel, "synthetic-model-a");
    for (const cell of summary.recordings) assert.ok(resolve(repository, cell.receipt).startsWith(output));
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});
