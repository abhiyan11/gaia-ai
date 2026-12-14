import "server-only";

import type { Json, Tables, TablesInsert } from "@/lib/database.types";

import { dataClient, type DataContext } from "./conversations";

/**
 * Data access for chat messages. Same rules as conversations.ts: the user
 * is checked first (or the caller passes its already-checked client), and
 * Row Level Security only ever returns the user's own rows.
 */

export type Message = Tables<"messages">;

/** Columns the chat UI and the context builder need. */
const MESSAGE_COLUMNS =
  "id, conversation_id, user_id, role, content, status, provider_id, model, continues_message_id, prompt_tokens, completion_tokens, metadata, created_at";

/** Oldest first. Long chats load their newest `limit` messages. */
export async function listMessages(conversationId: string, ctx?: DataContext, limit = 500): Promise<Message[]> {
  const db = await dataClient(ctx);
  const { data, error } = await db
    .from("messages")
    .select(MESSAGE_COLUMNS)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Could not load messages: ${error.message}`);
  return data.reverse();
}

export async function insertMessage(row: TablesInsert<"messages">, ctx?: DataContext): Promise<Message> {
  const db = await dataClient(ctx);
  const { data, error } = await db
    .from("messages")
    .insert({ ...row, content: (row.content ?? "").slice(0, 200000) })
    .select(MESSAGE_COLUMNS)
    .single();
  if (error) throw new Error(`Could not save the message: ${error.message}`);
  return data;
}

export async function saveAssistantMessage(
  input: {
    conversationId: string;
    content: string;
    status: Message["status"];
    providerId: string | null;
    model: string | null;
    continuesMessageId: string | null;
    promptTokens: number | null;
    completionTokens: number | null;
    metadata: Json;
  },
  ctx?: DataContext,
): Promise<Message> {
  return insertMessage(
    {
      conversation_id: input.conversationId,
      role: "assistant",
      content: input.content,
      status: input.status,
      provider_id: input.providerId,
      model: input.model,
      continues_message_id: input.continuesMessageId,
      prompt_tokens: input.promptTokens,
      completion_tokens: input.completionTokens,
      metadata: input.metadata,
    },
    ctx,
  );
}

/**
 * For "Regenerate": remove every message after the last user message, so a
 * new reply replaces the old one. Returns the user message that stays.
 */
export async function removeRepliesAfterLastUserMessage(
  conversationId: string,
  ctx?: DataContext,
): Promise<Message | null> {
  const db = await dataClient(ctx);
  const messages = await listMessages(conversationId, { db }, 200);
  const lastUserIndex = messages.findLastIndex((m) => m.role === "user");
  if (lastUserIndex === -1) return null;
  const toDelete = messages.slice(lastUserIndex + 1).map((m) => m.id);
  if (toDelete.length > 0) {
    const { error } = await db.from("messages").delete().in("id", toDelete);
    if (error) throw new Error(`Could not remove the old reply: ${error.message}`);
  }
  return messages[lastUserIndex];
}
