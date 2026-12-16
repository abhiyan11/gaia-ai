/**
 * The shape of Gaia's streaming replies, shared by the server (router.ts)
 * and the browser (the chat UI). Safe to import anywhere.
 *
 * The stream is the AI SDK's standard "UI message stream" (Server-Sent
 * Events of UIMessageChunk objects), so any AI SDK client can read it. On
 * top of the standard text/tool chunks, Gaia adds these data chunks:
 *
 *   data-gaia-conversation  which conversation the reply belongs to
 *   data-gaia-status        "trying Groq…" (transient, not stored)
 *   data-gaia-segment       a provider starts writing (one reply can have
 *                           several segments when a provider fails mid-way)
 *   data-gaia-segment-end   that provider stopped: complete or interrupted
 *   data-gaia-switch        "Switched from NVIDIA NIM to Groq (rate limit)"
 *   data-gaia-error         no provider could answer; plain-English reason
 */

import type { UIMessage, UIMessageChunk } from "ai";

import type { FailureKind } from "./errors";
import type { RouteId } from "./routes";

export interface ModelRef {
  providerId: RouteId;
  modelId: string;
  /** The name the user gave a custom API. */
  label?: string;
}

export interface SwitchNotice {
  from: ModelRef;
  to: ModelRef;
  reason: FailureKind;
  /** True when the first provider had already written part of the reply. */
  afterPartialText: boolean;
}

export type SegmentStatus = "complete" | "interrupted" | "error";

export type GaiaDataParts = {
  "gaia-conversation": { conversationId: string; title: string; created: boolean };
  "gaia-status": { phase: "trying" | "retrying" | "waiting"; providerId: RouteId; modelId: string; label?: string; attempt: number };
  "gaia-segment": { segment: number; providerId: RouteId; modelId: string; label?: string; continuation: boolean };
  "gaia-segment-end": {
    segment: number;
    providerId: RouteId;
    modelId: string;
    status: SegmentStatus;
    /** Database id of the saved message, when it was saved. */
    messageId: string | null;
    stopped: boolean;
  };
  "gaia-switch": SwitchNotice;
  "gaia-error": { message: string; kind: FailureKind | "no_providers"; details: string[] };
};

export type GaiaUIMessage = UIMessage<unknown, GaiaDataParts>;
export type GaiaChunk = UIMessageChunk<unknown, GaiaDataParts>;

/** Stored in messages.metadata for assistant messages. Never secrets. */
export interface AssistantMessageMetadata {
  routing?: "auto" | "manual";
  /** Name of the custom API that wrote this part. */
  label?: string;
  switches?: SwitchNotice[];
  stopped?: boolean;
  failure?: { kind: FailureKind | "no_providers"; message: string; details?: string[] };
}
