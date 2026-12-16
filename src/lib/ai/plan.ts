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
import { isCustomRoute, type RouteId } from "./routes";

export interface ProviderPreference {
  /** A built-in provider, or a custom API ("custom:<id>"). */
  providerId: RouteId;
  priority: number;
  isEnabled: boolean;
  /** For custom APIs: the model ID the user typed. */
  preferredModel: string | null;
}

export interface PlannedAttempt {
  providerId: RouteId;
  modelId: string;
  /** The name the user gave a custom API. */
  label?: string;
}

export type SkipReason = "disabled" | "no_key";

export interface AttemptPlan {
  attempts: PlannedAttempt[];
  skipped: { providerId: RouteId; reason: SkipReason }[];
  /** Routes kept but moved to the end because they are resting. */
  deferred: RouteId[];
}

export interface PlanInput {
  routing: RoutingChoice;
  /** Saved order and on/off for built-in providers and custom APIs (may be partial). */
  preferences: ProviderPreference[];
  /** Which routes can be used: a key is set, or (custom APIs) the API is configured. */
  hasKey: Record<string, boolean>;
  /** Names of custom APIs, by route. */
  labels?: Record<string, string>;
  /** True while a route is resting after failures. */
  isCoolingDown?: (providerId: RouteId) => boolean;
  /** "cheap" uses small models in CHEAP_PROVIDER_ORDER (summaries, memory). Custom APIs are not used for it. */
  purpose?: "chat" | "cheap";
}

/** The user's full order: saved preferences first, defaults for the rest. Custom APIs are kept as they are. */
export function resolvePreferences(preferences: ProviderPreference[]): ProviderPreference[] {
  const builtIn = PROVIDERS.map((provider) => {
    const saved = preferences.find((p) => p.providerId === provider.id);
    return (
      saved ?? {
        providerId: provider.id,
        priority: provider.defaultPriority,
        isEnabled: true,
        preferredModel: null,
      }
    );
  });
  const customs = preferences.filter((p) => isCustomRoute(p.providerId));
  return [...builtIn, ...customs].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    // Same number: built-ins first in their default order, so the result is stable.
    const da = PROVIDERS.find((p) => p.id === a.providerId)?.defaultPriority ?? 99;
    const db = PROVIDERS.find((p) => p.id === b.providerId)?.defaultPriority ?? 99;
    return da - db;
  });
}

export function buildAttemptPlan(input: PlanInput): AttemptPlan {
  const { routing, hasKey } = input;
  const isCoolingDown = input.isCoolingDown ?? (() => false);

  const withLabel = (providerId: RouteId, modelId: string): PlannedAttempt => {
    const label = input.labels?.[providerId];
    return label ? { providerId, modelId, label } : { providerId, modelId };
  };

  if (routing.mode === "manual") {
    // The user asked for this exact model. If it has no key the caller must
    // say so before streaming; the plan simply comes back empty.
    return hasKey[routing.providerId]
      ? { attempts: [withLabel(routing.providerId, routing.modelId)], skipped: [], deferred: [] }
      : { attempts: [], skipped: [{ providerId: routing.providerId, reason: "no_key" }], deferred: [] };
  }

  let ordered = resolvePreferences(input.preferences);
  if (input.purpose === "cheap") {
    // Background jobs use built-in providers only: their free tiers are the ones we know.
    ordered = ordered
      .filter((p) => !isCustomRoute(p.providerId))
      .sort((a, b) => CHEAP_PROVIDER_ORDER.indexOf(a.providerId as ProviderId) - CHEAP_PROVIDER_ORDER.indexOf(b.providerId as ProviderId));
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
    const modelId = isCustomRoute(pref.providerId)
      ? pref.preferredModel?.trim() ?? ""
      : input.purpose === "cheap"
        ? cheapModelFor(pref.providerId as ProviderId)
        : pref.preferredModel?.trim() || defaultModelFor(pref.providerId as ProviderId);
    if (!modelId) {
      skipped.push({ providerId: pref.providerId, reason: "no_key" });
      continue;
    }
    const attempt = withLabel(pref.providerId, modelId);
    (isCoolingDown(pref.providerId) ? resting : ready).push(attempt);
  }

  return {
    attempts: [...ready, ...resting],
    skipped,
    deferred: resting.map((a) => a.providerId),
  };
}
