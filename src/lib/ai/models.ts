/**
 * Model registry
 * --------------
 * A short, hand-picked list of models per provider. Safe to import in the
 * browser: it holds only public model names.
 *
 * Model names change often (providers retire old ones and add new ones).
 * If a model disappears, the provider answers "model not found", Gaia logs
 * it as an invalid request and moves on. To fix it, edit this list or type a
 * different model ID as the "preferred model" in Model manager.
 */

import type { ProviderId } from "./providers";

export interface ModelInfo {
  /** Exact ID the provider's API expects. */
  id: string;
  /** Friendly name shown in the UI. */
  label: string;
  /** One-line hint about what it's good for. */
  note: string;
  /** Used for background jobs (summaries, memory notes) to save quota. */
  cheap?: boolean;
}

export interface ProviderModels {
  /** The model used when the user hasn't picked one. */
  defaultModel: string;
  models: ModelInfo[];
}

export const MODEL_REGISTRY: Record<ProviderId, ProviderModels> = {
  nvidia: {
    defaultModel: "meta/llama-3.3-70b-instruct",
    models: [
      { id: "meta/llama-3.3-70b-instruct", label: "Llama 3.3 70B", note: "Strong all-rounder" },
      { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B", note: "Open-weight reasoning model" },
      { id: "qwen/qwen2.5-coder-32b-instruct", label: "Qwen 2.5 Coder 32B", note: "Good at code" },
      { id: "meta/llama-3.1-8b-instruct", label: "Llama 3.1 8B", note: "Small and quick", cheap: true },
    ],
  },
  groq: {
    defaultModel: "llama-3.3-70b-versatile",
    models: [
      { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B", note: "Strong all-rounder, very fast" },
      { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B", note: "Open-weight reasoning model" },
      { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B", note: "Lighter reasoning model" },
      { id: "llama-3.1-8b-instant", label: "Llama 3.1 8B Instant", note: "Small and instant", cheap: true },
    ],
  },
  gemini: {
    defaultModel: "gemini-2.5-flash",
    models: [
      { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", note: "Fast, long context" },
      { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite", note: "Lightest Gemini", cheap: true },
      { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro", note: "Most capable; tight free limits" },
    ],
  },
  openrouter: {
    defaultModel: "meta-llama/llama-3.3-70b-instruct:free",
    models: [
      { id: "meta-llama/llama-3.3-70b-instruct:free", label: "Llama 3.3 70B (free)", note: "Free, small daily limit" },
      { id: "qwen/qwen3-coder:free", label: "Qwen3 Coder (free)", note: "Free, good at code" },
      { id: "openai/gpt-oss-20b:free", label: "GPT-OSS 20B (free)", note: "Free reasoning model", cheap: true },
    ],
  },
};

/**
 * Order used for background jobs (summaries, memory notes): the providers
 * with the most generous free limits for small models go first. Providers
 * the user switched off or that have no key are still skipped.
 */
export const CHEAP_PROVIDER_ORDER: readonly ProviderId[] = ["groq", "gemini", "nvidia", "openrouter"];

export function defaultModelFor(providerId: ProviderId): string {
  return MODEL_REGISTRY[providerId].defaultModel;
}

export function cheapModelFor(providerId: ProviderId): string {
  const entry = MODEL_REGISTRY[providerId];
  return entry.models.find((m) => m.cheap)?.id ?? entry.defaultModel;
}

/** Friendly label for a model ID, or the ID itself for custom models. */
export function modelLabel(providerId: string | null | undefined, modelId: string | null | undefined): string {
  if (!modelId) return "Unknown model";
  const entry = providerId && providerId in MODEL_REGISTRY ? MODEL_REGISTRY[providerId as ProviderId] : null;
  return entry?.models.find((m) => m.id === modelId)?.label ?? modelId;
}

/**
 * What the user picked in the model selector.
 * auto: Gaia chooses and falls back between providers.
 * manual: exactly this model, no fallback.
 */
export type RoutingChoice =
  | { mode: "auto" }
  | { mode: "manual"; providerId: ProviderId; modelId: string };
