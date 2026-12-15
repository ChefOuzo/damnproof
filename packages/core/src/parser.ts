import type { Citation, InputFile, ParsedDocument } from "./types.js";

const markdownLinkPattern = /\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/gi;
const bareUrlPattern = /https?:\/\/[^\s)<>]+/gi;

export function parseMarkdown(file: InputFile): ParsedDocument {
  const lines = file.content.split(/\r?\n/);
  const citations: Citation[] = [];
  const headings: { title: string; line: number }[] = [];

  lines.forEach((line, index) => {
    const lineNumber = index + 1;
    const heading = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (heading) headings.push({ title: heading[1], line: lineNumber });

    const seen = new Set<string>();
    for (const match of line.matchAll(markdownLinkPattern)) {
      const url = match[1].replace(/[.,;:!?]+$/, "");
      citations.push({ url, line: lineNumber, label: match[0] });
      seen.add(url);
    }
    for (const match of line.matchAll(bareUrlPattern)) {
      const url = match[0].replace(/[.,;:!?]+$/, "");
      if (!seen.has(url)) citations.push({ url, line: lineNumber });
    }
  });

  return { lines, citations, headings };
}
