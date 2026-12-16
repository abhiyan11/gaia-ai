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
import type { RouteId } from "./routes";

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

// Checked against each provider's published model list on 2026-12-15.
export const MODEL_REGISTRY: Record<ProviderId, ProviderModels> = {
  nvidia: {
    defaultModel: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    models: [
      { id: "nvidia/nemotron-3.5-super-vl-120b-a12b", label: "Nemotron 3.5 Super VL", note: "NVIDIA's 120B model" },
      { id: "qwen/qwen4-35b-a3b", label: "Qwen4 35B", note: "Mid-size open model" },
      { id: "z-ai/glm-5.3-flash", label: "GLM 5.3 Flash", note: "Lighter GLM model" },
      { id: "nvidia/nemotron-3.5-lightning-30b-a3b", label: "Nemotron 3.5 Lightning", note: "Smaller 30B model", cheap: true },
    ],
  },
  groq: {
    defaultModel: "openai/gpt-oss-120b",
    models: [
      { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B", note: "Open-weight reasoning model" },
      { id: "qwen/qwen3.8-27b", label: "Qwen3.8 27B (preview)", note: "Preview: Groq may remove it at short notice" },
      { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B", note: "Lighter reasoning model", cheap: true },
    ],
  },
  gemini: {
    defaultModel: "gemini-3.8-flash",
    models: [
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", note: "Stable Flash model" },
      { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash", note: "Older stable Flash model" },
      { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", note: "Lightest Gemini", cheap: true },
    ],
  },
  openrouter: {
    defaultModel: "z-ai/glm-5.3:free",
    models: [
      { id: "z-ai/glm-5.3:free", label: "GLM 5.3 (free)", note: "Free, with daily limits" },
      { id: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra (free)", note: "Free, very large model" },
      { id: "openrouter/free", label: "Any free model", note: "OpenRouter picks a free model for you", cheap: true },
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
  | { mode: "manual"; providerId: RouteId; modelId: string };
