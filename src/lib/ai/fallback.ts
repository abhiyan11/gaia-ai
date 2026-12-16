/**
 * The fallback loop
 * -----------------
 * Walks the attempt plan: run a provider, and on failure decide between
 * "try the same provider again", "move to the next provider" and "stop".
 * It knows nothing about HTTP or the AI SDK: the actual call is passed in
 * as `run`, which is what lets the unit tests drive it with fake providers.
 *
 * Rules:
 * - Temporary errors (5xx, network, timeout) before any text: retry the
 *   same provider up to `maxRetriesPerProvider` times with backoff.
 * - Failure after text was written: never retry the same provider (the
 *   text would be written twice); continue on the next provider instead.
 * - Rate limit / bad key: move on, and rest that provider (cooldown).
 * - Invalid request (400): another provider may accept it, but after
 *   `maxInvalidRequests` such failures the request itself is the problem,
 *   so stop instead of walking the whole list.
 * - Safety refusal or user stop: stop. Never shop a refused request around.
 */

import type { ModelMessage } from "ai";

import { classifyError, type ClassifiedError } from "./errors";
import { backoffDelay, type ProviderHealth } from "./health";
import type { PlannedAttempt } from "./plan";
import type { SwitchNotice } from "./stream-types";

export interface AttemptContext {
  /** All reply text written so far by earlier providers (for de-duplication). */
  partialText: string;
  /** Text of the step that was cut off; the next provider continues it. */
  tailText: string;
  /** Messages from tool steps that earlier providers completed. */
  carriedMessages: ModelMessage[];
  /** 0 for the first try on this provider, 1 for the first retry… */
  retry: number;
}

export interface AttemptResult {
  /** Finished normally. */
  ok: boolean;
  /** The user stopped it. */
  aborted: boolean;
  /** Finished, but the model's safety filter blocked the answer. */
  refused: boolean;
  /** The router's timer cut it off. */
  timedOut: boolean;
  error?: unknown;
  /** Text this attempt showed the user (already de-duplicated). */
  text: string;
  /** Text of the unfinished step when it failed. */
  unfinishedStepText: string;
  /** Messages of the tool steps it completed. */
  responseMessages: ModelMessage[];
  /** It wrote text or ran tools before ending. */
  producedOutput: boolean;
}

export type AttemptEndStatus =
  | { status: "success" }
  | { status: "aborted" }
  | { status: "refused"; failure: ClassifiedError | null }
  | { status: "interrupted"; failure: ClassifiedError }
  | { status: "failed"; failure: ClassifiedError };

export interface FallbackCallbacks {
  onAttemptStart?: (attempt: PlannedAttempt, info: { retry: number; continuation: boolean }) => void;
  onAttemptEnd?: (attempt: PlannedAttempt, result: AttemptResult, end: AttemptEndStatus) => Promise<void> | void;
  onRetryWait?: (attempt: PlannedAttempt, delayMs: number) => void;
  onSwitch?: (notice: SwitchNotice) => void;
}

export interface FallbackOptions {
  plan: PlannedAttempt[];
  run: (attempt: PlannedAttempt, context: AttemptContext) => Promise<AttemptResult>;
  health: ProviderHealth;
  callbacks?: FallbackCallbacks;
  signal?: AbortSignal;
  maxRetriesPerProvider?: number;
  maxInvalidRequests?: number;
  /** API keys in use: removed from error text in case a provider repeats them. */
  secrets?: string[];
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  random?: () => number;
}

export type FallbackStatus = "complete" | "stopped" | "refused" | "failed";

export interface FallbackOutcome {
  status: FallbackStatus;
  /** Every failure on the way, in order. */
  failures: { attempt: PlannedAttempt; failure: ClassifiedError }[];
  /** The model that finished (or was stopped), if any. */
  finishedBy: PlannedAttempt | null;
  /** Full reply text across all providers. */
  text: string;
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}

export async function runWithFallback(options: FallbackOptions): Promise<FallbackOutcome> {
  const {
    plan,
    run,
    health,
    callbacks = {},
    signal,
    maxRetriesPerProvider = 1,
    maxInvalidRequests = 2,
    sleep = abortableSleep,
    random = Math.random,
  } = options;

  const failures: FallbackOutcome["failures"] = [];
  let partialText = "";
  let tailText = "";
  const carriedMessages: ModelMessage[] = [];
  let invalidRequests = 0;

  const outcome = (status: FallbackStatus, finishedBy: PlannedAttempt | null, extra = ""): FallbackOutcome => ({
    status,
    failures,
    finishedBy,
    text: partialText + extra,
  });

  for (let index = 0; index < plan.length; index++) {
    const attempt = plan[index];
    let lastFailure: ClassifiedError | null = null;
    let wroteText = false;

    for (let retry = 0; ; retry++) {
      if (signal?.aborted) return outcome("stopped", null);

      callbacks.onAttemptStart?.(attempt, { retry, continuation: partialText.length > 0 });
      const result = await run(attempt, {
        partialText,
        tailText,
        carriedMessages: [...carriedMessages],
        retry,
      });

      if (result.aborted || signal?.aborted) {
        await callbacks.onAttemptEnd?.(attempt, result, { status: "aborted" });
        return outcome("stopped", attempt, result.text);
      }

      if (result.ok) {
        health.recordSuccess(attempt.providerId);
        await callbacks.onAttemptEnd?.(attempt, result, { status: "success" });
        return outcome("complete", attempt, result.text);
      }

      if (result.refused) {
        await callbacks.onAttemptEnd?.(attempt, result, { status: "refused", failure: null });
        return outcome("refused", attempt, result.text);
      }

      const failure = classifyError(result.error, { timedOut: result.timedOut, secrets: options.secrets });
      failures.push({ attempt, failure });

      if (failure.kind === "refused") {
        await callbacks.onAttemptEnd?.(attempt, result, { status: "refused", failure });
        return outcome("refused", attempt, result.text);
      }
      if (failure.kind === "aborted") {
        await callbacks.onAttemptEnd?.(attempt, result, { status: "aborted" });
        return outcome("stopped", attempt, result.text);
      }

      if (result.producedOutput) {
        // Keep what was written; the next provider carries on from here.
        await callbacks.onAttemptEnd?.(attempt, result, { status: "interrupted", failure });
        if (result.responseMessages.length > 0) {
          if (tailText) {
            carriedMessages.push({ role: "assistant", content: tailText });
            carriedMessages.push({ role: "user", content: "Continue." });
          }
          carriedMessages.push(...result.responseMessages);
          tailText = result.unfinishedStepText;
        } else {
          tailText += result.unfinishedStepText;
        }
        partialText += result.text;
        wroteText = result.text.length > 0;
        health.recordFailure(attempt.providerId, failure);
        lastFailure = failure;
        break;
      }

      await callbacks.onAttemptEnd?.(attempt, result, { status: "failed", failure });

      if (failure.retrySameProvider && retry < maxRetriesPerProvider) {
        const delay = backoffDelay(retry, random);
        callbacks.onRetryWait?.(attempt, delay);
        await sleep(delay, signal);
        continue;
      }

      health.recordFailure(attempt.providerId, failure);
      lastFailure = failure;
      break;
    }

    if (!lastFailure || !lastFailure.fallback) return outcome("failed", null);
    if (lastFailure.kind === "invalid_request" && !lastFailure.modelRetired && ++invalidRequests >= maxInvalidRequests) {
      return outcome("failed", null);
    }

    const next = plan[index + 1];
    if (!next) break;
    callbacks.onSwitch?.({
      from: attempt,
      to: next,
      reason: lastFailure.kind,
      afterPartialText: wroteText,
    });
  }

  return outcome("failed", null);
}
