import "server-only";

import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import type { Tables } from "@/lib/database.types";
import { createSupabaseServerClient, type GaiaSupabaseClient } from "@/lib/supabase/server";

/**
 * Data access for conversations. Every function checks who is signed in
 * first; Row Level Security in the database is the second lock.
 *
 * Functions take an optional `{ db }`: the chat route has already checked
 * the user and passes its own client, so a long streaming reply doesn't
 * re-read the session cookie for every save.
 */

export type Conversation = Tables<"conversations">;
export type ConversationSummary = Pick<Conversation, "id" | "title" | "project_id" | "last_message_at">;

export interface DataContext {
  db: GaiaSupabaseClient;
}

export const conversationIdSchema = z.uuid({ error: "That chat link is not valid." });

export const conversationTitleSchema = z
  .string()
  .trim()
  .min(1, { error: "Give the chat a title." })
  .max(200, { error: "Keep the title to 200 characters or fewer." });

/** The signed-in user's client: either the one passed in, or a fresh one after checking the user. */
export async function dataClient(ctx?: DataContext): Promise<GaiaSupabaseClient> {
  if (ctx) return ctx.db;
  await requireUser();
  return createSupabaseServerClient();
}

export async function listRecentConversations(limit = 20): Promise<ConversationSummary[]> {
  await requireUser();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("conversations")
    .select("id, title, project_id, last_message_at")
    .order("last_message_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Could not load conversations: ${error.message}`);
  return data;
}

export async function listProjectConversations(projectId: string): Promise<ConversationSummary[]> {
  await requireUser();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("conversations")
    .select("id, title, project_id, last_message_at")
    .eq("project_id", projectId)
    .order("last_message_at", { ascending: false });
  if (error) throw new Error(`Could not load conversations: ${error.message}`);
  return data;
}

/** One conversation, or null if it doesn't exist or isn't yours. */
export async function getConversation(id: string, ctx?: DataContext): Promise<Conversation | null> {
  if (!conversationIdSchema.safeParse(id).success) return null;
  const db = await dataClient(ctx);
  const { data, error } = await db.from("conversations").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not load the chat: ${error.message}`);
  return data;
}

/** A short title from the first message: its first line, cut at a word boundary. */
export function titleFromMessage(message: string, maxLength = 60): string {
  const firstLine = message.replace(/```[\s\S]*?```/g, " ").split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  const clean = firstLine.replace(/[#*_`>]+/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return "New chat";
  if (clean.length <= maxLength) return clean;
  const cut = clean.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export async function createConversation(
  input: { title: string; projectId: string | null },
  ctx?: DataContext,
): Promise<Conversation> {
  const db = await dataClient(ctx);
  const { data, error } = await db
    .from("conversations")
    .insert({ title: input.title.slice(0, 200) || "New chat", project_id: input.projectId })
    .select("*")
    .single();
  if (error) throw new Error(`Could not start the chat: ${error.message}`);
  return data;
}

export async function renameConversation(id: string, title: string, ctx?: DataContext): Promise<void> {
  const db = await dataClient(ctx);
  const parsed = conversationTitleSchema.parse(title);
  const { data, error } = await db.from("conversations").update({ title: parsed }).eq("id", id).select("id");
  if (error) throw new Error(`Could not rename the chat: ${error.message}`);
  if (data.length === 0) throw new Error("This chat no longer exists, or it isn't yours.");
}

/** Deletes the chat and (by cascade) its messages. Usage history is kept, detached. */
export async function deleteConversation(id: string, ctx?: DataContext): Promise<void> {
  const db = await dataClient(ctx);
  const { error } = await db.from("conversations").delete().eq("id", id);
  if (error) throw new Error(`Could not delete the chat: ${error.message}`);
}

export async function updateConversationSummary(
  id: string,
  summary: string,
  throughMessageId: string,
  ctx?: DataContext,
): Promise<void> {
  const db = await dataClient(ctx);
  const { error } = await db
    .from("conversations")
    .update({ summary: summary.slice(0, 20000), summary_through_message_id: throughMessageId })
    .eq("id", id);
  if (error) throw new Error(`Could not save the chat summary: ${error.message}`);
}
