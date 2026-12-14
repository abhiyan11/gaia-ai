"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { hasApiKeys } from "@/lib/ai/adapters";
import { PROVIDERS, type ProviderId } from "@/lib/ai/providers";
import { testProviderConnection } from "@/lib/ai/router";
import { saveProviderPreferences } from "@/lib/ai/settings";
import { keysSecretStatus, loadKeyRing, removeUserKey, saveUserKey } from "@/lib/ai/user-keys";
import { requireUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Server Actions for Model manager. Each checks the user and validates input.
 */

const providerId = z.enum(PROVIDERS.map((p) => p.id) as [ProviderId, ...ProviderId[]]);

const settingsSchema = z
  .array(
    z.object({
      providerId,
      isEnabled: z.boolean(),
      preferredModel: z
        .string()
        .trim()
        .max(200, { error: "Model names are at most 200 characters." })
        .regex(/^[\w.:/@-]*$/, { error: "Model names can only contain letters, numbers and . : / @ - _" })
        .nullable(),
    }),
  )
  .length(PROVIDERS.length, { error: "Every provider must be listed once." })
  .refine((list) => new Set(list.map((p) => p.providerId)).size === list.length, {
    error: "Every provider must be listed once.",
  });

export async function saveProviderSettingsAction(input: unknown): Promise<{ error?: string }> {
  await requireUser();
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid settings." };
  try {
    const db = await createSupabaseServerClient();
    await saveProviderPreferences(db, parsed.data);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save." };
  }
  revalidatePath("/models");
  revalidatePath("/");
  return {};
}

const testSchema = z.object({ providerId, modelId: z.string().trim().min(1).max(200) });

/** Sends one tiny real request ("Reply with OK") to check the key and model. */
export async function testProviderAction(input: unknown): Promise<{ ok: boolean; message: string }> {
  await requireUser();
  const parsed = testSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Invalid test request." };
  const db = await createSupabaseServerClient();
  if (!hasApiKeys(await loadKeyRing(db))[parsed.data.providerId]) {
    return { ok: false, message: "No API key is set for this provider." };
  }
  const result = await testProviderConnection(db, parsed.data.providerId, parsed.data.modelId);
  revalidatePath("/models");
  return { ok: result.ok, message: result.message };
}

const keySchema = z.object({
  providerId,
  // Provider keys are long single-line tokens; this only rejects obvious mistakes.
  apiKey: z
    .string()
    .trim()
    .min(16, { error: "That key looks too short. Copy the whole key from the provider." })
    .max(1000, { error: "That key is too long." })
    .regex(/^\S+$/, { error: "A key has no spaces. Copy it again without extra text." }),
});

/** Encrypts and saves the user's own key. The key is never sent back. */
export async function saveProviderKeyAction(input: unknown): Promise<{ error?: string }> {
  const user = await requireUser();
  const parsed = keySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid key." };
  if (keysSecretStatus() !== "ok") {
    return { error: "Saving keys is turned off: the server has no valid GAIA_KEYS_SECRET. See Model manager for how to set it." };
  }
  try {
    const db = await createSupabaseServerClient();
    await saveUserKey(db, user.id, parsed.data.providerId, parsed.data.apiKey);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save the key." };
  }
  revalidatePath("/models");
  revalidatePath("/");
  return {};
}

export async function removeProviderKeyAction(input: unknown): Promise<{ error?: string }> {
  await requireUser();
  const parsed = providerId.safeParse(input);
  if (!parsed.success) return { error: "Unknown provider." };
  try {
    const db = await createSupabaseServerClient();
    await removeUserKey(db, parsed.data);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not remove the key." };
  }
  revalidatePath("/models");
  revalidatePath("/");
  return {};
}
