"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { defaultModelFor } from "@/lib/ai/models";
import { loadRoutes, recordCustomTest, removeCustomApi, saveCustomApi, saveCustomOrder } from "@/lib/ai/custom-apis";
import { PROVIDERS, type ProviderId } from "@/lib/ai/providers";
import { testProviderConnection } from "@/lib/ai/router";
import { customApiIdOf, customRouteId, isCustomRoute, isRouteId, type RouteId } from "@/lib/ai/routes";
import { loadProviderPreferences, saveProviderPreferences } from "@/lib/ai/settings";
import { keysSecretStatus, removeUserKey, saveUserKey } from "@/lib/ai/user-keys";
import { requireUser } from "@/lib/auth/session";
import { usableRoutes } from "@/lib/ai/adapters";
import { createSupabaseServerClient, type GaiaSupabaseClient } from "@/lib/supabase/server";

import type { TestResult } from "./test-result";

/**
 * Server Actions for Model manager. Each checks the user and validates input.
 */

const providerId = z.enum(PROVIDERS.map((p) => p.id) as [ProviderId, ...ProviderId[]]);

const routeId = z.custom<RouteId>(isRouteId, { error: "Unknown provider." });

const settingsSchema = z
  .array(
    z.object({
      providerId: routeId,
      isEnabled: z.boolean(),
      preferredModel: z
        .string()
        .trim()
        .max(200, { error: "Model names are at most 200 characters." })
        .regex(/^[\w.:/@-]*$/, { error: "Model names can only contain letters, numbers and . : / @ - _" })
        .nullable(),
    }),
  )
  .max(100)
  .refine(
    (list) =>
      new Set(list.map((p) => p.providerId)).size === list.length &&
      PROVIDERS.every((provider) => list.some((p) => p.providerId === provider.id)),
    { error: "Every provider must be listed once." },
  );

export async function saveProviderSettingsAction(input: unknown): Promise<{ error?: string }> {
  await requireUser();
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid settings." };
  try {
    const db = await createSupabaseServerClient();
    // One shared order, saved in two tables: built-in providers and custom APIs.
    const ordered = parsed.data.map((p, index) => ({ ...p, priority: index + 1 }));
    await saveProviderPreferences(
      db,
      ordered.flatMap((p) => (isCustomRoute(p.providerId) ? [] : [{ ...p, providerId: p.providerId }])),
    );
    await saveCustomOrder(
      db,
      ordered.flatMap((p) => {
        const id = customApiIdOf(p.providerId);
        return id ? [{ id, priority: p.priority, isEnabled: p.isEnabled }] : [];
      }),
    );
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save." };
  }
  revalidatePath("/models");
  revalidatePath("/");
  return {};
}

/** One small real request. Never throws, so a failed test can't look like a failed save. */
async function runTest(db: GaiaSupabaseClient, route: RouteId, modelId: string): Promise<TestResult> {
  let result: TestResult;
  try {
    const { ok, message } = await testProviderConnection(db, route, modelId);
    result = { ok, message };
  } catch {
    result = { ok: false, message: "The test could not run. Try the Test button." };
  }
  const apiId = customApiIdOf(route);
  if (apiId) await recordCustomTest(db, apiId, result.ok, result.message);
  return result;
}

const testSchema = z.object({ providerId: routeId, modelId: z.string().trim().min(1).max(200) });

/** The Test button. */
export async function testProviderAction(input: unknown): Promise<TestResult> {
  await requireUser();
  const parsed = testSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Invalid test request." };
  const { providerId: route } = parsed.data;
  const db = await createSupabaseServerClient();
  const routes = await loadRoutes(db);
  if (!usableRoutes(routes)[route]) {
    return { ok: false, message: isCustomRoute(route) ? "Its saved key can't be read. Edit it and enter the key again." : "No API key is set for this provider." };
  }
  // A custom API is always tested with its saved model.
  const modelId = routes.customs.find((c) => c.routeId === route)?.modelId ?? parsed.data.modelId;
  const result = await runTest(db, route, modelId);
  revalidatePath("/models");
  return result;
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

/** Encrypts and saves the user's own key, then tests it once. The key is never sent back. */
export async function saveProviderKeyAction(input: unknown): Promise<{ error?: string; test?: TestResult }> {
  const user = await requireUser();
  const parsed = keySchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid key." };
  if (keysSecretStatus() !== "ok") {
    return { error: "Saving keys is turned off: the server has no valid GAIA_KEYS_SECRET. See Model manager for how to set it." };
  }
  const { providerId: provider, apiKey } = parsed.data;
  const db = await createSupabaseServerClient();
  try {
    await saveUserKey(db, user.id, provider, apiKey);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save the key." };
  }
  const preferences = await loadProviderPreferences(db).catch(() => []);
  const modelId = preferences.find((p) => p.providerId === provider)?.preferredModel?.trim() || defaultModelFor(provider);
  const test = await runTest(db, provider, modelId);
  revalidatePath("/models");
  revalidatePath("/");
  return { test };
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

const customSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, { error: "Give the API a name." }).max(60, { error: "Keep the name under 60 characters." }),
  baseUrl: z.string().trim().min(1, { error: "Enter the API's address." }).max(300, { error: "That address is too long." }),
  modelId: z
    .string()
    .trim()
    .min(1, { error: "Enter the model ID." })
    .max(200, { error: "Model IDs are at most 200 characters." })
    .regex(/^\S+$/, { error: "A model ID has no spaces." }),
  apiKey: z
    .string()
    .trim()
    .max(1000, { error: "That key is too long." })
    .regex(/^[\x21-\x7e]*$/, { error: "A key has no spaces or special symbols. Copy it again." })
    .optional(),
});

/** Adds or edits a custom API, then tests it once. It stays saved even if the test fails. */
export async function saveCustomApiAction(input: unknown): Promise<{ error?: string; test?: TestResult }> {
  const user = await requireUser();
  const parsed = customSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid custom API." };
  const db = await createSupabaseServerClient();
  let id: string;
  try {
    id = await saveCustomApi(db, user.id, parsed.data);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save the custom API." };
  }
  const readable = (await loadRoutes(db)).customs.some((c) => c.apiId === id);
  const test = readable
    ? await runTest(db, customRouteId(id), parsed.data.modelId)
    : { ok: false, message: "Its saved key can't be read. Edit it and enter the key again." };
  revalidatePath("/models");
  revalidatePath("/");
  return { test };
}

export async function removeCustomApiAction(input: unknown): Promise<{ error?: string }> {
  await requireUser();
  const parsed = z.uuid().safeParse(input);
  if (!parsed.success) return { error: "Unknown custom API." };
  try {
    await removeCustomApi(await createSupabaseServerClient(), parsed.data);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not remove the custom API." };
  }
  revalidatePath("/models");
  revalidatePath("/");
  return {};
}
