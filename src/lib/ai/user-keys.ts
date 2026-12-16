import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { GaiaSupabaseClient } from "@/lib/supabase/server";

import { envKeyRing, type KeyRing } from "./adapters";
import { decryptApiKey, encryptApiKey, keyAad, keyHint, parseKeysSecret } from "./key-crypto";
import { PROVIDERS, type ProviderId } from "./providers";

/**
 * Per-user API keys (pasted in Model manager), stored encrypted in the
 * user_provider_keys table. Decrypted keys stay in server memory only:
 * never returned to the browser, logged or written to usage rows.
 */

export type KeysSecretStatus = "ok" | "missing" | "invalid";

export function keysSecretStatus(): KeysSecretStatus {
  const raw = process.env.GAIA_KEYS_SECRET;
  if (!raw?.trim()) return "missing";
  return parseKeysSecret(raw) ? "ok" : "invalid";
}

export function keysSecret(): Buffer | null {
  return parseKeysSecret(process.env.GAIA_KEYS_SECRET);
}

interface KeyRow {
  user_id: string;
  provider_id: string;
  ciphertext: string;
  iv: string;
  auth_tag: string;
  key_hint: string;
}

// The table is newer than the generated database types, so use an
// untyped view of the same client (same session, same RLS).
const table = (db: GaiaSupabaseClient) => (db as unknown as SupabaseClient).from("user_provider_keys");

const isProvider = (id: string): id is ProviderId => PROVIDERS.some((p) => p.id === id);

/** Last 4 characters of each saved key, or null. Safe to show. */
export async function listUserKeyHints(db: GaiaSupabaseClient): Promise<Partial<Record<ProviderId, string>>> {
  const { data, error } = await table(db).select("provider_id, key_hint");
  if (error) {
    console.error("[gaia] user keys:", error.message);
    return {};
  }
  const hints: Partial<Record<ProviderId, string>> = {};
  for (const row of (data ?? []) as Pick<KeyRow, "provider_id" | "key_hint">[]) {
    if (isProvider(row.provider_id)) hints[row.provider_id] = row.key_hint;
  }
  return hints;
}

/** Keys to use for this request: the user's saved key first, then the server's .env key. */
export async function loadKeyRing(db: GaiaSupabaseClient | null): Promise<KeyRing> {
  const ring = envKeyRing();
  const key = keysSecret();
  if (!db || !key) return ring;
  const { data, error } = await table(db).select("user_id, provider_id, ciphertext, iv, auth_tag, key_hint");
  if (error) {
    // e.g. the migration is not applied yet: fall back to .env keys.
    console.error("[gaia] user keys:", error.message);
    return ring;
  }
  for (const row of (data ?? []) as KeyRow[]) {
    if (!isProvider(row.provider_id)) continue;
    try {
      ring[row.provider_id] = decryptApiKey(row, key, keyAad(row.user_id, row.provider_id));
    } catch {
      // Wrong or changed GAIA_KEYS_SECRET. Never log the row itself.
      console.error(`[gaia] could not decrypt the saved ${row.provider_id} key (GAIA_KEYS_SECRET changed?)`);
    }
  }
  return ring;
}

export async function saveUserKey(db: GaiaSupabaseClient, userId: string, providerId: ProviderId, apiKey: string): Promise<void> {
  const key = keysSecret();
  if (!key) throw new Error("Saving keys is turned off: GAIA_KEYS_SECRET is not set on the server.");
  const plain = apiKey.trim();
  const { error } = await table(db).upsert(
    { user_id: userId, provider_id: providerId, ...encryptApiKey(plain, key, keyAad(userId, providerId)), key_hint: keyHint(plain) },
    { onConflict: "user_id,provider_id" },
  );
  if (error) throw new Error(`Could not save the key: ${error.message}`);
}

export async function removeUserKey(db: GaiaSupabaseClient, providerId: ProviderId): Promise<void> {
  const { error } = await table(db).delete().eq("provider_id", providerId);
  if (error) throw new Error(`Could not remove the key: ${error.message}`);
}
