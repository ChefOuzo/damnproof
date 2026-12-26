export type Severity = "info" | "low" | "medium" | "high" | "critical";

export type FindingCategory =
  | "unsupported_claim"
  | "partial_support"
  | "broken_citation"
  | "missing_citation"
  | "secret"
  | "privacy"
  | "unsafe_url"
  | "execution"
  | "authorization"
  | "reference"
  | "grounding"
  | "insufficient_evidence"
  | "policy"
  | "system_error";

export type Evidence = {
  sourceUrl: string;
  excerpt: string;
  retrievedAt: string;
  contentHash?: string;
};

export type Finding = {
  id: string;
  ruleId: string;
  ruleVersion: string;
  category: FindingCategory;
  severity: Severity;
  file: string;
  lineStart?: number;
  lineEnd?: number;
  message: string;
  remediation?: string;
  claimText?: string;
  evidence?: Evidence[];
  confidence?: number;
};

export type EvaluationResult = {
  evaluationId: string;
  status: "pass" | "warn" | "fail" | "error";
  score?: number;
  findings: Finding[];
  statistics: {
    filesChecked: number;
    claimsChecked: number;
    claimsSupported: number;
    citationsChecked: number;
    brokenCitations: number;
    secretsFound: number;
  };
  metadata: {
    repository?: string;
    commitSha?: string;
    policyId: string;
    policyVersion: string;
    provider?: string;
    startedAt: string;
    completedAt: string;
  };
};

export type InputFile = { path: string; content: string };

export type Citation = { url: string; line: number; label?: string };

export type ParsedDocument = {
  lines: string[];
  citations: Citation[];
  headings: { title: string; line: number }[];
};

export type Policy = {
  version: number;
  id: string;
  paths?: { include?: string[] };
  rules: {
    secret_detection?: boolean;
    broken_citations?: boolean;
    unsafe_urls?: boolean;
    unsupported_claims?: boolean;
    missing_citations?: boolean;
    required_sections?: string[];
    duplicate_citations?: boolean;
  };
  failure_policy: { fail_on: Severity[]; minimum_score?: number };
  provider?: { enabled?: boolean; send_content?: "never" | "explicit-consent" };
  retention?: { evidence_days?: number };
};

export type FetchOutcome = {
  ok: boolean;
  status: number;
  contentType?: string;
  body?: string;
  excerpt?: string;
  contentHash?: string;
  retrievedAt?: string;
  redirects?: number;
  error?: string;
};

export interface CitationFetcher {
  fetch(url: string): Promise<FetchOutcome>;
}

export type ClaimEvaluationInput = {
  claimText: string;
  sourceUrl?: string;
  evidenceExcerpt: string;
  evidenceRetrievedAt?: string;
};

export type ClaimVerdict = "supported" | "partial" | "unsupported" | "uncertain";

export type ClaimEvaluation = {
  verdict: ClaimVerdict;
  confidence: number;
  reason: string;
  evidenceExcerpt: string;
};

export interface ModelProvider {
  name: string;
  evaluateClaim(input: ClaimEvaluationInput): Promise<ClaimEvaluation>;
}

export type ModelBudget = {
  maxCalls: number;
  maxInputCharacters?: number;
  callsUsed: number;
  inputCharactersUsed: number;
};

export type EvaluateOptions = {
  fetcher?: CitationFetcher;
  provider?: ModelProvider;
  providerConsent?: boolean;
  modelBudget?: ModelBudget;
  limits?: {
    maxUrls?: number;
    maxDurationMs?: number;
  };
  now?: () => Date;
  repository?: string;
  commitSha?: string;
};

export const defaultResearchReportPolicy: Policy = {
  version: 1,
  id: "research-report",
  paths: { include: ["reports/**/*.md", "research/**/*.md"] },
  rules: {
    secret_detection: true,
    broken_citations: true,
    unsafe_urls: true,
    unsupported_claims: true,
    missing_citations: true,
    required_sections: ["sources", "limitations"],
    duplicate_citations: true
  },
  failure_policy: { fail_on: ["high", "critical"], minimum_score: 85 },
  provider: { enabled: false, send_content: "explicit-consent" },
  retention: { evidence_days: 30 }
};
