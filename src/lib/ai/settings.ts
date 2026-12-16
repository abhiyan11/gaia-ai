import "server-only";

import type { GaiaSupabaseClient } from "@/lib/supabase/server";

import type { ProviderPreference } from "./plan";
import { PROVIDERS, type ProviderId } from "./providers";

/**
 * Reading and writing each user's provider order (provider_settings).
 * The caller passes a Supabase client that acts as the signed-in user, so
 * Row Level Security limits every query to that user's rows.
 */

const KNOWN = new Set<string>(PROVIDERS.map((p) => p.id));

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && KNOWN.has(value);
}

export async function loadProviderPreferences(db: GaiaSupabaseClient): Promise<ProviderPreference[]> {
  const { data, error } = await db
    .from("provider_settings")
    .select("provider_id, priority, is_enabled, preferred_model");
  if (error) throw new Error(`Could not load your provider settings: ${error.message}`);
  return data
    .filter((row) => isProviderId(row.provider_id))
    .map((row) => ({
      providerId: row.provider_id as ProviderId,
      priority: row.priority,
      isEnabled: row.is_enabled,
      preferredModel: row.preferred_model,
    }));
}

/** Save the built-in providers' place in the order. */
export async function saveProviderPreferences(
  db: GaiaSupabaseClient,
  ordered: { providerId: ProviderId; priority: number; isEnabled: boolean; preferredModel: string | null }[],
): Promise<void> {
  const rows = ordered.map((p) => ({
    provider_id: p.providerId,
    priority: p.priority,
    is_enabled: p.isEnabled,
    preferred_model: p.preferredModel?.trim() || null,
  }));
  const { error } = await db.from("provider_settings").upsert(rows, { onConflict: "user_id,provider_id" });
  if (error) throw new Error(`Could not save your provider settings: ${error.message}`);
}
