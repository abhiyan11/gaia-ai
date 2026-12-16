import "server-only";

import { connection } from "next/server";

import type { GaiaSupabaseClient } from "@/lib/supabase/server";

import { getApiKey, hasApiKeys } from "./adapters";
import { loadRoutes } from "./custom-apis";
import { listUserKeyHints } from "./user-keys";
import { providerHealth } from "./health";
import { MODEL_REGISTRY, defaultModelFor, type ModelInfo } from "./models";
import { resolvePreferences } from "./plan";
import { PROVIDERS, type ProviderInfo } from "./providers";
import type { RouteId } from "./routes";
import { loadProviderPreferences } from "./settings";

/**
 * What the model selector and Model manager need to know about each
 * provider, in the user's order. Contains no secrets: only whether a key
 * exists, never the key.
 */
export interface ProviderAvailability {
  /** Built-in provider, or "custom:<id>" for an API the user added. */
  id: RouteId;
  name: string;
  stratum: ProviderInfo["stratum"] | "custom";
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
  const routes = await loadRoutes(db);
  const keys = hasApiKeys(routes.keys);
  const hints = db ? await listUserKeyHints(db) : {};
  const preferences = db ? await loadProviderPreferences(db).catch(() => []) : [];

  const customPreferences = routes.customs.map((c) => ({
    providerId: c.routeId,
    priority: c.priority,
    isEnabled: c.isEnabled,
    preferredModel: c.modelId,
  }));

  return resolvePreferences([...preferences, ...customPreferences]).map((pref): ProviderAvailability => {
    const custom = routes.customs.find((c) => c.routeId === pref.providerId);
    if (custom) {
      return {
        id: custom.routeId,
        name: custom.name,
        stratum: "custom",
        hasKey: true, // ready to use; its key is optional
        userKeyHint: null,
        hasEnvKey: false,
        isEnabled: custom.isEnabled,
        priority: custom.priority,
        preferredModel: custom.modelId,
        activeModel: custom.modelId,
        models: [{ id: custom.modelId, label: custom.modelId, note: "Your custom API" }],
        coolingDownMs: providerHealth.remainingCooldown(custom.routeId),
      };
    }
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
