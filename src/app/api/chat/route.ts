import { after } from "next/server";
import { z } from "zod";

import { usableRoutes } from "@/lib/ai/adapters";
import { loadRoutes } from "@/lib/ai/custom-apis";
import { catalogueIdOf, isCustomRoute, isRouteId, type RouteId } from "@/lib/ai/routes";
import { PROVIDERS } from "@/lib/ai/providers";
import { streamWithFallback } from "@/lib/ai/router";
import type { AssistantMessageMetadata } from "@/lib/ai/stream-types";
import { getCurrentUser } from "@/lib/auth/session";
import {
  conversationIdSchema,
  createConversation,
  getConversation,
  titleFromMessage,
} from "@/lib/data/conversations";
import { insertMessage, removeRepliesAfterLastUserMessage, saveAssistantMessage } from "@/lib/data/messages";
import type { Json } from "@/lib/database.types";
import { buildContext } from "@/lib/memory/context";
import { extractProjectMemories } from "@/lib/memory/project-memory";
import { maybeSummarizeConversation } from "@/lib/memory/summarize";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * POST /api/chat
 * --------------
 * Saves the user's message, builds the shared context, and streams the
 * reply through the fallback router. Each provider's part of the reply is
 * saved as it finishes. After the reply, older messages may be summarised
 * and project decisions saved to memory (in the background, via after()).
 *
 * Errors before streaming are JSON: { error: string, code: string }.
 */

// Replies can take a while on free tiers; allow up to 5 minutes.
export const maxDuration = 300;

const providerIdSchema = z.custom<RouteId>(isRouteId, { error: "Unknown provider." });

const routingSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("auto") }),
  z.object({
    mode: z.literal("manual"),
    providerId: providerIdSchema,
    modelId: z.string().trim().min(1).max(200),
  }),
]);

const bodySchema = z
  .object({
    conversationId: conversationIdSchema.optional(),
    projectId: z.uuid().nullish(),
    message: z.string().trim().max(32000, { error: "That message is too long (32,000 characters at most)." }).optional(),
    regenerate: z.boolean().optional(),
    routing: routingSchema.default({ mode: "auto" }),
  })
  .refine((b) => b.regenerate || (b.message && b.message.length > 0), { error: "Type a message first." })
  .refine((b) => !b.regenerate || b.conversationId, { error: "Nothing to regenerate yet." });

function jsonError(status: number, code: string, error: string) {
  return Response.json({ error, code }, { status });
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return jsonError(503, "supabase_not_configured", "Supabase is not connected yet. Open /setup to finish setup.");
  }
  // Same check as requireUser(), but answered as JSON: this is called by fetch, not a page.
  const user = await getCurrentUser();
  if (!user) return jsonError(401, "signed_out", "You are signed out. Sign in again to keep chatting.");

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError(400, "bad_json", "The request could not be read.");
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return jsonError(400, "invalid", parsed.error.issues[0]?.message ?? "Invalid request.");
  const body = parsed.data;
  const routing =
    body.routing.mode === "manual"
      ? { mode: "manual" as const, providerId: body.routing.providerId, modelId: body.routing.modelId }
      : { mode: "auto" as const };

  // No key at all: say so before saving anything.
  const db = await createSupabaseServerClient();
  const keys = usableRoutes(await loadRoutes(db));
  if (!Object.values(keys).some(Boolean)) {
    return jsonError(
      503,
      "no_providers",
      "No AI provider is connected yet. Add at least one API key in Model manager (or in .env.local).",
    );
  }
  if (routing.mode === "manual" && !keys[routing.providerId]) {
    const info = PROVIDERS.find((p) => p.id === routing.providerId);
    return jsonError(
      400,
      "provider_no_key",
      isCustomRoute(routing.providerId)
        ? "That custom API was removed, or its saved key can't be read. Pick another model or choose Auto."
        : `${info?.name ?? routing.providerId} has no API key. Add one in Model manager, pick another model, or choose Auto.`,
    );
  }

  const ctx = { db };

  // ---- conversation ------------------------------------------------------
  let conversationId: string;
  let projectId: string | null;
  let title: string;
  let created = false;
  try {
    if (body.conversationId) {
      const conversation = await getConversation(body.conversationId, ctx);
      if (!conversation) return jsonError(404, "not_found", "This chat no longer exists, or it isn't yours.");
      conversationId = conversation.id;
      projectId = conversation.project_id;
      title = conversation.title;
    } else {
      // A project link is only honoured if the project is the user's own.
      projectId = null;
      if (body.projectId) {
        const { data } = await db.from("projects").select("id").eq("id", body.projectId).maybeSingle();
        projectId = data?.id ?? null;
      }
      title = titleFromMessage(body.message ?? "");
      const conversation = await createConversation({ title, projectId }, ctx);
      conversationId = conversation.id;
      created = true;
    }

    // ---- the user's message ----------------------------------------------
    let userText: string;
    if (body.regenerate) {
      const kept = await removeRepliesAfterLastUserMessage(conversationId, ctx);
      if (!kept) return jsonError(400, "nothing_to_regenerate", "There is no message to answer again.");
      userText = kept.content;
    } else {
      userText = body.message ?? "";
      await insertMessage({ conversation_id: conversationId, role: "user", content: userText }, ctx);
    }

    // ---- context shared by every provider ---------------------------------
    const context = await buildContext({ db, conversationId, projectId });

    let lastSavedId: string | null = null;
    const routed = streamWithFallback({
      userId: user.id,
      conversationId,
      projectId,
      system: context.system,
      messages: context.messages,
      routing,
      abortSignal: request.signal,
      db,
      prelude: [{ type: "data-gaia-conversation", data: { conversationId, title, created } }],
      hooks: {
        onSegmentEnd: async (segment) => {
          const saved = await saveAssistantMessage(
            {
              conversationId,
              content: segment.text,
              status: segment.status,
              providerId: segment.providerId ? catalogueIdOf(segment.providerId) : null,
              model: segment.modelId,
              continuesMessageId: segment.continuesMessageId,
              promptTokens: segment.promptTokens,
              completionTokens: segment.completionTokens,
              metadata: segment.metadata satisfies AssistantMessageMetadata as unknown as Json,
            },
            ctx,
          );
          if (segment.status !== "error") lastSavedId = saved.id;
          return { messageId: saved.id };
        },
      },
    });

    // Background work once the reply is done: keep long chats compact, and
    // remember project decisions. Both use the cheapest available model.
    after(async () => {
      const outcome = await routed.outcome;
      if (outcome.status !== "complete" && outcome.status !== "stopped") return;
      await maybeSummarizeConversation(db, conversationId);
      if (projectId && outcome.status === "complete") {
        await extractProjectMemories(db, {
          projectId,
          conversationId,
          sourceMessageId: lastSavedId,
          userText,
          assistantText: outcome.text,
        });
      }
    });

    return routed.toResponse({ headers: { "x-gaia-conversation-id": conversationId } });
  } catch (error) {
    console.error("[gaia] chat route:", error);
    const message = error instanceof Error ? error.message : "Something went wrong.";
    return jsonError(500, "server_error", message);
  }
}
