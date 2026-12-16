import "server-only";

import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { GaiaSupabaseClient } from "@/lib/supabase/server";

import { decryptApiKey, encryptApiKey, keyHint } from "./key-crypto";
import { customRouteId, type CustomRoute, type CustomRouteId, type LoadedRoutes } from "./routes";
import { checkBaseUrl } from "./url-guard";
import { keysSecret, loadKeyRing } from "./user-keys";

/**
 * Custom OpenAI-compatible APIs a user added in Model manager.
 * Row Level Security limits every query to the signed-in user.
 */

/** What the page may show: never the key, only its last 4 characters. */
export interface CustomApi {
  id: string;
  routeId: CustomRouteId;
  name: string;
  baseUrl: string;
  modelId: string;
  keyHint: string | null;
  isEnabled: boolean;
  priority: number;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
}

interface Row {
  id: string;
  user_id: string;
  name: string;
  base_url: string;
  model_id: string;
  ciphertext: string | null;
  iv: string | null;
  auth_tag: string | null;
  key_hint: string | null;
  is_enabled: boolean;
  priority: number;
  last_test_ok: boolean | null;
  last_test_message: string | null;
}

// Newer than the generated database types, so use an untyped view of the same client.
const table = (db: GaiaSupabaseClient) => (db as unknown as SupabaseClient).from("custom_providers");

/** Keeps the fallback order (and its 1 to 100 priorities) manageable. */
const MAX_CUSTOM_APIS = 20;

/** Ties an encrypted key to this user and this API. */
const aad = (userId: string, apiId: string) => `gaia-custom:${userId}:${apiId}`;

async function readRows(db: GaiaSupabaseClient): Promise<Row[]> {
  const { data, error } = await table(db)
    .select("id, user_id, name, base_url, model_id, ciphertext, iv, auth_tag, key_hint, is_enabled, priority, last_test_ok, last_test_message")
    .order("priority")
    .order("created_at");
  if (error) {
    // e.g. the migration is not applied yet: built-in providers keep working.
    console.error("[gaia] custom APIs:", error.message);
    return [];
  }
  return (data ?? []) as Row[];
}

export async function listCustomApis(db: GaiaSupabaseClient): Promise<CustomApi[]> {
  return (await readRows(db)).map((row) => ({
    id: row.id,
    routeId: customRouteId(row.id),
    name: row.name,
    baseUrl: row.base_url,
    modelId: row.model_id,
    keyHint: row.key_hint,
    isEnabled: row.is_enabled,
    priority: row.priority,
    lastTestOk: row.last_test_ok,
    lastTestMessage: row.last_test_message,
  }));
}

/** All keys and custom APIs for one request. Server memory only. */
export async function loadRoutes(db: GaiaSupabaseClient | null): Promise<LoadedRoutes> {
  const [keys, rows] = await Promise.all([loadKeyRing(db), db ? readRows(db) : Promise.resolve([])]);
  const secret = keysSecret();
  const customs: CustomRoute[] = [];
  for (const row of rows) {
    let apiKey: string | null = null;
    if (row.ciphertext && row.iv && row.auth_tag) {
      try {
        if (!secret) throw new Error("no secret");
        apiKey = decryptApiKey({ ciphertext: row.ciphertext, iv: row.iv, auth_tag: row.auth_tag }, secret, aad(row.user_id, row.id));
      } catch {
        // Skip it rather than call the API without its key.
        console.error("[gaia] could not decrypt a custom API key (GAIA_KEYS_SECRET missing or changed?)");
        continue;
      }
    }
    customs.push({
      routeId: customRouteId(row.id),
      apiId: row.id,
      name: row.name,
      baseUrl: row.base_url,
      modelId: row.model_id,
      apiKey,
      priority: row.priority,
      isEnabled: row.is_enabled,
    });
  }
  return { keys, customs };
}

export interface CustomApiInput {
  id?: string;
  name: string;
  baseUrl: string;
  modelId: string;
  /** Empty = keep the saved key (allowed only while the address is unchanged). */
  apiKey?: string;
}

/** Same scheme, host, port and path? Only then may a saved key be reused. */
const sameAddress = (a: string, b: string) => {
  const norm = (u: string) => new URL(u).href.replace(/\/+$/, "");
  return norm(a) === norm(b);
};

/** Creates or updates a custom API. Errors are plain English, safe to show. */
export async function saveCustomApi(db: GaiaSupabaseClient, userId: string, input: CustomApiInput): Promise<string> {
  const checked = checkBaseUrl(input.baseUrl);
  if (!checked.ok) throw new Error(checked.message);
  // People often paste the full endpoint; the SDK adds this part itself.
  const baseUrl = checked.url.href.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
  const apiKey = input.apiKey?.trim() || null;
  const id = input.id ?? randomUUID();

  const values: Record<string, unknown> = { name: input.name, base_url: baseUrl, model_id: input.modelId };
  if (apiKey) {
    const secret = keysSecret();
    if (!secret) throw new Error("Saving keys is turned off: GAIA_KEYS_SECRET is not set on the server.");
    Object.assign(values, encryptApiKey(apiKey, secret, aad(userId, id)), { key_hint: keyHint(apiKey) });
  }

  if (!input.id) {
    if ((await readRows(db)).length >= MAX_CUSTOM_APIS) throw new Error(`You can add up to ${MAX_CUSTOM_APIS} custom APIs.`);
    const { error } = await table(db).insert({ id, ...values });
    if (error) throw new Error(`Could not save the custom API: ${error.message}`);
    return id;
  }

  const { data: existing, error: readError } = await table(db).select("base_url, key_hint").eq("id", id).maybeSingle();
  if (readError) throw new Error(`Could not read the custom API: ${readError.message}`);
  if (!existing) throw new Error("That custom API no longer exists.");
  const saved = existing as { base_url: string; key_hint: string | null };
  if (saved.key_hint && !apiKey && !sameAddress(saved.base_url, baseUrl)) {
    // A saved key must never travel to a new address.
    throw new Error("The address changed, so enter the API key again.");
  }
  // The address is checked again in the filter, so a change made at the same time can't slip past.
  const { data, error } = await table(db)
    .update({ ...values, last_test_ok: null, last_test_message: null, last_tested_at: null })
    .eq("id", id)
    .eq("base_url", saved.base_url)
    .select("id");
  if (error) throw new Error(`Could not save the custom API: ${error.message}`);
  if (!data?.length) throw new Error("This API was changed somewhere else. Reload the page and try again.");
  return id;
}

export async function removeCustomApi(db: GaiaSupabaseClient, id: string): Promise<void> {
  const { error } = await table(db).delete().eq("id", id);
  if (error) throw new Error(`Could not remove the custom API: ${error.message}`);
}

export async function saveCustomOrder(db: GaiaSupabaseClient, items: { id: string; priority: number; isEnabled: boolean }[]): Promise<void> {
  for (const item of items) {
    const { error } = await table(db).update({ priority: item.priority, is_enabled: item.isEnabled }).eq("id", item.id);
    if (error) throw new Error(`Could not save the order: ${error.message}`);
  }
}

export async function recordCustomTest(db: GaiaSupabaseClient, id: string, ok: boolean, message: string): Promise<void> {
  const { error } = await table(db)
    .update({ last_test_ok: ok, last_test_message: message.slice(0, 300), last_tested_at: new Date().toISOString() })
    .eq("id", id);
  if (error) console.error("[gaia] custom API test result:", error.message);
}
