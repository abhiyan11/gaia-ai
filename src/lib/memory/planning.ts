/**
 * Decisions about when to summarise and what to remember.
 * Pure code (the AI calls live in summarize.ts and project-memory.ts).
 */

import type { MemoryKind } from "@/lib/database.types";

import { estimateTokens, type HistoryRow } from "./budget";

export interface SummaryPlanOptions {
  /** Summarise once the not-yet-summarised messages pass this size. */
  triggerTokens?: number;
  /** Always leave this many recent messages out of the summary, verbatim. */
  keepRecent?: number;
}

export interface SummaryPlan {
  rows: HistoryRow[];
  throughId: string;
}

/** Rows after the last summarised message. */
export function unsummarizedRows(rows: HistoryRow[], summaryThroughId: string | null): HistoryRow[] {
  if (!summaryThroughId) return rows;
  const index = rows.findIndex((r) => r.id === summaryThroughId);
  return index === -1 ? rows : rows.slice(index + 1);
}

export function planSummary(
  rows: HistoryRow[],
  summaryThroughId: string | null,
  options: SummaryPlanOptions = {},
): SummaryPlan | null {
  const triggerTokens = options.triggerTokens ?? 3000;
  const keepRecent = options.keepRecent ?? 10;
  const pending = unsummarizedRows(rows, summaryThroughId).filter(
    (r) => (r.role === "user" || r.role === "assistant") && r.status !== "error" && r.content.trim(),
  );
  const tokens = pending.reduce((sum, r) => sum + estimateTokens(r.content), 0);
  if (tokens <= triggerTokens || pending.length <= keepRecent) return null;
  const toSummarize = pending.slice(0, pending.length - keepRecent);
  // Don't end on a user message whose answer would be left out of the summary.
  while (toSummarize.length > 0 && toSummarize.at(-1)?.role === "user") toSummarize.pop();
  if (toSummarize.length === 0) return null;
  return { rows: toSummarize, throughId: toSummarize[toSummarize.length - 1].id };
}

/** Transcript text for the summariser, each message capped. */
export function formatTranscript(rows: HistoryRow[], maxCharsPerMessage = 2000, maxTotalChars = 16000): string {
  const lines: string[] = [];
  let total = 0;
  for (const row of rows) {
    const text = row.content.length > maxCharsPerMessage ? `${row.content.slice(0, maxCharsPerMessage)} […]` : row.content;
    const line = `${row.role === "user" ? "User" : "Assistant"}: ${text}`;
    if (total + line.length > maxTotalChars) break;
    lines.push(line);
    total += line.length;
  }
  return lines.join("\n\n");
}

// ---------------------------------------------------------------------------
// Project memory
// ---------------------------------------------------------------------------

const DECISION_WORDS =
  /\b(decid|decision|let'?s (use|go|switch)|we('ll| will) use|switch(ed)? to|instead of|always|never|prefer|remember|from now on|convention|rename|migrat|chose|choose|agreed)\b/i;

/**
 * Only ask the model for memory notes when the exchange may contain one.
 * Saves free-tier requests: most chat turns contain no decisions.
 */
export function shouldExtractMemory(userText: string, assistantText: string): boolean {
  if (assistantText.trim().length < 80) return false;
  return DECISION_WORDS.test(userText) || DECISION_WORDS.test(assistantText.slice(0, 4000));
}

export interface ParsedMemory {
  kind: Extract<MemoryKind, "decision" | "fact" | "change">;
  content: string;
}

/**
 * The model is asked for lines like "decision: Use Tailwind for styling".
 * Anything else (chatter, "NONE", bullets) is ignored.
 */
export function parseMemoryLines(text: string, max = 3): ParsedMemory[] {
  const out: ParsedMemory[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim();
    const match = /^(decision|fact|change)\s*[:\-–]\s*(.+)$/i.exec(line);
    if (!match) continue;
    const content = match[2].trim().replace(/\s+/g, " ").slice(0, 300);
    if (content.length < 8) continue;
    out.push({ kind: match[1].toLowerCase() as ParsedMemory["kind"], content });
    if (out.length >= max) break;
  }
  return out;
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Drop notes that repeat something already remembered (or each other). */
export function dedupeMemories(candidates: ParsedMemory[], existing: string[]): ParsedMemory[] {
  const seen = existing.map(normalize);
  const out: ParsedMemory[] = [];
  for (const candidate of candidates) {
    const n = normalize(candidate.content);
    if (!n || seen.some((s) => s === n || s.includes(n) || n.includes(s))) continue;
    seen.push(n);
    out.push(candidate);
  }
  return out;
}
