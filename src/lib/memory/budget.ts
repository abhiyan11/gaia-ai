/**
 * Token budgeting
 * ---------------
 * Free tiers limit tokens per minute, so Gaia sends a compact context:
 * a summary of older messages plus as many recent messages as fit.
 *
 * Token counts are estimated (about 4 characters per token for English
 * text and code). Real tokenizers differ per model; the estimate is only
 * used to stay comfortably under limits, never for billing.
 *
 * Pure code, unit tested.
 */

import type { ModelMessage } from "ai";

export const CHARS_PER_TOKEN = 4;
/** Each message costs a few tokens of formatting on top of its text. */
export const MESSAGE_OVERHEAD_TOKENS = 4;

export function estimateTokens(text: string): number {
  return text ? Math.ceil(text.length / CHARS_PER_TOKEN) : 0;
}

/** Cut text to roughly `maxTokens`, keeping the start and marking the cut. */
export function trimToTokens(text: string, maxTokens: number): string {
  const maxChars = Math.max(0, maxTokens * CHARS_PER_TOKEN);
  if (text.length <= maxChars) return text;
  const note = "\n[…shortened to fit…]";
  return text.slice(0, Math.max(0, maxChars - note.length)).trimEnd() + note;
}

/** Keep the start and the end of a very long text, dropping the middle. */
export function trimMiddle(text: string, maxTokens: number): string {
  const maxChars = Math.max(0, maxTokens * CHARS_PER_TOKEN);
  if (text.length <= maxChars) return text;
  const note = "\n[…middle shortened to fit…]\n";
  const half = Math.max(0, Math.floor((maxChars - note.length) / 2));
  return text.slice(0, half) + note + text.slice(text.length - half);
}

/** A stored message, reduced to what the context needs. */
export interface HistoryRow {
  id: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  status: "complete" | "streaming" | "interrupted" | "error";
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * Turn stored rows into a clean chat history:
 * - error rows (no provider answered) are dropped;
 * - an interrupted reply and its continuation from another provider are
 *   joined back into one assistant message, so every model sees one reply;
 * - system/tool rows are not part of the chat transcript.
 */
export function toChatHistory(rows: HistoryRow[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const row of rows) {
    if (row.role !== "user" && row.role !== "assistant") continue;
    if (row.status === "error" || row.status === "streaming") continue;
    if (!row.content.trim()) continue;
    const last = out.at(-1);
    if (last && last.role === "assistant" && row.role === "assistant") {
      last.content += row.content;
    } else {
      out.push({ role: row.role, content: row.content });
    }
  }
  return out;
}

export interface SelectedHistory {
  messages: ChatMessage[];
  /** How many older messages did not fit. */
  dropped: number;
  tokens: number;
}

/**
 * Newest messages first until the budget is full. The newest message is
 * always kept (shortened in the middle if it alone is too big), because a
 * reply without the question makes no sense.
 */
export function selectRecentMessages(history: ChatMessage[], budgetTokens: number): SelectedHistory {
  const picked: ChatMessage[] = [];
  let tokens = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const message = history[i];
    const cost = estimateTokens(message.content) + MESSAGE_OVERHEAD_TOKENS;
    if (picked.length === 0 && cost > budgetTokens) {
      const content = trimMiddle(message.content, Math.max(1, budgetTokens - MESSAGE_OVERHEAD_TOKENS));
      picked.unshift({ ...message, content });
      tokens += estimateTokens(content) + MESSAGE_OVERHEAD_TOKENS;
      continue;
    }
    if (tokens + cost > budgetTokens) break;
    picked.unshift(message);
    tokens += cost;
  }
  // A conversation sent to a model should start with the user speaking.
  while (picked.length > 1 && picked[0].role === "assistant") {
    tokens -= estimateTokens(picked[0].content) + MESSAGE_OVERHEAD_TOKENS;
    picked.shift();
  }
  return { messages: picked, dropped: history.length - picked.length, tokens };
}

export function toModelMessages(messages: ChatMessage[]): ModelMessage[] {
  return messages.map((m) => ({ role: m.role, content: m.content }));
}
