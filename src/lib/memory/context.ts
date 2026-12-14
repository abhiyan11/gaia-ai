import "server-only";

import type { ModelMessage } from "ai";

import { listMessages } from "@/lib/data/messages";
import type { GaiaSupabaseClient } from "@/lib/supabase/server";

import { assembleInstructions, DEFAULT_BUDGET, type ContextBudget, type MemoryNote } from "./assemble";
import { estimateTokens, selectRecentMessages, toChatHistory, toModelMessages, type HistoryRow } from "./budget";
import { buildFileSnippets, type FileCandidate } from "./files";
import { extractQueryTerms, type QueryTerms } from "./keywords";
import { unsummarizedRows } from "./planning";

/**
 * The context builder
 * -------------------
 * Gathers what a model needs to answer the next message, within a token
 * budget, from the database:
 *   1. project instructions (if the chat belongs to a project)
 *   2. the rolling summary of older messages (conversations.summary)
 *   3. the most recent messages after that summary
 *   4. relevant project memory (Postgres full-text search)
 *   5. excerpts of relevant project files (path and keyword matching)
 * The router hands the same result to every provider it tries.
 */

export interface BuiltContext {
  system: string;
  messages: ModelMessage[];
  stats: {
    historyMessages: number;
    droppedMessages: number;
    summarized: boolean;
    memoryNotes: number;
    files: string[];
    estimatedTokens: number;
  };
}

export interface BuildContextInput {
  db: GaiaSupabaseClient;
  conversationId: string;
  projectId: string | null;
  budget?: ContextBudget;
}

async function loadProject(db: GaiaSupabaseClient, projectId: string) {
  const { data, error } = await db.from("projects").select("name, instructions").eq("id", projectId).maybeSingle();
  if (error) throw new Error(`Could not load the project: ${error.message}`);
  return data;
}

/** Memory notes matching the question; the newest notes when nothing matches. */
export async function findRelevantMemory(
  db: GaiaSupabaseClient,
  projectId: string,
  terms: QueryTerms,
  limit = 6,
): Promise<MemoryNote[]> {
  const words = [...terms.keywords, ...terms.mentions.map((m) => m.replace(/[^a-z0-9]+/gi, " "))]
    .flatMap((w) => w.split(" "))
    .filter((w) => /^[a-z0-9_]{3,}$/i.test(w))
    .slice(0, 10);

  if (words.length > 0) {
    // websearch_to_tsquery understands "a or b or c": any matching word counts.
    const { data, error } = await db
      .from("project_memory")
      .select("kind, content")
      .eq("project_id", projectId)
      .textSearch("search", words.join(" or "), { type: "websearch", config: "english" })
      .limit(limit);
    if (error) console.error(`[gaia] memory search failed: ${error.message}`);
    if (data && data.length > 0) return data;
  }

  const { data, error } = await db
    .from("project_memory")
    .select("kind, content")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(Math.min(limit, 4));
  if (error) {
    console.error(`[gaia] memory load failed: ${error.message}`);
    return [];
  }
  return data;
}

/**
 * Candidate files whose path or contents mention the question's words.
 * The filter runs in the database, so file contents that can't match are
 * never downloaded.
 */
export async function findCandidateFiles(
  db: GaiaSupabaseClient,
  projectId: string,
  terms: QueryTerms,
  limit = 8,
): Promise<FileCandidate[]> {
  // Only letters, digits and a few path characters reach the filter string.
  const safe = (s: string) => s.replace(/[^a-z0-9_./-]/gi, "");
  const filters = [
    ...terms.mentions.map((m) => `path.ilike.%${safe(m.split("/").at(-1) ?? m)}%`),
    ...terms.keywords.slice(0, 5).flatMap((k) => [`path.ilike.%${safe(k)}%`, `content.ilike.%${safe(k)}%`]),
  ].filter((f) => !f.endsWith(".%%"));
  if (filters.length === 0) return [];

  const { data, error } = await db
    .from("project_files")
    .select("path, content")
    .eq("project_id", projectId)
    .or(filters.join(","))
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error) {
    console.error(`[gaia] file search failed: ${error.message}`);
    return [];
  }
  return data;
}

export async function buildContext(input: BuildContextInput): Promise<BuiltContext> {
  const { db, conversationId, projectId } = input;
  const budget = input.budget ?? DEFAULT_BUDGET;

  const [conversation, rows, project] = await Promise.all([
    db.from("conversations").select("summary, summary_through_message_id").eq("id", conversationId).maybeSingle(),
    listMessages(conversationId, { db }, 300),
    projectId ? loadProject(db, projectId) : Promise.resolve(null),
  ]);
  if (conversation.error) throw new Error(`Could not load the chat: ${conversation.error.message}`);

  const historyRows: HistoryRow[] = rows.map((r) => ({ id: r.id, role: r.role, content: r.content, status: r.status }));
  const summary = conversation.data?.summary ?? null;
  const recentRows = summary ? unsummarizedRows(historyRows, conversation.data?.summary_through_message_id ?? null) : historyRows;
  const history = toChatHistory(recentRows);

  // What is the user asking about? The last user message (plus a little of
  // the previous one, for follow-ups like "and the other file?").
  const userTexts = history.filter((m) => m.role === "user").slice(-2).map((m) => m.content);
  const terms = extractQueryTerms(userTexts.join("\n"));

  const [memories, candidates] = project && projectId
    ? await Promise.all([findRelevantMemory(db, projectId, terms), findCandidateFiles(db, projectId, terms)])
    : [[], []];
  const files = buildFileSnippets(candidates, terms, budget.filesTokens * 4);

  const system = assembleInstructions(
    {
      projectName: project?.name ?? null,
      projectInstructions: project?.instructions ?? null,
      summary,
      memories,
      files,
    },
    budget,
  );

  // The conversation gets whatever the instructions left over (never less
  // than a quarter of the budget).
  const historyBudget = Math.max(Math.floor(budget.totalTokens / 4), budget.totalTokens - estimateTokens(system));
  const selected = selectRecentMessages(history, historyBudget);

  return {
    system,
    messages: toModelMessages(selected.messages),
    stats: {
      historyMessages: selected.messages.length,
      droppedMessages: selected.dropped,
      summarized: Boolean(summary),
      memoryNotes: memories.length,
      files: files.map((f) => f.path),
      estimatedTokens: estimateTokens(system) + selected.tokens,
    },
  };
}
