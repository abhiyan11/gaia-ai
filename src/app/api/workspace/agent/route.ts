import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { openProject, WorkspaceError } from "@/lib/workspace/files.server";
import { runWorkspaceAgent } from "@/lib/workspace/agent/run";
import { validatePath } from "@/lib/workspace/paths";

/**
 * POST /api/workspace/agent
 *
 * The coding agent's chat endpoint. Streams the reply as an AI SDK UI
 * message stream (text, tool calls and their results), produced by the AI
 * engine's fallback router. The tools run here on the server, as the
 * signed-in user; none of them writes files (they create proposals).
 *
 * Errors before streaming starts come back as JSON { error } with a plain
 * English message the chat panel shows as-is.
 */

// Tool loops take several model calls; give them time (seconds).
export const maxDuration = 60;

const bodySchema = z.object({
  projectId: z.string().min(1).max(100),
  messages: z.array(z.unknown()).min(1).max(200),
  activePath: z.string().max(512).nullish(),
  routing: z
    .union([
      z.object({ mode: z.literal("auto") }),
      z.object({
        mode: z.literal("manual"),
        providerId: z.enum(["nvidia", "groq", "gemini", "openrouter"]),
        modelId: z.string().min(1).max(200),
      }),
    ])
    .optional(),
});

function jsonError(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

export async function POST(request: Request): Promise<Response> {
  // Explicit checks first, so the browser gets JSON instead of a redirect.
  if (!isSupabaseConfigured()) {
    return jsonError(503, "Gaia isn't connected to Supabase yet. Follow the steps on the Setup page, then sign in.");
  }
  if (!(await getCurrentUser())) {
    return jsonError(401, "Your session has ended. Sign in again to use the coding agent.");
  }

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return jsonError(400, "The request was not in the expected format.");
  }

  const activePath = body.activePath && validatePath(body.activePath).ok ? body.activePath : null;

  try {
    // openProject() calls requireUser() and checks the project is yours.
    const ctx = await openProject(body.projectId);
    const result = await runWorkspaceAgent({
      ctx,
      messages: body.messages,
      activePath,
      routing: body.routing ?? { mode: "auto" },
      abortSignal: request.signal,
    });
    return result.ok ? result.response : jsonError(result.status, result.error);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof WorkspaceError) {
      return jsonError(error.code === "not_found" ? 404 : 400, error.message);
    }
    console.error("[workspace agent] unexpected error", error);
    return jsonError(500, "The coding agent hit an unexpected error. Please try again.");
  }
}
