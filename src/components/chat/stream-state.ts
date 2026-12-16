/**
 * Chat state for the browser
 * --------------------------
 * - parseSSE: splits the server's Server-Sent Events into JSON chunks.
 * - applyChunk: folds one chunk into the assistant turn being streamed.
 * - turnsFromMessages: rebuilds the same turns from saved messages, so a
 *   reloaded chat looks exactly like the live one (segments, switch notices,
 *   errors).
 * Pure code, unit tested.
 */

import type {
  AssistantMessageMetadata,
  GaiaChunk,
  SegmentStatus,
  SwitchNotice,
} from "@/lib/ai/stream-types";

export interface SegmentView {
  /** Position in the reply (0, 1, …). */
  index: number;
  /** A built-in provider, "custom:<id>" while streaming, or "custom" when read back. */
  providerId: string | null;
  /** Name of a custom API. */
  label?: string;
  modelId: string | null;
  text: string;
  reasoning: string;
  status: SegmentStatus | "streaming";
  messageId: string | null;
  stopped: boolean;
}

export interface NoticeView {
  /** Shown just before the segment with this index. */
  beforeSegment: number;
  notice: SwitchNotice;
}

export interface UserTurn {
  kind: "user";
  key: string;
  content: string;
}

export interface AssistantTurn {
  kind: "assistant";
  key: string;
  segments: SegmentView[];
  notices: NoticeView[];
  error: { message: string; details: string[]; code?: string } | null;
  status: "streaming" | "done";
  /** "Trying Groq…" while waiting for the first words. */
  activity: { phase: "trying" | "retrying" | "waiting"; providerId: string; modelId: string; label?: string } | null;
}

export type Turn = UserTurn | AssistantTurn;

export function emptyAssistantTurn(key: string): AssistantTurn {
  return { kind: "assistant", key, segments: [], notices: [], error: null, status: "streaming", activity: null };
}

/** Incremental Server-Sent Events parser: feed text, get the JSON payloads. */
export function createSSEParser() {
  let buffer = "";
  return {
    push(text: string): unknown[] {
      buffer += text.replace(/\r\n/g, "\n");
      const events: unknown[] = [];
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = block
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).replace(/^ /, ""))
          .join("\n");
        if (data && data !== "[DONE]") {
          try {
            events.push(JSON.parse(data));
          } catch {
            // Ignore a malformed event rather than breaking the whole reply.
          }
        }
        boundary = buffer.indexOf("\n\n");
      }
      return events;
    },
  };
}

function updateLastSegment(turn: AssistantTurn, update: (s: SegmentView) => SegmentView): AssistantTurn {
  let segments = turn.segments;
  if (segments.length === 0) {
    // Text without a segment marker (shouldn't happen): show it anyway.
    segments = [
      { index: 0, providerId: null, modelId: null, text: "", reasoning: "", status: "streaming", messageId: null, stopped: false },
    ];
  }
  const last = segments[segments.length - 1];
  return { ...turn, activity: null, segments: [...segments.slice(0, -1), update(last)] };
}

export function applyChunk(turn: AssistantTurn, chunk: GaiaChunk): AssistantTurn {
  switch (chunk.type) {
    case "data-gaia-status":
      return { ...turn, activity: { phase: chunk.data.phase, providerId: chunk.data.providerId, modelId: chunk.data.modelId, label: chunk.data.label } };
    case "data-gaia-segment":
      return {
        ...turn,
        activity: null,
        segments: [
          ...turn.segments,
          {
            index: turn.segments.length,
            providerId: chunk.data.providerId,
            label: chunk.data.label,
            modelId: chunk.data.modelId,
            text: "",
            reasoning: "",
            status: "streaming",
            messageId: null,
            stopped: false,
          },
        ],
      };
    case "text-delta":
      return updateLastSegment(turn, (s) => ({ ...s, text: s.text + chunk.delta }));
    case "reasoning-delta":
      return updateLastSegment(turn, (s) => ({ ...s, reasoning: s.reasoning + chunk.delta }));
    case "data-gaia-segment-end": {
      const segments = turn.segments.map((s, i) =>
        i === turn.segments.length - 1 && s.status === "streaming"
          ? { ...s, status: chunk.data.status, messageId: chunk.data.messageId, stopped: chunk.data.stopped }
          : s,
      );
      return { ...turn, segments };
    }
    case "data-gaia-switch":
      return {
        ...turn,
        activity: null,
        notices: [...turn.notices, { beforeSegment: turn.segments.length, notice: chunk.data }],
      };
    case "data-gaia-error":
      return { ...turn, activity: null, error: { message: chunk.data.message, details: chunk.data.details, code: chunk.data.kind } };
    case "error":
      return { ...turn, activity: null, error: turn.error ?? { message: chunk.errorText, details: [] } };
    case "finish":
      return finishTurn(turn, false);
    default:
      return turn;
  }
}

/** Close the turn: nothing is streaming any more. */
export function finishTurn(turn: AssistantTurn, stopped: boolean): AssistantTurn {
  return {
    ...turn,
    status: "done",
    activity: null,
    segments: turn.segments.map((s) =>
      s.status === "streaming" ? { ...s, status: "complete", stopped: stopped || s.stopped } : s,
    ),
  };
}

/** The reply as one text (for Copy): all segments joined. */
export function turnText(turn: AssistantTurn): string {
  return turn.segments.map((s) => s.text).join("");
}

// ---------------------------------------------------------------------------
// From saved messages
// ---------------------------------------------------------------------------

export interface StoredMessage {
  id: string;
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  status: "complete" | "streaming" | "interrupted" | "error";
  provider_id: string | null;
  model: string | null;
  metadata: unknown;
}

function readMetadata(value: unknown): AssistantMessageMetadata {
  return typeof value === "object" && value !== null ? (value as AssistantMessageMetadata) : {};
}

/** Group saved rows into turns: each user message, then its reply's segments. */
export function turnsFromMessages(rows: StoredMessage[]): Turn[] {
  const turns: Turn[] = [];
  let current: AssistantTurn | null = null;

  for (const row of rows) {
    if (row.role === "user") {
      current = null;
      turns.push({ kind: "user", key: row.id, content: row.content });
      continue;
    }
    if (row.role !== "assistant") continue;

    if (!current) {
      current = { ...emptyAssistantTurn(row.id), status: "done" };
      turns.push(current);
    }
    const meta = readMetadata(row.metadata);
    for (const notice of meta.switches ?? []) {
      current.notices.push({ beforeSegment: current.segments.length, notice });
    }
    if (row.status === "error") {
      current.error = {
        message: meta.failure?.message ?? "No provider could answer.",
        details: meta.failure?.details ?? [],
        code: meta.failure?.kind,
      };
      continue;
    }
    current.segments.push({
      index: current.segments.length,
      providerId: row.provider_id,
      label: meta.label,
      modelId: row.model,
      text: row.content,
      reasoning: "",
      status: row.status === "interrupted" ? "interrupted" : "complete",
      messageId: row.id,
      stopped: Boolean(meta.stopped),
    });
  }
  return turns;
}
