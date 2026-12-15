import type { Citation, ParsedDocument } from "./types.js";

export type ClaimCandidate = {
  text: string;
  line: number;
  citations: Citation[];
};

export function extractClaims(document: ParsedDocument): ClaimCandidate[] {
  return document.lines.flatMap((line, index) => {
    const text = line.trim();
    if (!text || text.startsWith("#") || text.startsWith(">") || text.startsWith("-") || text.includes("ghp_") || text.includes("AKIA")) return [];
    if (!/\b(?:19|20)\d{2}\b|\b\d+(?:\.\d+)?%?|\b(?:increased|decreased|accounts for|is|was|were|will)\b/i.test(text)) return [];
    return [{ text, line: index + 1, citations: document.citations.filter((citation) => citation.line === index + 1) }];
  });
}
