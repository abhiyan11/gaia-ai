/**
 * Attempt plan
 * ------------
 * Decides which providers to try, in which order, with which model.
 * Pure code (no network, no database), so the ordering rules are unit tested.
 *
 * Auto mode:
 *   1. Start from the user's order (provider_settings.priority), or the
 *      default order NVIDIA → Groq → Gemini → OpenRouter.
 *   2. Drop providers the user switched off, and providers without a key.
 *   3. Move providers that are resting after recent failures to the end, so
 *      they are only tried when nothing else is left.
 * Manual mode: exactly the chosen model. No fallback.
 */

import { CHEAP_PROVIDER_ORDER, cheapModelFor, defaultModelFor, type RoutingChoice } from "./models";
import { PROVIDERS, type ProviderId } from "./providers";

export interface ProviderPreference {
  providerId: ProviderId;
  priority: number;
  isEnabled: boolean;
  preferredModel: string | null;
}

export interface PlannedAttempt {
  providerId: ProviderId;
  modelId: string;
}

export type SkipReason = "disabled" | "no_key";

export interface AttemptPlan {
  attempts: PlannedAttempt[];
  skipped: { providerId: ProviderId; reason: SkipReason }[];
  /** Providers kept but moved to the end because they are resting. */
  deferred: ProviderId[];
}

export interface PlanInput {
  routing: RoutingChoice;
  /** Rows from provider_settings (may be empty or partial). */
  preferences: ProviderPreference[];
  /** Which providers have an API key set on the server. */
  hasKey: Record<ProviderId, boolean>;
  /** True while a provider is resting after failures. */
  isCoolingDown?: (providerId: ProviderId) => boolean;
  /** "cheap" uses small models in CHEAP_PROVIDER_ORDER (summaries, memory). */
  purpose?: "chat" | "cheap";
}

/** The user's full order: saved preferences first, defaults for the rest. */
export function resolvePreferences(preferences: ProviderPreference[]): ProviderPreference[] {
  return PROVIDERS.map((provider) => {
    const saved = preferences.find((p) => p.providerId === provider.id);
    return (
      saved ?? {
        providerId: provider.id,
        priority: provider.defaultPriority,
        isEnabled: true,
        preferredModel: null,
      }
    );
  }).sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    // Same number: fall back to the default order so the result is stable.
    const da = PROVIDERS.find((p) => p.id === a.providerId)?.defaultPriority ?? 99;
    const db = PROVIDERS.find((p) => p.id === b.providerId)?.defaultPriority ?? 99;
    return da - db;
  });
}

export function buildAttemptPlan(input: PlanInput): AttemptPlan {
  const { routing, hasKey } = input;
  const isCoolingDown = input.isCoolingDown ?? (() => false);

  if (routing.mode === "manual") {
    // The user asked for this exact model. If it has no key the caller must
    // say so before streaming; the plan simply comes back empty.
    return hasKey[routing.providerId]
      ? { attempts: [{ providerId: routing.providerId, modelId: routing.modelId }], skipped: [], deferred: [] }
      : { attempts: [], skipped: [{ providerId: routing.providerId, reason: "no_key" }], deferred: [] };
  }

  let ordered = resolvePreferences(input.preferences);
  if (input.purpose === "cheap") {
    ordered = [...ordered].sort(
      (a, b) => CHEAP_PROVIDER_ORDER.indexOf(a.providerId) - CHEAP_PROVIDER_ORDER.indexOf(b.providerId),
    );
  }

  const skipped: AttemptPlan["skipped"] = [];
  const ready: PlannedAttempt[] = [];
  const resting: PlannedAttempt[] = [];

  for (const pref of ordered) {
    if (!pref.isEnabled) {
      skipped.push({ providerId: pref.providerId, reason: "disabled" });
      continue;
    }
    if (!hasKey[pref.providerId]) {
      skipped.push({ providerId: pref.providerId, reason: "no_key" });
      continue;
    }
    const modelId =
      input.purpose === "cheap"
        ? cheapModelFor(pref.providerId)
        : pref.preferredModel?.trim() || defaultModelFor(pref.providerId);
    const attempt = { providerId: pref.providerId, modelId };
    (isCoolingDown(pref.providerId) ? resting : ready).push(attempt);
  }

  return {
    attempts: [...ready, ...resting],
    skipped,
    deferred: resting.map((a) => a.providerId),
  };
}
