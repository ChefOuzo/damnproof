import type { CitationFetcher, EvaluationResult, Finding, FindingCategory, Severity } from "./types.js";

export const EVIDENCE_SCHEMA_VERSION = "damnproof.evidence.v0" as const;
export const TASK_MANIFEST_SCHEMA_VERSION = "damnproof.task-manifest.v0" as const;
export const RECEIPT_SCHEMA_VERSION = "damnproof.receipt.v0" as const;
export const ASSURANCE_POLICY_SCHEMA_VERSION = "damnproof.policy.v0" as const;

export type OverallStatus = "pass" | "fail" | "inconclusive";
export type PolicyGateEffect = "block" | "warn" | "ignore";

export type DeliverableSpec = {
  path: string;
  description: string;
  required?: boolean;
};

export type AccountabilityMetadata = {
  authorizedBy?: string;
  approvedBy?: string;
  runBy?: string;
};

export type ReferenceSpec = {
  expectedPath: string;
  targetPath: string;
  match: "exact" | "normalized";
};

export type GroundingSpec = {
  passagesPath: string;
  targetPaths?: string[];
  minOverlapTokens?: number;
};

export type TaskManifestDraft = {
  taskId: string;
  title: string;
  instructions: string;
  requiredDeliverables: DeliverableSpec[];
  allowedTools: string[];
  forbiddenActions: string[];
  passThreshold: {
    minimumScore?: number;
    failOn?: Severity[];
  };
  limitations: string[];
  accountability?: AccountabilityMetadata;
  expectedArtifactHashes?: Record<string, string>;
  reference?: ReferenceSpec;
  grounding?: GroundingSpec;
  toolLogRequired?: boolean;
};

export type TaskManifest = TaskManifestDraft & {
  schemaVersion: typeof TASK_MANIFEST_SCHEMA_VERSION;
  instructionsHash: string;
};

export type AssuranceArtifact = {
  path: string;
  content: string;
  kind?: string;
};

export type ToolEvent = {
  tool: string;
  action: string;
  status?: "started" | "completed" | "failed";
  resultHash?: string;
  timestamp?: string;
};

export type CheckerInput = {
  manifest: TaskManifest;
  artifacts: AssuranceArtifact[];
  toolEvents: ToolEvent[];
  fetcher?: CitationFetcher;
  now?: () => Date;
  reference?: {
    spec: ReferenceSpec;
    expected: AssuranceArtifact;
  };
  grounding?: {
    spec: GroundingSpec;
    passages: string;
  };
};

export type CheckerResult = {
  pluginId: string;
  pluginVersion: string;
  status: "pass" | "warn" | "fail" | "error";
  findings: Finding[];
  evaluation?: EvaluationResult;
  metadata?: Record<string, unknown>;
};

export type AssurancePolicy = {
  schemaVersion: typeof ASSURANCE_POLICY_SCHEMA_VERSION;
  policyId: string;
  policyVersion: string;
  enabledModules: string[];
  severityEffects: Record<Severity, PolicyGateEffect>;
  requireToolLog: boolean;
  missingToolLog: "fail" | "inconclusive";
  insufficientEvidence: "block" | "inconclusive";
  humanException: { enabled: boolean };
};

export type PolicyDecision = {
  overallStatus: OverallStatus;
  policyId: string;
  policyVersion: string;
  policyHash: string;
  counts: {
    blockingFindings: number;
    warnings: number;
    insufficientEvidence: number;
  };
};

export type AssuranceProvenance = {
  package: { name: string; version: string };
  coreSchemaVersions: {
    evidence: typeof EVIDENCE_SCHEMA_VERSION;
    taskManifest: typeof TASK_MANIFEST_SCHEMA_VERSION;
    receipt: typeof RECEIPT_SCHEMA_VERSION;
  };
  plugins: Array<{ pluginId: string; pluginVersion: string }>;
  gitCommitSha?: string;
};

export type CheckerPlugin = {
  id: string;
  version: string;
  check(input: CheckerInput): Promise<CheckerResult>;
};

export type EvidenceDocument = {
  schemaVersion: typeof EVIDENCE_SCHEMA_VERSION;
  task: {
    taskId: string;
    title: string;
    instructionsHash: string;
    requiredDeliverables: string[];
  };
  evaluation: {
    status: EvaluationResult["status"];
    score?: number;
    statistics: EvaluationResult["statistics"];
    metadata: EvaluationResult["metadata"];
  };
  findings: Finding[];
  limitations: string[];
};

export type ReceiptArtifact = {
  path: string;
  sha256: string;
  bytes: number;
  kind?: string;
};

export type ReceiptToolEvent = {
  tool: string;
  action: string;
  status?: ToolEvent["status"];
  resultHash?: string;
  timestamp?: string;
};

export type ReplayMetadata = {
  recordingId: string;
  modelLabel: string;
  provider?: string;
  temperature?: number;
  createdAt: string;
  notes?: string;
};

export type ReceiptBody = {
  schemaVersion: typeof RECEIPT_SCHEMA_VERSION;
  receiptId: string;
  task: TaskManifest;
  overallStatus: OverallStatus;
  policy: {
    policyId: string;
    policyVersion: string;
    policyHash: string;
    snapshot: AssurancePolicy;
  };
  decision: PolicyDecision;
  provenance: AssuranceProvenance;
  run: {
    runId: string;
    startedAt: string;
    completedAt: string;
    replay?: ReplayMetadata;
    accountability?: AccountabilityMetadata;
    artifacts: ReceiptArtifact[];
    toolEvents: ReceiptToolEvent[];
  };
  checkers: Array<{
    pluginId: string;
    pluginVersion: string;
    status: CheckerResult["status"];
    findings: Finding[];
    metadata?: Record<string, unknown>;
  }>;
  evidence?: EvidenceDocument;
  limitations: string[];
};

export type SigningKeyMaterial = {
  keyId: string;
  privateKeyJwk: JsonWebKey;
  publicKeyJwk: JsonWebKey;
};

export type SignedReceipt = {
  body: ReceiptBody;
  signature: {
    algorithm: "Ed25519";
    keyId: string;
    publicKeyJwk: JsonWebKey;
    signedBodyHash: string;
    value: string;
  };
};

export type ValidationIssue = {
  path: string;
  message: string;
};

export type AssuranceFindingCategory = FindingCategory | "execution" | "authorization";
