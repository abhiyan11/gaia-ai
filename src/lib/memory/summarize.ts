import "server-only";

import { generateWithFallback } from "@/lib/ai/router";
import { listMessages } from "@/lib/data/messages";
import type { GaiaSupabaseClient } from "@/lib/supabase/server";

import { formatTranscript, planSummary } from "./planning";

/**
 * Rolling conversation summary
 * ----------------------------
 * Once a chat grows past a threshold, older messages are folded into a
 * short summary (stored in conversations.summary) using the cheapest
 * available model. The context builder then sends that summary plus only
 * the recent messages, so long chats keep working on free tiers.
 */

const SUMMARY_SYSTEM = [
  "You maintain a running summary of a conversation between a user and an AI assistant.",
  "Write at most 250 words in plain sentences or short bullets.",
  "Keep: the user's goals, decisions made, facts about their project, code or file names that matter, and open questions.",
  "Drop: greetings, repeated explanations and anything no longer relevant.",
  "Output only the summary.",
].join(" ");

/** Returns true when a new summary was saved. Never throws: summaries are a bonus. */
export async function maybeSummarizeConversation(db: GaiaSupabaseClient, conversationId: string): Promise<boolean> {
  try {
    const { data: conversation, error } = await db
      .from("conversations")
      .select("summary, summary_through_message_id")
      .eq("id", conversationId)
      .maybeSingle();
    if (error || !conversation) return false;

    const rows = await listMessages(conversationId, { db }, 300);
    const plan = planSummary(
      rows.map((r) => ({ id: r.id, role: r.role, content: r.content, status: r.status })),
      conversation.summary_through_message_id,
    );
    if (!plan) return false;

    const prompt = [
      conversation.summary ? `Summary so far:\n${conversation.summary}` : "There is no summary yet.",
      `New messages to fold in:\n${formatTranscript(plan.rows)}`,
      "Write the updated summary.",
    ].join("\n\n");

    const result = await generateWithFallback({
      db,
      conversationId,
      system: SUMMARY_SYSTEM,
      prompt,
      purpose: "cheap",
      maxOutputTokens: 600,
    });
    if (!result) return false;

    const { error: updateError } = await db
      .from("conversations")
      .update({ summary: result.text.slice(0, 20000), summary_through_message_id: plan.throughId })
      .eq("id", conversationId);
    if (updateError) {
      console.error(`[gaia] could not save summary: ${updateError.message}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error("[gaia] summary failed:", error);
    return false;
  }
}
