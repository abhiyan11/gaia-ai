import "server-only";

import { connection } from "next/server";

import type { GaiaSupabaseClient } from "@/lib/supabase/server";

import { getApiKey, hasApiKeys } from "./adapters";
import { listUserKeyHints, loadKeyRing } from "./user-keys";
import { providerHealth } from "./health";
import { MODEL_REGISTRY, defaultModelFor, type ModelInfo } from "./models";
import { resolvePreferences } from "./plan";
import { PROVIDERS, type ProviderInfo } from "./providers";
import { loadProviderPreferences } from "./settings";

/**
 * What the model selector and Model manager need to know about each
 * provider, in the user's order. Contains no secrets: only whether a key
 * exists, never the key.
 */
export interface ProviderAvailability {
  id: ProviderInfo["id"];
  name: string;
  stratum: ProviderInfo["stratum"];
  hasKey: boolean;
  isEnabled: boolean;
  priority: number;
  preferredModel: string | null;
  /** The model Auto mode uses for this provider. */
  activeModel: string;
  models: ModelInfo[];
  /** Milliseconds this provider still rests after failures (0 = ready). */
  coolingDownMs: number;
  /** Last 4 characters of the key this user saved, or null. */
  userKeyHint: string | null;
  /** The server has a key in .env.local. */
  hasEnvKey: boolean;
}

export async function getProviderAvailability(db: GaiaSupabaseClient | null): Promise<ProviderAvailability[]> {
  // Read keys at request time, not build time.
  await connection();
  const keys = hasApiKeys(await loadKeyRing(db));
  const hints = db ? await listUserKeyHints(db) : {};
  const preferences = db ? await loadProviderPreferences(db).catch(() => []) : [];

  return resolvePreferences(preferences).map((pref) => {
    const info = PROVIDERS.find((p) => p.id === pref.providerId)!;
    return {
      id: info.id,
      name: info.name,
      stratum: info.stratum,
      hasKey: keys[info.id],
      userKeyHint: hints[info.id] ?? null,
      hasEnvKey: getApiKey(info.id) !== null,
      isEnabled: pref.isEnabled,
      priority: pref.priority,
      preferredModel: pref.preferredModel,
      activeModel: pref.preferredModel?.trim() || defaultModelFor(info.id),
      models: MODEL_REGISTRY[info.id].models,
      coolingDownMs: providerHealth.remainingCooldown(info.id),
    };
  });
}
