import "server-only";

import type { TablesInsert } from "@/lib/database.types";
import type { GaiaSupabaseClient } from "@/lib/supabase/server";

/**
 * Writes one row to model_usage per provider attempt (success or failure).
 * Logging must never break a chat, so failures here are only printed to the
 * server console.
 */
export async function logUsage(db: GaiaSupabaseClient, row: TablesInsert<"model_usage">): Promise<void> {
  const { error } = await db.from("model_usage").insert({
    ...row,
    error_message: row.error_message ? row.error_message.slice(0, 2000) : null,
    model: row.model.slice(0, 200),
  });
  if (error) console.error(`[gaia] could not log model usage: ${error.message}`);
}

/** Token counts from the AI SDK can be undefined or NaN; the database wants a whole number or null. */
export function tokenCount(value: number | undefined | null): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}
