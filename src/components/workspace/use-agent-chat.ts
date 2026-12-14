"use client";

import {
  DefaultChatTransport,
  getToolName,
  isToolUIPart,
  readUIMessageStream,
  type UIMessage,
} from "ai";
import { useCallback, useMemo, useRef, useState } from "react";

import { isProposalToolOutput, type FileProposal } from "@/lib/workspace/proposals";

/**
 * Minimal chat state for the workspace's coding agent.
 *
 * It sends the conversation to /api/workspace/agent with the AI SDK's
 * DefaultChatTransport and rebuilds the streaming reply with
 * readUIMessageStream (the same building blocks useChat uses), so text and
 * tool calls appear live. Whenever a create_file / propose_edit tool
 * finishes, its proposal is handed to `onProposal`.
 *
 * The chat lives in memory for this browser tab only (not saved).
 */

export type AgentStatus = "ready" | "streaming" | "error";

export interface UseAgentChatOptions {
  projectId: string;
  /** Read at send time, so the agent knows which file is open. */
  getActivePath: () => string | null;
  onProposal: (proposal: FileProposal) => void;
}

/** Turn the route's JSON { error } (or anything else) into a sentence. */
function readableError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(message) as { error?: unknown };
    if (typeof parsed.error === "string") return parsed.error;
  } catch {
    // Not JSON: fall through.
  }
  if (/failed to fetch|networkerror/i.test(message)) {
    return "Couldn't reach Gaia's server. Check your connection and try again.";
  }
  return message || "The coding agent stopped with an unknown error.";
}

export function useAgentChat({ projectId, getActivePath, onProposal }: UseAgentChatOptions) {
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [status, setStatus] = useState<AgentStatus>("ready");
  const [error, setError] = useState<string | null>(null);

  const messagesRef = useRef<UIMessage[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  // Proposal tool calls already handed over (a stream re-emits snapshots).
  const seenToolCalls = useRef(new Set<string>());
  const chatId = useRef(`workspace-${projectId}`);

  const transport = useMemo(() => new DefaultChatTransport<UIMessage>({ api: "/api/workspace/agent" }), []);

  const update = useCallback((next: UIMessage[]) => {
    messagesRef.current = next;
    setMessages(next);
  }, []);

  const collectProposals = useCallback(
    (message: UIMessage) => {
      for (const part of message.parts) {
        if (!isToolUIPart(part) || part.state !== "output-available") continue;
        const name = getToolName(part);
        if (name !== "create_file" && name !== "propose_edit") continue;
        if (seenToolCalls.current.has(part.toolCallId)) continue;
        seenToolCalls.current.add(part.toolCallId);
        if (isProposalToolOutput(part.output) && part.output.status === "proposed") {
          onProposal(part.output.proposal);
        }
      }
    },
    [onProposal],
  );

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || abortRef.current) return;

      const userMessage: UIMessage = {
        id: crypto.randomUUID(),
        role: "user",
        parts: [{ type: "text", text: trimmed }],
      };
      const history = [...messagesRef.current, userMessage];
      update(history);
      setError(null);
      setStatus("streaming");

      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const stream = await transport.sendMessages({
          trigger: "submit-message",
          chatId: chatId.current,
          messageId: undefined,
          messages: history,
          abortSignal: controller.signal,
          body: { projectId, activePath: getActivePath() },
        });
        for await (const assistant of readUIMessageStream<UIMessage>({
          stream,
          onError: (streamError) => setError(readableError(streamError)),
        })) {
          update([...history, assistant]);
          collectProposals(assistant);
        }
        setStatus("ready");
      } catch (caught) {
        if (controller.signal.aborted) {
          setStatus("ready");
        } else {
          setError(readableError(caught));
          setStatus("error");
        }
      } finally {
        abortRef.current = null;
      }
    },
    [collectProposals, getActivePath, projectId, transport, update],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    seenToolCalls.current.clear();
    update([]);
    setError(null);
    setStatus("ready");
  }, [update]);

  return { messages, status, error, send, stop, clear };
}
