import "server-only";

import { convertToModelMessages, safeValidateUIMessages, type UIMessage } from "ai";

import type { RoutingChoice } from "@/lib/ai/models";
import { streamWithFallback } from "@/lib/ai/router";

import { createSupabaseFileStore, listFiles, type ProjectContext } from "../files.server";
import { ReadTracker } from "../read-guard";
import { buildAgentSystemPrompt } from "./system-prompt";
import { createWorkspaceTools } from "./tools";

/**
 * One run of the coding agent: builds the tools and the system prompt, then
 * hands the model call to the AI engine's fallback router
 * (src/lib/ai/router.ts), so provider fallback works in the workspace too.
 * This file never talks to an AI provider directly.
 */

/** How many model/tool steps one reply may take (read, search, propose…). */
export const AGENT_MAX_STEPS = 12;

/** Only the most recent messages are sent, to stay inside free-tier limits. */
const MAX_HISTORY_MESSAGES = 40;

export interface AgentRunInput {
  ctx: ProjectContext;
  messages: unknown;
  activePath: string | null;
  routing: RoutingChoice;
  abortSignal: AbortSignal;
}

export type AgentRunResult = { ok: true; response: Response } | { ok: false; status: number; error: string };

export async function runWorkspaceAgent(input: AgentRunInput): Promise<AgentRunResult> {
  const { ctx } = input;
  // A fresh tracker per request: "read before edit" is per run.
  const tools = createWorkspaceTools({
    store: createSupabaseFileStore(ctx),
    tracker: new ReadTracker(),
  });

  const validated = await safeValidateUIMessages<UIMessage>({ messages: input.messages, tools });
  if (!validated.success) {
    return { ok: false, status: 400, error: "The chat history could not be read. Clear the chat and try again." };
  }
  const recent = validated.data.slice(-MAX_HISTORY_MESSAGES);
  // toModelOutput (see tools.ts) shortens proposal outputs for the model,
  // so a long proposed file is not sent back to the provider every turn.
  const messages = await convertToModelMessages(recent, { tools, ignoreIncompleteToolCalls: true });

  const fileCount = (await listFiles(ctx)).length;
  const system = buildAgentSystemPrompt({
    projectName: ctx.project.name,
    projectDescription: ctx.project.description,
    projectInstructions: ctx.project.instructions,
    activePath: input.activePath,
    fileCount,
  });

  const routed = streamWithFallback({
    userId: ctx.user.id,
    // Workspace agent chats are kept in the browser for this session only.
    conversationId: null,
    projectId: ctx.project.id,
    system,
    messages,
    tools,
    maxSteps: AGENT_MAX_STEPS,
    routing: input.routing,
    abortSignal: input.abortSignal,
    // Same user-scoped client (Row Level Security) for usage logging.
    db: ctx.supabase,
  });
  return { ok: true, response: routed.toResponse() };
}
