import "server-only";

/**
 * Gaia's model router
 * ===================
 * One entry point that streams a reply with automatic fallback between
 * providers (NVIDIA NIM → Groq → Gemini → OpenRouter by default, or the
 * user's own order from Model manager). Used by the chat route and by the
 * coding workspace's agent.
 *
 * ---------------------------------------------------------------------------
 * CONTRACT (for src/app/api/chat and src/app/api/workspace)
 * ---------------------------------------------------------------------------
 *
 *   import { streamWithFallback } from "@/lib/ai/router";
 *
 *   const routed = streamWithFallback({
 *     userId,                    // string: the signed-in user (requireUser().id)
 *     conversationId,            // string | null: for usage logs and saved messages
 *     projectId,                 // string | null: informational (logs)
 *     system,                    // string: system instructions (use buildContext() from @/lib/memory)
 *     messages,                  // ModelMessage[] from "ai" (user/assistant/tool; no system role)
 *     tools,                     // optional ToolSet: AI SDK tools (tool({ inputSchema, execute })).
 *                                //   Don't use contextSchema; close over what a tool needs.
 *     maxSteps,                  // optional number: tool-loop steps (default 1 without tools, 8 with)
 *     routing,                   // RoutingChoice: { mode: "auto" } | { mode: "manual", providerId, modelId }
 *     abortSignal,               // optional AbortSignal: pass request.signal so Stop works
 *     // optional extras:
 *     hooks: { onSegmentEnd },   // save each provider's part of the reply; return { messageId }
 *     prelude: [chunk, …],       // UI chunks written first (e.g. data-gaia-conversation)
 *     maxOutputTokens, timeouts, // limits; sensible defaults
 *     db,                        // Supabase client acting as the user (created if omitted)
 *   });
 *
 *   return routed.toResponse();  // a streaming Response (Server-Sent Events)
 *   // or: routed.stream (ReadableStream<GaiaChunk>), routed.outcome (Promise<RouterOutcome>)
 *
 * The response is the AI SDK "UI message stream" (text/tool chunks exactly
 * as streamText would send) plus Gaia data chunks described in
 * ./stream-types.ts: data-gaia-segment / -segment-end (which provider wrote
 * which part), data-gaia-switch ("Switched from X to Y"), data-gaia-error.
 * Any AI SDK reader (readUIMessageStream) can consume it.
 *
 * What it does for you:
 * - Plans the order (./plan.ts), skipping providers that are switched off,
 *   have no key, and resting ones (moved last).
 * - Retries temporary errors with backoff; falls back on rate limits, bad
 *   keys, outages and timeouts; stops on safety refusals and on repeated
 *   400s (./fallback.ts, ./errors.ts).
 * - If a provider dies mid-reply, keeps its text (segment status
 *   "interrupted"), and the next provider continues from that text without
 *   repeating it (./continuation.ts). Completed tool steps are carried over.
 * - Logs every attempt to model_usage.
 * - Manual mode: only the chosen model; failure is reported, never hidden.
 * ---------------------------------------------------------------------------
 */

import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateText,
  isStepCount,
  streamText,
  toUIMessageChunk,
  type FinishReason,
  type LanguageModelUsage,
  type ModelMessage,
  type ToolSet,
} from "ai";

import { createSupabaseServerClient, type GaiaSupabaseClient } from "@/lib/supabase/server";

import { getLanguageModel, usableRoutes } from "./adapters";
import { loadRoutes } from "./custom-apis";
import { CONTINUE_PROMPT, ContinuationDeduper } from "./continuation";
import { classifyError, type ClassifiedError, type FailureKind } from "./errors";
import {
  runWithFallback,
  type AttemptContext,
  type AttemptEndStatus,
  type AttemptResult,
  type FallbackOutcome,
} from "./fallback";
import { providerHealth } from "./health";
import { modelLabel, type RoutingChoice } from "./models";
import { buildAttemptPlan, type AttemptPlan, type PlannedAttempt, type ProviderPreference } from "./plan";
import { PROVIDERS } from "./providers";
import { catalogueIdOf, customApiIdOf, isCustomRoute, type LoadedRoutes, type RouteId } from "./routes";
import { loadProviderPreferences } from "./settings";
import type { AssistantMessageMetadata, GaiaChunk, GaiaUIMessage, SegmentStatus, SwitchNotice } from "./stream-types";
import { logUsage, tokenCount } from "./usage";

export type { RoutingChoice } from "./models";

export interface RouterTimeouts {
  /** Max wait for the first piece of the reply. Free tiers sometimes queue. */
  firstChunkMs: number;
  /** Max silence between pieces once the reply has started. */
  chunkMs: number;
  /** Hard limit for one provider attempt. */
  totalMs: number;
}

export const DEFAULT_TIMEOUTS: RouterTimeouts = {
  firstChunkMs: 30_000,
  chunkMs: 30_000,
  totalMs: 150_000,
};

/** One provider's part of a reply, handed to hooks.onSegmentEnd for saving. */
export interface SegmentResult {
  /** null only for the "no provider could answer" error segment in Auto mode. */
  providerId: RouteId | null;
  modelId: string | null;
  text: string;
  status: SegmentStatus;
  promptTokens: number | null;
  completionTokens: number | null;
  /** Saved id of the interrupted segment this one continues, if any. */
  continuesMessageId: string | null;
  metadata: AssistantMessageMetadata;
}

export interface RouterHooks {
  /** Save a segment; return its database id so later segments can link to it. */
  onSegmentEnd?: (segment: SegmentResult) => Promise<{ messageId: string | null } | void>;
}

export interface RouterRequest {
  userId: string;
  conversationId: string | null;
  projectId: string | null;
  system: string;
  messages: ModelMessage[];
  tools?: ToolSet;
  maxSteps?: number;
  routing: RoutingChoice;
  abortSignal?: AbortSignal;
  hooks?: RouterHooks;
  prelude?: GaiaChunk[];
  maxOutputTokens?: number;
  timeouts?: Partial<RouterTimeouts>;
  db?: GaiaSupabaseClient;
}

export interface RouterOutcome {
  status: FallbackOutcome["status"];
  text: string;
  finishedBy: PlannedAttempt | null;
  failures: { providerId: RouteId; modelId: string; kind: FailureKind; message: string }[];
  savedMessageIds: string[];
}

export interface RouterStream {
  stream: ReadableStream<GaiaChunk>;
  outcome: Promise<RouterOutcome>;
  toResponse: (init?: { headers?: Record<string, string> }) => Response;
}

/** Extra facts about an attempt that the fallback loop doesn't need. */
interface AttemptExtras {
  segment: number | null;
  latencyMs: number;
  usage: { promptTokens: number | null; completionTokens: number | null };
}

/** Custom APIs take their place in the user's order next to the built-in providers. */
function withCustoms(preferences: ProviderPreference[], routes: LoadedRoutes): ProviderPreference[] {
  return [
    ...preferences,
    ...routes.customs.map((c) => ({ providerId: c.routeId, priority: c.priority, isEnabled: c.isEnabled, preferredModel: c.modelId })),
  ];
}

const labelsOf = (routes: LoadedRoutes) => Object.fromEntries(routes.customs.map((c) => [c.routeId, c.name]));

const secretsOf = (routes: LoadedRoutes) =>
  [...Object.values(routes.keys), ...routes.customs.map((c) => c.apiKey)].filter((k): k is string => Boolean(k));

/** Usage rows share one catalogue id for all custom APIs, plus which one it was. */
function usageRoute(route: RouteId) {
  const apiId = customApiIdOf(route);
  return { provider_id: catalogueIdOf(route), ...(apiId ? { custom_provider_id: apiId } : {}) };
}

function providerName(id: RouteId): string {
  if (isCustomRoute(id)) return "Custom API";
  return PROVIDERS.find((p) => p.id === id)?.name ?? id;
}

/** "Groq (Llama 3.3 70B)" */
export function describeModel(ref: { providerId: RouteId; modelId: string; label?: string }): string {
  return `${ref.label ?? providerName(ref.providerId)} (${modelLabel(ref.providerId, ref.modelId)})`;
}

function noProvidersMessage(routing: RoutingChoice, plan: AttemptPlan): string {
  if (routing.mode === "manual") {
    const info = PROVIDERS.find((p) => p.id === routing.providerId);
    return `${info?.name ?? routing.providerId} has no API key. Paste one in Model manager, or switch the model selector to Auto.`;
  }
  const allOff = plan.skipped.length > 0 && plan.skipped.every((s) => s.reason === "disabled");
  if (allOff) return "Every provider is switched off. Turn at least one on in Model manager.";
  return "No AI provider is ready. Paste at least one API key in Model manager.";
}

function sumUsage(
  total: { promptTokens: number | null; completionTokens: number | null },
  usage: LanguageModelUsage | undefined,
) {
  const add = (a: number | null, b: number | undefined) => {
    const n = tokenCount(b);
    return n === null ? a : (a ?? 0) + n;
  };
  return {
    promptTokens: add(total.promptTokens, usage?.inputTokens),
    completionTokens: add(total.completionTokens, usage?.outputTokens),
  };
}

/** Combine several abort signals into one (AbortSignal.any where available). */
function anySignal(signals: (AbortSignal | undefined)[]): AbortSignal {
  const list = signals.filter((s): s is AbortSignal => Boolean(s));
  return AbortSignal.any(list);
}

export function streamWithFallback(request: RouterRequest): RouterStream {
  // Create the database client now, while we are still inside the request
  // (it reads the session cookie), not later inside the stream.
  const dbPromise = request.db ? Promise.resolve(request.db) : createSupabaseServerClient();
  const timeouts: RouterTimeouts = { ...DEFAULT_TIMEOUTS, ...request.timeouts };
  const maxSteps = request.maxSteps ?? (request.tools ? 8 : 1);

  let resolveOutcome: (value: RouterOutcome) => void = () => {};
  const outcome = new Promise<RouterOutcome>((resolve) => {
    resolveOutcome = resolve;
  });

  const stream = createUIMessageStream<GaiaUIMessage>({
    onError: (error) => classifyError(error).userMessage,
    execute: async ({ writer }) => {
      const write = (chunk: GaiaChunk) => writer.write(chunk);
      const savedMessageIds: string[] = [];
      try {
        write({ type: "start" });
        for (const chunk of request.prelude ?? []) write(chunk);

        const db = await dbPromise;
        // The user's saved keys first, then the server's .env keys, plus their custom APIs.
        const routes = await loadRoutes(db);
        const preferences =
          request.routing.mode === "auto"
            ? await loadProviderPreferences(db).catch((error: unknown) => {
                // Missing settings must not block chatting: use the default order.
                console.error("[gaia] provider settings:", error);
                return [];
              })
            : [];
        const plan = buildAttemptPlan({
          routing: request.routing,
          preferences: withCustoms(preferences, routes),
          hasKey: usableRoutes(routes),
    labels: labelsOf(routes),
          isCoolingDown: (id) => providerHealth.isCoolingDown(id),
        });

        const saveSegment = async (segment: SegmentResult): Promise<string | null> => {
          try {
            const saved = await request.hooks?.onSegmentEnd?.(segment);
            const id = saved?.messageId ?? null;
            if (id) savedMessageIds.push(id);
            return id;
          } catch (error) {
            console.error("[gaia] could not save the reply:", error);
            return null;
          }
        };

        if (plan.attempts.length === 0) {
          const message = noProvidersMessage(request.routing, plan);
          write({ type: "data-gaia-error", data: { message, kind: "no_providers", details: [] } });
          await saveSegment(errorSegment(request, message, "no_providers", [], null));
          write({ type: "finish" });
          resolveOutcome({ status: "failed", text: "", finishedBy: null, failures: [], savedMessageIds });
          return;
        }

        // ---- state shared across attempts ------------------------------
        let segmentCounter = -1;
        let attemptCounter = 0;
        let lastInterruptedId: string | null = null;
        let pendingSwitches: SwitchNotice[] = [];
        const extras = new WeakMap<AttemptResult, AttemptExtras>();

        const run = async (attempt: PlannedAttempt, context: AttemptContext): Promise<AttemptResult> => {
          const attemptId = ++attemptCounter;
          const startedAt = Date.now();
          const pid = (id: string) => `a${attemptId}-${id}`;

          // Timers: our own, so a timeout is told apart from the user's Stop.
          const timer = new AbortController();
          let timedOut = false;
          let idleHandle: ReturnType<typeof setTimeout> | undefined;
          const fire = () => {
            timedOut = true;
            timer.abort();
          };
          const arm = (ms: number) => {
            clearTimeout(idleHandle);
            idleHandle = setTimeout(fire, ms);
          };
          arm(timeouts.firstChunkMs);
          const totalHandle = setTimeout(fire, timeouts.totalMs);
          const signal = anySignal([timer.signal, request.abortSignal]);

          const deduper = new ContinuationDeduper(context.partialText);
          let text = "";
          let stepText = "";
          let producedOutput = false;
          let error: unknown;
          let finishReason: FinishReason | undefined;
          let totalUsage: LanguageModelUsage | undefined;
          let stepUsage = { promptTokens: null as number | null, completionTokens: null as number | null };
          const responseMessages: ModelMessage[] = [];
          const openText = new Set<string>();
          const openReasoning = new Set<string>();
          let stepOpen = false;

          // Structural chunks (step/text starts) wait until real content
          // arrives, so a provider that fails instantly leaves no trace.
          let segment: number | null = null;
          let pending: GaiaChunk[] = [];
          const openSegment = () => {
            if (segment !== null) return;
            segment = ++segmentCounter;
            write({
              type: "data-gaia-segment",
              data: {
                segment,
                providerId: attempt.providerId,
                modelId: attempt.modelId,
                label: attempt.label,
                continuation: context.partialText.length > 0,
              },
            });
            for (const chunk of pending) write(chunk);
            pending = [];
          };
          const emit = (chunk: GaiaChunk, structural = false) => {
            if (segment === null && structural) {
              pending.push(chunk);
              return;
            }
            openSegment();
            write(chunk);
          };
          const emitText = (id: string, delta: string) => {
            if (!delta) return;
            text += delta;
            stepText += delta;
            producedOutput = true;
            emit({ type: "text-delta", id: pid(id), delta });
          };

          const messages: ModelMessage[] = [...request.messages, ...context.carriedMessages];
          if (context.tailText) {
            messages.push({ role: "assistant", content: context.tailText });
            messages.push({ role: "user", content: CONTINUE_PROMPT });
          }

          try {
            const result = streamText({
              model: getLanguageModel(attempt.providerId, attempt.modelId, routes),
              instructions: request.system,
              messages,
              tools: request.tools,
              stopWhen: isStepCount(maxSteps),
              maxOutputTokens: request.maxOutputTokens,
              // Retries are the router's job (it also switches providers).
              maxRetries: 0,
              abortSignal: signal,
              onStepEnd: (step) => {
                responseMessages.push(...step.response.messages);
              },
              // Tools may take a while; don't count that as the model being silent.
              onToolExecutionStart: () => clearTimeout(idleHandle),
              onToolExecutionEnd: () => arm(timeouts.chunkMs),
              // Errors arrive as stream parts below; this keeps them out of the console.
              onError: () => {},
            });

            for await (const part of result.stream) {
              if (part.type !== "start" && part.type !== "start-step" && part.type !== "ping" && part.type !== "raw") {
                arm(timeouts.chunkMs);
              }
              switch (part.type) {
                case "start":
                case "ping":
                case "raw":
                  break;
                case "start-step":
                  stepText = "";
                  stepOpen = true;
                  emit({ type: "start-step" }, true);
                  break;
                case "finish-step":
                  stepUsage = sumUsage(stepUsage, part.usage);
                  if (segment !== null && stepOpen) write({ type: "finish-step" });
                  else pending = pending.filter((c) => c.type !== "start-step");
                  stepOpen = false;
                  stepText = "";
                  break;
                case "text-start":
                  openText.add(part.id);
                  emit({ type: "text-start", id: pid(part.id) }, true);
                  break;
                case "text-delta":
                  emitText(part.id, deduper.push(part.text));
                  break;
                case "text-end":
                  emitText(part.id, deduper.flush());
                  openText.delete(part.id);
                  if (segment !== null) write({ type: "text-end", id: pid(part.id) });
                  else pending = pending.filter((c) => !(c.type === "text-start" && c.id === pid(part.id)));
                  break;
                case "reasoning-start":
                  openReasoning.add(part.id);
                  emit({ type: "reasoning-start", id: pid(part.id) }, true);
                  break;
                case "reasoning-delta":
                  emit({ type: "reasoning-delta", id: pid(part.id), delta: part.text });
                  break;
                case "reasoning-end":
                  openReasoning.delete(part.id);
                  if (segment !== null) write({ type: "reasoning-end", id: pid(part.id) });
                  break;
                case "finish":
                  finishReason = part.finishReason;
                  totalUsage = part.totalUsage;
                  break;
                case "error":
                  error = part.error;
                  break;
                case "abort":
                  break;
                default: {
                  if (part.type === "tool-call" || part.type === "tool-result" || part.type === "tool-error") {
                    producedOutput = true;
                  }
                  const chunk = toUIMessageChunk<ToolSet, GaiaUIMessage>(part, {
                    tools: request.tools,
                    sendStart: false,
                    sendFinish: false,
                    onError: (e) => classifyError(e).detail,
                  });
                  if (chunk) emit(chunk);
                }
              }
            }
          } catch (caught) {
            error ??= caught;
          } finally {
            clearTimeout(idleHandle);
            clearTimeout(totalHandle);
          }

          // Close anything left open so the stream stays well-formed.
          if (segment !== null) {
            for (const id of openText) write({ type: "text-end", id: pid(id) });
            for (const id of openReasoning) write({ type: "reasoning-end", id: pid(id) });
            if (stepOpen) write({ type: "finish-step" });
          }

          const aborted = request.abortSignal?.aborted === true;
          if (timedOut && !error) error = new Error("The provider timed out.");
          const refused = !error && !aborted && finishReason === "content-filter" && text.trim() === "";
          let ok = !error && !aborted && !timedOut && !refused;
          if (ok && !producedOutput && text === "" && context.partialText === "") {
            // Some free models occasionally return nothing at all.
            ok = false;
            error = new Error("The provider returned an empty reply.");
          }

          const result: AttemptResult = {
            ok,
            aborted,
            refused,
            timedOut,
            error,
            text,
            unfinishedStepText: stepText,
            responseMessages,
            producedOutput,
          };
          extras.set(result, {
            segment,
            latencyMs: Date.now() - startedAt,
            usage: totalUsage ? sumUsage({ promptTokens: null, completionTokens: null }, totalUsage) : stepUsage,
          });
          return result;
        };

        const onAttemptEnd = async (attempt: PlannedAttempt, result: AttemptResult, end: AttemptEndStatus) => {
          const extra = extras.get(result);
          const failure = "failure" in end ? end.failure : null;
          const shouldSave = extra?.segment !== null || end.status === "success";
          let messageId: string | null = null;

          if (shouldSave) {
            const status: SegmentStatus = end.status === "interrupted" ? "interrupted" : "complete";
            const metadata: AssistantMessageMetadata = { routing: request.routing.mode };
            if (attempt.label) metadata.label = attempt.label;
            if (pendingSwitches.length > 0) metadata.switches = pendingSwitches;
            if (end.status === "aborted") metadata.stopped = true;
            if (failure) metadata.failure = { kind: failure.kind, message: failure.userMessage };
            messageId = await saveSegment({
              providerId: attempt.providerId,
              modelId: attempt.modelId,
              text: result.text,
              status,
              promptTokens: extra?.usage.promptTokens ?? null,
              completionTokens: extra?.usage.completionTokens ?? null,
              continuesMessageId: lastInterruptedId,
              metadata,
            });
            pendingSwitches = [];
            if (status === "interrupted") lastInterruptedId = messageId ?? lastInterruptedId;
            if (extra?.segment !== null && extra?.segment !== undefined) {
              write({
                type: "data-gaia-segment-end",
                data: {
                  segment: extra.segment,
                  providerId: attempt.providerId,
                  modelId: attempt.modelId,
                  status,
                  messageId,
                  stopped: end.status === "aborted",
                },
              });
            }
          }

          await logUsage(db, {
            conversation_id: request.conversationId,
            message_id: messageId,
            ...usageRoute(attempt.providerId),
            model: attempt.modelId,
            status:
              end.status === "success"
                ? "success"
                : end.status === "aborted"
                  ? "aborted"
                  : end.status === "refused"
                    ? "refused"
                    : end.status === "interrupted"
                      ? "interrupted"
                      : end.failure.kind,
            prompt_tokens: extra?.usage.promptTokens ?? null,
            completion_tokens: extra?.usage.completionTokens ?? null,
            latency_ms: extra?.latencyMs ?? null,
            http_status: failure?.httpStatus ?? null,
            error_message: failure ? `${failure.kind}: ${failure.detail}` : null,
          });
        };

        const result = await runWithFallback({
          plan: plan.attempts,
          run,
          health: providerHealth,
          secrets: secretsOf(routes),
          signal: request.abortSignal,
          callbacks: {
            onAttemptStart: (attempt, info) =>
              write({
                type: "data-gaia-status",
                transient: true,
                data: {
                  phase: info.retry > 0 ? "retrying" : "trying",
                  providerId: attempt.providerId,
                  modelId: attempt.modelId,
                  label: attempt.label,
                  attempt: info.retry,
                },
              }),
            onRetryWait: (attempt) =>
              write({
                type: "data-gaia-status",
                transient: true,
                data: { phase: "waiting", providerId: attempt.providerId, modelId: attempt.modelId, label: attempt.label, attempt: 0 },
              }),
            onAttemptEnd,
            onSwitch: (notice) => {
              pendingSwitches.push(notice);
              write({ type: "data-gaia-switch", data: notice });
            },
          },
        });

        const failures = result.failures.map(({ attempt, failure }) => ({
          providerId: attempt.providerId,
          modelId: attempt.modelId,
          kind: failure.kind,
          message: failure.userMessage,
        }));

        if (result.status === "failed" || (result.status === "refused" && result.text.trim() === "")) {
          const details = result.failures.map(
            ({ attempt, failure }) => `${describeModel(attempt)}: ${failure.userMessage}`,
          );
          const last = result.failures.at(-1)?.failure ?? null;
          const message = failureMessage(request.routing, result.status, last, result.text.length > 0);
          const kind = result.status === "refused" ? "refused" : (last?.kind ?? "provider_error");
          write({ type: "data-gaia-error", data: { message, kind, details } });
          await saveSegment(errorSegment(request, message, kind, details, lastInterruptedId, pendingSwitches));
        }

        write({ type: "finish" });
        resolveOutcome({
          status: result.status,
          text: result.text,
          finishedBy: result.finishedBy,
          failures,
          savedMessageIds,
        });
      } catch (error) {
        // Something unexpected (database down, a bug). Tell the user plainly.
        console.error("[gaia] router failed:", error);
        const failure = classifyError(error);
        write({
          type: "data-gaia-error",
          data: { message: `Gaia could not finish this reply: ${failure.userMessage}`, kind: failure.kind, details: [] },
        });
        write({ type: "finish" });
        resolveOutcome({ status: "failed", text: "", finishedBy: null, failures: [], savedMessageIds });
      }
    },
  });

  return {
    stream,
    outcome,
    toResponse: (init) => createUIMessageStreamResponse({ stream, headers: init?.headers }),
  };
}

function failureMessage(
  routing: RoutingChoice,
  status: FallbackOutcome["status"],
  last: ClassifiedError | null,
  hadText: boolean,
): string {
  if (status === "refused") return "The model declined to answer this request. Try rephrasing it.";
  const reason = last ? last.userMessage : "No provider answered.";
  if (routing.mode === "manual") {
    return `${describeModel(routing)} could not answer: ${reason} Manual mode never switches models; choose Auto in the model selector to let Gaia fall back to other providers.`;
  }
  if (last?.kind === "invalid_request") {
    return `The providers could not accept this request: ${reason} Try a shorter message or start a new chat.`;
  }
  return hadText
    ? `The reply was cut off and no other provider could continue it. ${reason} Try again in a minute.`
    : `None of your providers could answer right now. ${reason} Try again in a minute, or add another provider key in Model manager.`;
}

function errorSegment(
  request: RouterRequest,
  message: string,
  kind: FailureKind | "no_providers",
  details: string[],
  continuesMessageId: string | null,
  switches: SwitchNotice[] = [],
): SegmentResult {
  return {
    providerId: request.routing.mode === "manual" ? request.routing.providerId : null,
    modelId: request.routing.mode === "manual" ? request.routing.modelId : null,
    text: "",
    status: "error",
    promptTokens: null,
    completionTokens: null,
    continuesMessageId,
    metadata: {
      routing: request.routing.mode,
      failure: { kind, message, details },
      ...(switches.length > 0 ? { switches } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Non-streaming helper for background jobs (summaries, memory notes) and the
// "Test connection" button. Same plan, health and logging as the chat.
// ---------------------------------------------------------------------------

export interface GenerateRequest {
  db: GaiaSupabaseClient;
  conversationId: string | null;
  system: string;
  prompt: string;
  /** "cheap" uses small models in the cheap order; "chat" the user's order. */
  purpose?: "chat" | "cheap";
  routing?: RoutingChoice;
  maxOutputTokens?: number;
  timeoutMs?: number;
  abortSignal?: AbortSignal;
  /** Keys and custom APIs to use; loaded from the database if omitted. */
  routes?: LoadedRoutes;
  /** Connection test: one request, no retry, and any accepted answer counts. */
  isTest?: boolean;
  onFailure?: (failure: ClassifiedError) => void;
}

export interface GenerateResult {
  text: string;
  providerId: RouteId;
  modelId: string;
}

export async function generateWithFallback(request: GenerateRequest): Promise<GenerateResult | null> {
  const routing = request.routing ?? { mode: "auto" };
  const preferences =
    routing.mode === "auto" ? await loadProviderPreferences(request.db).catch(() => []) : [];
  const routes = request.routes ?? (await loadRoutes(request.db));
  const plan = buildAttemptPlan({
    routing,
    preferences: withCustoms(preferences, routes),
    hasKey: usableRoutes(routes),
    labels: labelsOf(routes),
    isCoolingDown: (id) => providerHealth.isCoolingDown(id),
    purpose: request.purpose ?? "cheap",
  });
  if (plan.attempts.length === 0) return null;

  const timing = new WeakMap<AttemptResult, { latencyMs: number; usage: LanguageModelUsage | undefined }>();

  const outcome = await runWithFallback({
    plan: plan.attempts,
    health: providerHealth,
          secrets: secretsOf(routes),
    signal: request.abortSignal,
    ...(request.isTest ? { maxRetriesPerProvider: 0 } : {}),
    run: async (attempt) => {
      const startedAt = Date.now();
      const timeout = AbortSignal.timeout(request.timeoutMs ?? 60_000);
      try {
        const result = await generateText({
          model: getLanguageModel(attempt.providerId, attempt.modelId, routes, request.isTest ? "test" : "chat"),
          instructions: request.system,
          prompt: request.prompt,
          maxOutputTokens: request.maxOutputTokens ?? 800,
          maxRetries: 0,
          abortSignal: anySignal([timeout, request.abortSignal]),
        });
        const text = result.text.trim();
        const res: AttemptResult = {
          // Reasoning models can spend a test's few tokens thinking: still a working key.
          ok: text.length > 0 || request.isTest === true,
          aborted: false,
          refused: result.finishReason === "content-filter" && !text,
          timedOut: false,
          error: text ? undefined : new Error("The provider returned an empty reply."),
          text,
          unfinishedStepText: "",
          responseMessages: [],
          producedOutput: false,
        };
        timing.set(res, { latencyMs: Date.now() - startedAt, usage: result.usage });
        return res;
      } catch (error) {
        const res: AttemptResult = {
          ok: false,
          aborted: request.abortSignal?.aborted === true,
          refused: false,
          timedOut: timeout.aborted,
          error,
          text: "",
          unfinishedStepText: "",
          responseMessages: [],
          producedOutput: false,
        };
        timing.set(res, { latencyMs: Date.now() - startedAt, usage: undefined });
        return res;
      }
    },
    callbacks: {
      onAttemptEnd: async (attempt, result, end) => {
        const info = timing.get(result);
        const failure = "failure" in end ? end.failure : null;
        await logUsage(request.db, {
          conversation_id: request.conversationId,
          ...usageRoute(attempt.providerId),
          model: attempt.modelId,
          status:
            end.status === "success"
              ? "success"
              : end.status === "aborted"
                ? "aborted"
                : end.status === "refused"
                  ? "refused"
                  : end.status === "interrupted"
                    ? "interrupted"
                    : end.failure.kind,
          prompt_tokens: tokenCount(info?.usage?.inputTokens),
          completion_tokens: tokenCount(info?.usage?.outputTokens),
          latency_ms: info?.latencyMs ?? null,
          http_status: failure?.httpStatus ?? null,
          error_message: failure ? `${failure.kind}: ${failure.detail}` : null,
        });
      },
    },
  });

  if (outcome.status !== "complete" || !outcome.finishedBy) {
    const last = outcome.failures.at(-1);
    if (last) request.onFailure?.(last.failure);
    return null;
  }
  return { text: outcome.text, providerId: outcome.finishedBy.providerId, modelId: outcome.finishedBy.modelId };
}

/** One real, tiny request to one provider: is the key accepted and the model reachable? */
export async function testProviderConnection(
  db: GaiaSupabaseClient,
  providerId: RouteId,
  modelId: string,
): Promise<{ ok: boolean; message: string; latencyMs: number }> {
  const startedAt = Date.now();
  let reason: string | null = null;
  const result = await generateWithFallback({
    db,
    conversationId: null,
    system: "You are a connection test. Reply with the single word OK.",
    prompt: "Reply with OK.",
    routing: { mode: "manual", providerId, modelId },
    maxOutputTokens: 64,
    timeoutMs: 20_000,
    isTest: true,
    onFailure: (failure) => {
      reason = failure.userMessage;
    },
  }).catch((error: unknown) => {
    console.error("[gaia] connection test:", classifyError(error).detail);
    return null;
  });
  const latencyMs = Date.now() - startedAt;
  return result
    ? { ok: true, message: `Working, answered in ${(latencyMs / 1000).toFixed(1)} s.`, latencyMs }
    : { ok: false, message: reason ?? "Check the key, the address and the model ID.", latencyMs };
}
