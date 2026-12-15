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
    if (host === "localhost" || host.endsWith(".localhost") || host === "::1") return true;
    if (isIpv4(host) && privateIpv4(host)) return true;
    if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) return true;
    return false;
  } catch {
    return true;
  }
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
