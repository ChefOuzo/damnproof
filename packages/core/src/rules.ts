import type { Citation, Finding, ParsedDocument, Policy, Severity } from "./types.js";

const SECRET_PATTERNS = [
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
  /\bsk-[A-Za-z0-9]{20,}\b/g,
  /\b(api[_-]?key|secret|token)\s*[:=]\s*["']?[A-Za-z0-9_\-]{16,}["']?/gi
];

function finding(
  ruleId: string,
  category: Finding["category"],
  severity: Severity,
  file: string,
  line: number,
  message: string,
  remediation: string
): Finding {
  return {
    id: `${ruleId}:${file}:${line}`,
    ruleId,
    ruleVersion: "1.0.0",
    category,
    severity,
    file,
    lineStart: line,
    lineEnd: line,
    message,
    remediation
  };
}

export function detectSecrets(file: string, document: ParsedDocument, enabled: boolean): Finding[] {
  if (!enabled) return [];
  const findings: Finding[] = [];
  document.lines.forEach((line, index) => {
    if (SECRET_PATTERNS.some((pattern) => pattern.test(line))) {
      SECRET_PATTERNS.forEach((pattern) => pattern.lastIndex = 0);
      findings.push(finding(
        "secret-detection",
        "secret",
        "critical",
        file,
        index + 1,
        "Potential secret detected; the matched value was redacted from results.",
        "Remove the credential, rotate it if it was real, and use a secret manager."
      ));
    }
    SECRET_PATTERNS.forEach((pattern) => pattern.lastIndex = 0);
  });
  return findings;
}

function isIpv4(host: string): boolean {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
}

function privateIpv4(host: string): boolean {
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => part > 255)) return false;
  return parts[0] === 10 ||
    parts[0] === 127 ||
    (parts[0] === 169 && parts[1] === 254) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168) ||
    parts.every((part) => part === 0);
}

export function isUnsafeUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!['http:', 'https:'].includes(url.protocol)) return true;
    if (url.username || url.password) return true;
    if ([...url.searchParams.keys()].some((key) => /^(?:token|api[_-]?key|secret|password|auth|credential)$/i.test(key))) return true;
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host === "metadata" || host === "metadata.google.internal" || host === "instance-data") return true;
    if (isIpv4(host) && privateIpv4(host)) return true;
    if (host.startsWith("::ffff:") && isIpv4(host.slice(7)) && privateIpv4(host.slice(7))) return true;
    if (host === "::" || host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:") || host.startsWith("ff02:")) return true;
    return false;
  } catch {
    return true;
  }
}

function numberTokens(value: string): Set<string> {
  return new Set([...value.matchAll(/\b\d+(?:\.\d+)?\s*(?:%|percent|million|billion)?\b/gi)].map((match) => match[0].replace(/\s+/g, "").toLowerCase()));
}

export function conflictingNumberFindings(file: string, line: number, claimText: string, evidenceExcerpt: string, enabled: boolean): Finding[] {
  if (!enabled) return [];
  const claimNumbers = numberTokens(claimText);
  const evidenceNumbers = numberTokens(evidenceExcerpt);
  const conflicting = [...claimNumbers].filter((number) => !evidenceNumbers.has(number));
  if (claimNumbers.size === 0 || evidenceNumbers.size === 0 || conflicting.length === 0) return [];
  return [finding(
    "claim-number-mismatch",
    "unsupported_claim",
    "high",
    file,
    line,
    `Claim number(s) ${conflicting.join(", ")} were not found in the cited evidence.`,
    "Correct the number, qualify the claim, or replace the citation with evidence that supports it."
  )];
}

export function unsafeUrlFindings(file: string, citations: Citation[], enabled: boolean): Finding[] {
  if (!enabled) return [];
  return citations.filter((citation) => isUnsafeUrl(citation.url)).map((citation) => finding(
    "unsafe-url",
    "unsafe_url",
    "high",
    file,
    citation.line,
    `Unsafe citation target blocked: ${safeUrl(citation.url)}`,
    "Use a public HTTPS source. Localhost, loopback, and private-network targets are never fetched."
  ));
}

function safeUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return "invalid URL";
  }
}

export function redactUrlForOutput(raw: string): string {
  try {
    const url = new URL(raw);
    url.username = "";
    url.password = "";
    for (const key of [...url.searchParams.keys()]) if (/^(?:token|api[_-]?key|secret|password|auth|credential)$/i.test(key)) url.searchParams.set(key, "[REDACTED]");
    return url.toString();
  } catch {
    return "[REDACTED_URL]";
  }
}

function looksLikeClaim(line: string): boolean {
  return /\b(?:19|20)\d{2}\b|\b\d+(?:\.\d+)?%?|\b(?:increased|decreased|accounts for|is|was|were|will)\b/i.test(line);
}

export function missingCitationFindings(file: string, document: ParsedDocument, enabled: boolean): Finding[] {
  if (!enabled) return [];
  return document.lines.flatMap((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith(">") || trimmed.startsWith("-") || trimmed.includes("http")) return [];
    if (!looksLikeClaim(trimmed)) return [];
    return [finding(
      "missing-citation",
      "missing_citation",
      "medium",
      file,
      index + 1,
      "Claim-like statement has no citation on this line.",
      "Add a source or rewrite the sentence as an opinion, hypothesis, or clearly labeled assumption."
    )];
  });
}

export function requiredSectionFindings(file: string, document: ParsedDocument, required: string[] = []): Finding[] {
  const present = new Set(document.headings.map((heading) => heading.title.trim().toLowerCase()));
  return required.flatMap((section) => present.has(section.toLowerCase()) ? [] : [finding(
    "required-sections",
    "policy",
    "medium",
    file,
    1,
    `Required section is missing: ${section}`,
    `Add a “${section}” section so reviewers can audit the report.`
  )]);
}

export function duplicateCitationFindings(file: string, citations: Citation[], enabled: boolean): Finding[] {
  if (!enabled) return [];
  const seen = new Map<string, Citation>();
  const findings: Finding[] = [];
  for (const citation of citations) {
    const normalized = citation.url.replace(/\/$/, "").toLowerCase();
    const previous = seen.get(normalized);
    if (previous) findings.push(finding(
      "duplicate-citation",
      "policy",
      "low",
      file,
      citation.line,
      "The same citation is repeated in this report.",
      `Consider reusing the first citation or explain why the source is repeated (first used on line ${previous.line}).`
    ));
    else seen.set(normalized, citation);
  }
  return findings;
}

export function redactPotentialSecrets(value: string): string {
  let redacted = value;
  for (const pattern of SECRET_PATTERNS) {
    redacted = redacted.replace(pattern, "[REDACTED]");
    pattern.lastIndex = 0;
  }
  return redacted;
}
