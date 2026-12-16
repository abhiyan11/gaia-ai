/**
 * Provider health
 * ---------------
 * Remembers which providers failed recently so the router can rest them
 * for a while ("cooldown") instead of failing on them again and again.
 *
 * It lives in server memory: it resets when the server restarts, and on
 * hosts that run several server copies (serverless) each copy has its own.
 * That is fine for its job, which is to avoid wasting time on a provider
 * that just failed. API keys are shared by all users of this server, so the
 * health is shared too.
 */

import type { ClassifiedError, FailureKind } from "./errors";
import type { RouteId } from "./routes";

export interface ProviderHealthState {
  consecutiveFailures: number;
  /** Epoch ms until which the provider rests (0: available). */
  cooldownUntil: number;
  lastFailureKind: FailureKind | null;
  lastFailureAt: number | null;
  lastSuccessAt: number | null;
}

/** Temporary failures rest the provider longer each time: 20s, 40s, 80s… up to 5 min. */
export const TEMPORARY_COOLDOWN_BASE_MS = 20_000;
export const TEMPORARY_COOLDOWN_MAX_MS = 5 * 60_000;

const EMPTY: ProviderHealthState = {
  consecutiveFailures: 0,
  cooldownUntil: 0,
  lastFailureKind: null,
  lastFailureAt: null,
  lastSuccessAt: null,
};

export class ProviderHealth {
  private states = new Map<RouteId, ProviderHealthState>();

  constructor(private readonly clock: () => number = Date.now) {}

  get(providerId: RouteId): ProviderHealthState {
    return this.states.get(providerId) ?? EMPTY;
  }

  isCoolingDown(providerId: RouteId): boolean {
    return this.get(providerId).cooldownUntil > this.clock();
  }

  /** Milliseconds of rest left (0 when available). */
  remainingCooldown(providerId: RouteId): number {
    return Math.max(0, this.get(providerId).cooldownUntil - this.clock());
  }

  recordSuccess(providerId: RouteId): void {
    this.states.set(providerId, { ...EMPTY, lastSuccessAt: this.clock() });
  }

  /**
   * Record a failed attempt (after its retries). Stops and refusals say
   * nothing about the provider's health, so they are ignored. A bad request
   * is about the request, not the provider, so it doesn't start a rest.
   */
  recordFailure(providerId: RouteId, failure: Pick<ClassifiedError, "kind" | "cooldownMs">): void {
    if (failure.kind === "aborted" || failure.kind === "refused") return;
    const now = this.clock();
    const previous = this.get(providerId);
    const consecutiveFailures = previous.consecutiveFailures + 1;

    let cooldownMs = failure.cooldownMs ?? 0;
    if (failure.kind === "provider_error" || failure.kind === "timeout") {
      cooldownMs = Math.min(
        TEMPORARY_COOLDOWN_BASE_MS * 2 ** (consecutiveFailures - 1),
        TEMPORARY_COOLDOWN_MAX_MS,
      );
    }
    if (failure.kind === "invalid_request") cooldownMs = 0;

    this.states.set(providerId, {
      consecutiveFailures,
      cooldownUntil: Math.max(previous.cooldownUntil, now + cooldownMs),
      lastFailureKind: failure.kind,
      lastFailureAt: now,
      lastSuccessAt: previous.lastSuccessAt,
    });
  }

  /** Clear everything (used by tests). */
  reset(): void {
    this.states.clear();
  }
}

/**
 * One shared instance per server process. Stored on globalThis so Next.js
 * hot reload in development doesn't create a fresh one on every edit.
 */
const globalForHealth = globalThis as unknown as { __gaiaProviderHealth?: ProviderHealth };
export const providerHealth: ProviderHealth =
  globalForHealth.__gaiaProviderHealth ?? (globalForHealth.__gaiaProviderHealth = new ProviderHealth());

/** Wait time before retrying the same provider: 0.6s, 1.2s… with a little jitter. */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const base = 600 * 2 ** attempt;
  return Math.round(base + base * 0.25 * random());
}
