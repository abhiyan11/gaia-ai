import "server-only";

import { z } from "zod";

import { generateWithFallback } from "@/lib/ai/router";
import { dataClient, type DataContext } from "@/lib/data/conversations";
import type { Tables } from "@/lib/database.types";
import type { GaiaSupabaseClient } from "@/lib/supabase/server";

import { dedupeMemories, parseMemoryLines, shouldExtractMemory } from "./planning";

/**
 * Project memory: short notes (decisions, facts, changes) that Gaia keeps
 * per project and shows every model. Users can see and delete them on the
 * project page (components/memory/project-memory-panel.tsx).
 */

export type MemoryEntry = Pick<
  Tables<"project_memory">,
  "id" | "project_id" | "kind" | "content" | "source_conversation_id" | "created_at"
>;

export const memoryIdSchema = z.uuid({ error: "That memory note link is not valid." });

export async function listProjectMemory(projectId: string, ctx?: DataContext, limit = 100): Promise<MemoryEntry[]> {
  const db = await dataClient(ctx);
  const { data, error } = await db
    .from("project_memory")
    .select("id, project_id, kind, content, source_conversation_id, created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Could not load project memory: ${error.message}`);
  return data;
}

export async function deleteProjectMemory(id: string, ctx?: DataContext): Promise<void> {
  const db = await dataClient(ctx);
  const { error } = await db.from("project_memory").delete().eq("id", id);
  if (error) throw new Error(`Could not delete the memory note: ${error.message}`);
}

export async function addProjectMemory(
  input: { projectId: string; kind: "decision" | "fact" | "change"; content: string },
  ctx?: DataContext,
): Promise<void> {
  const db = await dataClient(ctx);
  const { error } = await db.from("project_memory").insert({
    project_id: input.projectId,
    kind: input.kind,
    content: input.content.trim().slice(0, 20000),
    metadata: { source: "user" },
  });
  if (error) throw new Error(`Could not save the memory note: ${error.message}`);
}

const EXTRACT_SYSTEM = [
  "You extract durable project notes from one exchange between a developer and an AI assistant.",
  "Only record things worth remembering in later chats: decisions taken, facts about the project, and changes made.",
  "Write at most 3 lines, each in the form `decision: …`, `fact: …` or `change: …`, under 200 characters.",
  "If there is nothing durable, reply with exactly NONE.",
].join(" ");

/**
 * After a reply in a project chat: ask the cheapest model whether the
 * exchange contained a decision worth keeping, and save it. Skipped for
 * ordinary turns to save free-tier requests. Never throws.
 */
export async function extractProjectMemories(
  db: GaiaSupabaseClient,
  input: {
    projectId: string;
    conversationId: string;
    sourceMessageId: string | null;
    userText: string;
    assistantText: string;
  },
): Promise<number> {
  try {
    if (!shouldExtractMemory(input.userText, input.assistantText)) return 0;

    const result = await generateWithFallback({
      db,
      conversationId: input.conversationId,
      system: EXTRACT_SYSTEM,
      prompt: `User:\n${input.userText.slice(0, 3000)}\n\nAssistant:\n${input.assistantText.slice(0, 5000)}`,
      purpose: "cheap",
      maxOutputTokens: 300,
    });
    if (!result) return 0;

    const { data: existing } = await db
      .from("project_memory")
      .select("content")
      .eq("project_id", input.projectId)
      .order("created_at", { ascending: false })
      .limit(100);
    const notes = dedupeMemories(
      parseMemoryLines(result.text),
      (existing ?? []).map((e) => e.content),
    );
    if (notes.length === 0) return 0;

    const { error } = await db.from("project_memory").insert(
      notes.map((note) => ({
        project_id: input.projectId,
        kind: note.kind,
        content: note.content,
        source_conversation_id: input.conversationId,
        source_message_id: input.sourceMessageId,
        metadata: { source: "auto", provider: result.providerId, model: result.modelId },
      })),
    );
    if (error) {
      console.error(`[gaia] could not save memory notes: ${error.message}`);
      return 0;
    }
    return notes.length;
  } catch (error) {
    console.error("[gaia] memory extraction failed:", error);
    return 0;
  }
}
