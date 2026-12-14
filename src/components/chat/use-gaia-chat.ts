"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";

import type { RoutingChoice } from "@/lib/ai/models";
import type { GaiaChunk } from "@/lib/ai/stream-types";

import {
  applyChunk,
  createSSEParser,
  emptyAssistantTurn,
  finishTurn,
  type AssistantTurn,
  type Turn,
} from "./stream-state";

/**
 * Talks to POST /api/chat and keeps the list of turns up to date while the
 * reply streams in. (The AI SDK's React hook isn't installed in this
 * project, so this small hook reads the stream itself.)
 */

export interface UseGaiaChatOptions {
  initialTurns: Turn[];
  conversationId: string | null;
  projectId: string | null;
}

export interface RequestProblem {
  message: string;
  code: string;
}

let keyCounter = 0;
const nextKey = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(keyCounter++).toString(36)}`;

export function useGaiaChat(options: UseGaiaChatOptions) {
  const router = useRouter();
  const [turns, setTurns] = useState<Turn[]>(options.initialTurns);
  const [conversationId, setConversationId] = useState<string | null>(options.conversationId);
  const [title, setTitle] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  /** Problems that stop a request before any reply (no keys, signed out…). */
  const [problem, setProblem] = useState<RequestProblem | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const conversationRef = useRef<string | null>(options.conversationId);

  const updateLastAssistant = useCallback((update: (turn: AssistantTurn) => AssistantTurn) => {
    setTurns((current) => {
      const index = current.findLastIndex((t) => t.kind === "assistant");
      if (index === -1) return current;
      const next = [...current];
      next[index] = update(current[index] as AssistantTurn);
      return next;
    });
  }, []);

  const run = useCallback(
    async (body: Record<string, unknown>) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setIsStreaming(true);
      setProblem(null);
      let createdNew = false;

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          const data = (await response.json().catch(() => null)) as { error?: string; code?: string } | null;
          const message = data?.error ?? `The server answered with an error (${response.status}).`;
          const code = data?.code ?? "server_error";
          setProblem({ message, code });
          // Show the problem where the reply would have been.
          updateLastAssistant((turn) => finishTurn({ ...turn, error: { message, details: [], code } }, false));
          return;
        }

        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        const parser = createSSEParser();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          for (const event of parser.push(value)) {
            const chunk = event as GaiaChunk;
            if (chunk.type === "data-gaia-conversation") {
              conversationRef.current = chunk.data.conversationId;
              setConversationId(chunk.data.conversationId);
              setTitle(chunk.data.title);
              if (chunk.data.created) {
                createdNew = true;
                // Give the new chat its own address without reloading the page.
                window.history.replaceState(null, "", `/chat/${chunk.data.conversationId}`);
              }
              continue;
            }
            updateLastAssistant((turn) => applyChunk(turn, chunk));
          }
        }
        updateLastAssistant((turn) => (turn.status === "done" ? turn : finishTurn(turn, false)));
      } catch (error) {
        const stopped = controller.signal.aborted;
        updateLastAssistant((turn) =>
          finishTurn(
            stopped || turn.error
              ? turn
              : {
                  ...turn,
                  error: {
                    message: "The connection to the server was lost. Your message was saved; try Regenerate.",
                    details: [error instanceof Error ? error.message : String(error)],
                  },
                },
            stopped,
          ),
        );
      } finally {
        abortRef.current = null;
        setIsStreaming(false);
        // Refresh server data (the sidebar's recent chats, titles).
        if (createdNew) router.refresh();
      }
    },
    [router, updateLastAssistant],
  );

  const send = useCallback(
    (text: string, routing: RoutingChoice) => {
      const message = text.trim();
      if (!message || abortRef.current) return;
      setTurns((current) => [
        ...current,
        { kind: "user", key: nextKey("u"), content: message },
        emptyAssistantTurn(nextKey("a")),
      ]);
      void run({
        message,
        routing,
        conversationId: conversationRef.current ?? undefined,
        projectId: conversationRef.current ? undefined : (options.projectId ?? undefined),
      });
    },
    [options.projectId, run],
  );

  const regenerate = useCallback(
    (routing: RoutingChoice) => {
      if (!conversationRef.current || abortRef.current) return;
      setTurns((current) => {
        const index = current.findLastIndex((t) => t.kind === "assistant");
        const kept = index === -1 ? current : current.slice(0, index);
        return [...kept, emptyAssistantTurn(nextKey("a"))];
      });
      void run({ conversationId: conversationRef.current, regenerate: true, routing });
    },
    [run],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  return { turns, conversationId, title, isStreaming, problem, send, regenerate, stop };
}
