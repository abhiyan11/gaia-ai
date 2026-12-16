/**
 * Error classification
 * --------------------
 * Every provider fails in its own way. This file turns any error into one
 * of a few kinds, and each kind decides what the router does next:
 *
 * | kind            | example                     | retry same? | try next provider? |
 * | --------------- | --------------------------- | ----------- | ------------------ |
 * | rate_limited    | HTTP 429, 402 quota used up | no          | yes (+ cooldown)   |
 * | provider_error  | HTTP 500/502/503, network   | yes, once   | yes                |
 * | timeout         | no answer in time           | yes, once   | yes                |
 * | auth_error      | HTTP 401/403, bad key       | no          | yes (+ long cooldown) |
 * | invalid_request | HTTP 400/404/413/422        | no          | limited (see router) |
 * | refused         | safety / content filter     | no          | no                 |
 * | aborted         | the user pressed Stop       | no          | no                 |
 *
 * Pure functions only (no network), so they are unit tested.
 */

import type { UsageStatus } from "@/lib/database.types";

export type FailureKind = Exclude<UsageStatus, "success" | "interrupted">;

export interface ClassifiedError {
  kind: FailureKind;
  /** The provider says it no longer has this model (404 or matching text). Never stops the fallback chain. */
  modelRetired?: boolean;
  /** HTTP status if the provider sent one. */
  httpStatus: number | null;
  /** Worth trying the same provider again after a short wait. */
  retrySameProvider: boolean;
  /** Worth trying the next provider. */
  fallback: boolean;
  /** How long to rest this provider before using it again (null: no rest). */
  cooldownMs: number | null;
  /** Plain-English explanation for the user. */
  userMessage: string;
  /** Short technical detail for logs and the usage table. Never contains keys. */
  detail: string;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** Cooldowns. Rate limits reset quickly; a wrong key needs the user to fix it. */
export const COOLDOWNS = {
  rateLimitDefault: 60 * SECOND,
  rateLimitMax: 10 * MINUTE,
  quotaExhausted: 10 * MINUTE,
  authError: 15 * MINUTE,
} as const;

/** Read a field from an unknown object without trusting its shape. */
function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}

/** Errors are often wrapped (RetryError.lastError, error.cause). Unwrap to the useful one. */
function unwrap(error: unknown): unknown {
  let current = error;
  for (let depth = 0; depth < 5; depth++) {
    const last = field(current, "lastError");
    if (last !== undefined && field(current, "statusCode") === undefined) {
      current = last;
      continue;
    }
    break;
  }
  return current;
}

function statusOf(error: unknown): number | null {
  for (let current = error, depth = 0; current && depth < 4; depth++) {
    const status = field(current, "statusCode") ?? field(current, "status");
    if (typeof status === "number" && status >= 100 && status < 600) return status;
    current = field(current, "cause");
  }
  return null;
}

function messageOf(error: unknown): string {
  if (typeof error === "string") return error;
  const parts: string[] = [];
  for (let current = error, depth = 0; current && depth < 4; depth++) {
    const message = field(current, "message");
    if (typeof message === "string" && message) parts.push(message);
    const body = field(current, "responseBody");
    if (typeof body === "string" && body) parts.push(body.slice(0, 500));
    current = field(current, "cause");
  }
  return parts.join(" | ") || "Unknown error";
}

function nameOf(error: unknown): string {
  const name = field(error, "name");
  return typeof name === "string" ? name : "";
}

/**
 * Remove anything that looks like an API key before a message is stored or
 * shown. Providers rarely echo keys, but a log must never leak one.
 */
export function redactSecrets(text: string): string {
  return text
    .replace(/\b(nvapi-|gsk_|sk-or-v1-|sk-or-|sk-|AIza)[A-Za-z0-9_\-]{8,}/g, "$1[redacted]")
    .replace(/(Bearer\s+)[A-Za-z0-9._\-]{8,}/gi, "$1[redacted]");
}

/** Seconds from a Retry-After header (number of seconds or an HTTP date). */
export function parseRetryAfter(headers: unknown, now = Date.now()): number | null {
  if (typeof headers !== "object" || headers === null) return null;
  const entries = Object.entries(headers as Record<string, unknown>);
  const raw = entries.find(([k]) => k.toLowerCase() === "retry-after")?.[1];
  if (typeof raw !== "string" || !raw.trim()) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * SECOND;
  const date = Date.parse(raw);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

function headersOf(error: unknown): unknown {
  for (let current = error, depth = 0; current && depth < 4; depth++) {
    const headers = field(current, "responseHeaders");
    if (headers) return headers;
    current = field(current, "cause");
  }
  return null;
}

const RATE_LIMIT_TEXT = /rate.?limit|too many requests|quota|resource.?exhausted|tokens per (minute|day)|requests per (minute|day)/i;
const TIMEOUT_TEXT = /timed? ?out|timeout|deadline exceeded|ETIMEDOUT/i;
const NETWORK_TEXT = /fetch failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up|network|overloaded|unavailable|bad gateway/i;
const AUTH_TEXT = /invalid api key|api key not valid|unauthorized|authentication|permission denied|forbidden|invalid_api_key/i;
const MODEL_GONE_TEXT = /model[^.]{0,60}(not found|does not exist|no longer|decommissioned|retired|not available)/i;
const SAFETY_TEXT = /safety|content.?filter|blocked due to|prohibited content|responsible ai/i;

export interface ClassifyOptions {
  /** The router's own timer fired. */
  timedOut?: boolean;
  /** The user's stop button (or a closed tab) aborted the request. */
  aborted?: boolean;
  now?: number;
  /** Keys in use: cut out of the error text in case a provider repeats them. */
  secrets?: string[];
}

export function classifyError(rawError: unknown, options: ClassifyOptions = {}): ClassifiedError {
  const error = unwrap(rawError);
  const httpStatus = statusOf(error);
  const message = messageOf(error);
  const name = nameOf(error);
  // Custom keys can look like anything, so remove the exact values before the pattern check.
  const withoutKeys = (options.secrets ?? []).filter(Boolean).reduce((text, key) => text.split(key).join("[redacted]"), message);
  const detail = redactSecrets(`${httpStatus ? `HTTP ${httpStatus}: ` : ""}${withoutKeys}`).slice(0, 300);

  const make = (
    kind: FailureKind,
    rest: Omit<ClassifiedError, "kind" | "httpStatus" | "detail">,
  ): ClassifiedError => ({ kind, httpStatus, detail, ...rest });

  // Our own signals come first: they are certain.
  if (options.aborted) {
    return make("aborted", {
      retrySameProvider: false,
      fallback: false,
      cooldownMs: null,
      userMessage: "Stopped.",
    });
  }
  if (options.timedOut || name === "TimeoutError") {
    return make("timeout", {
      retrySameProvider: true,
      fallback: true,
      cooldownMs: null,
      userMessage: "The provider took too long to answer.",
    });
  }
  if (name === "AbortError") {
    return make("aborted", {
      retrySameProvider: false,
      fallback: false,
      cooldownMs: null,
      userMessage: "Stopped.",
    });
  }

  if (name === "UnsafeAddressError") {
    // Refused by our own guard (see url-guard.ts): retrying cannot help.
    return make("provider_error", { retrySameProvider: false, fallback: true, cooldownMs: null, userMessage: message });
  }
  if (httpStatus !== null && httpStatus >= 300 && httpStatus < 400) {
    return make("provider_error", {
      retrySameProvider: false,
      fallback: true,
      cooldownMs: null,
      userMessage: "The address redirects somewhere else, and Gaia doesn't follow redirects. Enter the final address.",
    });
  }
  if (httpStatus === 429 || (httpStatus === null && RATE_LIMIT_TEXT.test(message))) {
    const retryAfter = parseRetryAfter(headersOf(error), options.now);
    return make("rate_limited", {
      retrySameProvider: false,
      fallback: true,
      cooldownMs: Math.min(retryAfter ?? COOLDOWNS.rateLimitDefault, COOLDOWNS.rateLimitMax),
      userMessage: "The provider's free limit was reached for now.",
    });
  }
  if (httpStatus === 402) {
    return make("rate_limited", {
      retrySameProvider: false,
      fallback: true,
      cooldownMs: COOLDOWNS.quotaExhausted,
      userMessage: "The provider says the free quota or credits are used up.",
    });
  }
  if (httpStatus === 401 || httpStatus === 403 || (httpStatus === null && AUTH_TEXT.test(message))) {
    return make("auth_error", {
      retrySameProvider: false,
      fallback: true,
      cooldownMs: COOLDOWNS.authError,
      userMessage: "The provider rejected the API key. Check the key in Model manager.",
    });
  }
  if (httpStatus === 408 || httpStatus === 504) {
    return make("timeout", {
      retrySameProvider: true,
      fallback: true,
      cooldownMs: null,
      userMessage: "The provider took too long to answer.",
    });
  }
  if (httpStatus !== null && httpStatus >= 500) {
    return make("provider_error", {
      retrySameProvider: true,
      fallback: true,
      cooldownMs: null,
      userMessage: "The provider had a temporary problem.",
    });
  }
  if (httpStatus !== null && httpStatus >= 400) {
    // A safety block sometimes arrives as a 400 with a telling message.
    if (SAFETY_TEXT.test(message)) {
      return make("refused", {
        retrySameProvider: false,
        fallback: false,
        cooldownMs: null,
        userMessage: "The model declined to answer this request for safety reasons.",
      });
    }
    const retired = httpStatus === 404 || MODEL_GONE_TEXT.test(message);
    return make("invalid_request", {
      retrySameProvider: false,
      fallback: true,
      cooldownMs: null,
      modelRetired: retired,
      userMessage: retired
        ? "This model isn't available from this provider. It may have been renamed or retired, or the model ID may be wrong. Choose another one in Model manager under \"Model for Auto\"."
        : "The provider could not accept this request (for example, it was too long for the model).",
    });
  }

  // No HTTP status: decide from the message text.
  if (SAFETY_TEXT.test(message)) {
    return make("refused", {
      retrySameProvider: false,
      fallback: false,
      cooldownMs: null,
      userMessage: "The model declined to answer this request for safety reasons.",
    });
  }
  if (TIMEOUT_TEXT.test(message)) {
    return make("timeout", {
      retrySameProvider: true,
      fallback: true,
      cooldownMs: null,
      userMessage: "The provider took too long to answer.",
    });
  }
  if (NETWORK_TEXT.test(message)) {
    return make("provider_error", {
      retrySameProvider: true,
      fallback: true,
      cooldownMs: null,
      userMessage: "Could not reach the provider.",
    });
  }

  // Unknown: don't hammer the same provider, but another one may work.
  return make("provider_error", {
    retrySameProvider: false,
    fallback: true,
    cooldownMs: null,
    userMessage: "The provider returned an unexpected error.",
  });
}

/** Short label for a failure kind, used in "Switched from X to Y" notices. */
export function failureLabel(kind: FailureKind): string {
  switch (kind) {
    case "rate_limited":
      return "rate limit";
    case "provider_error":
      return "provider error";
    case "timeout":
      return "timeout";
    case "auth_error":
      return "key rejected";
    case "invalid_request":
      return "request not accepted";
    case "refused":
      return "declined";
    case "aborted":
      return "stopped";
  }
}
