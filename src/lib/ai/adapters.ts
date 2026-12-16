import "server-only";

import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";

import { PROVIDERS, type ProviderId } from "./providers";
import { isCustomRoute, type LoadedRoutes, type RouteId } from "./routes";
import { createSafeFetch } from "./safe-fetch";

/**
 * Provider adapters
 * -----------------
 * Turn (provider, model ID) into an AI SDK language model. Each adapter
 * reads its key from the server environment at call time; keys never leave
 * this file. The AI SDK then gives every provider the same interface, which
 * is what lets the router swap one for another mid-conversation.
 */

export class MissingKeyError extends Error {
  constructor(public readonly providerId: ProviderId) {
    const info = PROVIDERS.find((p) => p.id === providerId);
    super(`${info?.name ?? providerId} has no API key. Paste one in Model manager, or add ${info?.envVar ?? "its key"} to .env.local.`);
    this.name = "MissingKeyError";
  }
}

/** The keys to use for one request: provider → key (or null). Server memory only. */
export type KeyRing = Record<ProviderId, string | null>;

export function getApiKey(providerId: ProviderId): string | null {
  const envVar = PROVIDERS.find((p) => p.id === providerId)?.envVar;
  const key = envVar ? process.env[envVar]?.trim() : undefined;
  return key ? key : null;
}

/** Only the server's .env keys. loadKeyRing() in ./user-keys.ts adds the user's own keys. */
export function envKeyRing(): KeyRing {
  return Object.fromEntries(PROVIDERS.map((p) => [p.id, getApiKey(p.id)])) as KeyRing;
}

export function hasApiKeys(ring: KeyRing = envKeyRing()): Record<ProviderId, boolean> {
  return Object.fromEntries(PROVIDERS.map((p) => [p.id, Boolean(ring[p.id])])) as Record<ProviderId, boolean>;
}

/** Which routes can be used right now: built-ins with a key, plus every loaded custom API. */
export function usableRoutes(routes: LoadedRoutes): Record<string, boolean> {
  return { ...hasApiKeys(routes.keys), ...Object.fromEntries(routes.customs.map((c) => [c.routeId, true])) };
}

// Custom APIs go through the guarded fetch (see ./safe-fetch.ts). Tests read far less.
const customFetch = createSafeFetch({ maxResponseBytes: 8 * 1024 * 1024 });
const customTestFetch = createSafeFetch({ maxResponseBytes: 64 * 1024, timeoutMs: 20_000 });

export function getLanguageModel(
  providerId: RouteId,
  modelId: string,
  routes: LoadedRoutes = { keys: envKeyRing(), customs: [] },
  purpose: "chat" | "test" = "chat",
): LanguageModel {
  if (isCustomRoute(providerId)) {
    const custom = routes.customs.find((c) => c.routeId === providerId);
    if (!custom) throw new Error("This custom API was removed, or its key can't be read.");
    return createOpenAICompatible({
      name: "custom",
      baseURL: custom.baseUrl,
      apiKey: custom.apiKey ?? undefined, // no key: no Authorization header
      fetch: purpose === "test" ? customTestFetch : customFetch,
    }).chatModel(modelId);
  }
  const apiKey = routes.keys[providerId];
  if (!apiKey) throw new MissingKeyError(providerId);

  switch (providerId) {
    case "nvidia":
      // NVIDIA NIM speaks the OpenAI chat API. includeUsage asks it to send
      // token counts at the end of a stream so usage can be logged.
      return createOpenAICompatible({
        name: "nvidia",
        baseURL: "https://integrate.api.nvidia.com/v1",
        apiKey,
        includeUsage: true,
      }).chatModel(modelId);
    case "groq":
      return createGroq({ apiKey })(modelId);
    case "gemini":
      return createGoogle({ apiKey })(modelId);
    case "openrouter":
      // appName is shown on OpenRouter's dashboard next to your usage.
      return createOpenRouter({ apiKey, appName: "Gaia AI" }).chat(modelId);
  }
}
