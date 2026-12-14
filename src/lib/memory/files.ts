/**
 * Picking relevant project files
 * ------------------------------
 * Never send every file: rank files by how well their path and contents
 * match the question, then send short excerpts of the best few.
 * Pure code, unit tested.
 */

import type { QueryTerms } from "./keywords";

export interface FileCandidate {
  path: string;
  content: string;
}

export interface RankedFile extends FileCandidate {
  score: number;
}

function basename(path: string): string {
  return path.split("/").at(-1) ?? path;
}

function countOccurrences(haystack: string, needle: string, cap = 10): number {
  let count = 0;
  let from = 0;
  while (count < cap) {
    const index = haystack.indexOf(needle, from);
    if (index === -1) break;
    count++;
    from = index + needle.length;
  }
  return count;
}

export function scoreFile(file: FileCandidate, terms: QueryTerms): number {
  const path = file.path.toLowerCase();
  const base = basename(path);
  const content = file.content.toLowerCase();
  let score = 0;

  for (const mention of terms.mentions) {
    if (path === mention || path.endsWith(`/${mention}`)) score += 100;
    else if (base === basename(mention)) score += 50;
    else if (path.includes(mention)) score += 25;
  }
  for (const keyword of terms.keywords) {
    if (path.includes(keyword)) score += 10;
    score += countOccurrences(content, keyword);
  }
  return score;
}

export function rankFiles(files: FileCandidate[], terms: QueryTerms, limit = 3): RankedFile[] {
  return files
    .map((file) => ({ ...file, score: scoreFile(file, terms) }))
    .filter((file) => file.score > 0)
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, limit);
}

/**
 * Lines around the matches, joined with "…" markers. Falls back to the
 * start of the file when nothing matches (e.g. the user named the file).
 */
export function extractSnippet(content: string, keywords: string[], maxChars: number, context = 3): string {
  if (content.length <= maxChars) return content;
  const lines = content.split("\n");
  const keep = new Set<number>();
  lines.forEach((line, index) => {
    const lower = line.toLowerCase();
    if (keywords.some((k) => lower.includes(k))) {
      for (let i = Math.max(0, index - context); i <= Math.min(lines.length - 1, index + context); i++) keep.add(i);
    }
  });

  if (keep.size === 0) return content.slice(0, maxChars).trimEnd() + "\n…";

  let out = "";
  let previous = -2;
  for (const index of [...keep].sort((a, b) => a - b)) {
    const piece = (index !== previous + 1 ? (out ? "\n…\n" : "…\n") : "\n") + lines[index];
    if (out.length + piece.length > maxChars) break;
    out += piece;
    previous = index;
  }
  return out.replace(/^\n/, "") + "\n…";
}

export interface FileSnippet {
  path: string;
  snippet: string;
}

/** Best files first, each shortened so all together stay under `budgetChars`. */
export function buildFileSnippets(files: FileCandidate[], terms: QueryTerms, budgetChars: number, limit = 3): FileSnippet[] {
  const ranked = rankFiles(files, terms, limit);
  if (ranked.length === 0) return [];
  const perFile = Math.floor(budgetChars / ranked.length);
  return ranked.map((file) => ({
    path: file.path,
    snippet: extractSnippet(file.content, terms.keywords, perFile),
  }));
}
