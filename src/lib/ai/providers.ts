/**
 * Provider registry
 * -----------------
 * The single list of AI providers Gaia knows about. The UI reads this list,
 * so adding a provider later means adding an entry here (plus an adapter in
 * Phase 3/4); no page has to change.
 *
 * This file is safe to import in the browser: it holds only public facts
 * (names, links, the NAME of the environment variable). It never holds a
 * key. Whether a key is set is checked on the server in provider-status.ts.
 */

export type ProviderId = "nvidia" | "groq" | "gemini" | "openrouter";

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  /** Short description of what the provider is good for. */
  summary: string;
  /** Environment variable that holds this provider's API key. */
  envVar: string;
  /** Where to create a key. */
  keyUrl: string;
  /** Official documentation. */
  docsUrl: string;
  /**
   * What the free access looks like. Deliberately cautious: providers change
   * their free tiers often, so the app always points to the live limits
   * page instead of promising numbers.
   */
  freeTierNote: string;
  /** Position in the default fallback order (1 = tried first). */
  defaultPriority: number;
  /** CSS color token for this provider's layer in the strata visuals. */
  stratum: "stratum-1" | "stratum-2" | "stratum-3" | "stratum-4";
}

export const PROVIDERS: readonly ProviderInfo[] = [
  {
    id: "nvidia",
    name: "NVIDIA NIM",
    summary: "Hosted open models (Llama, Mistral, DeepSeek and others) behind an OpenAI-compatible API.",
    envVar: "NVIDIA_API_KEY",
    keyUrl: "https://build.nvidia.com/",
    docsUrl: "https://docs.api.nvidia.com/nim/reference/llm-apis",
    freeTierNote:
      "Free developer access for prototyping, with rate limits and credit or request caps that NVIDIA can change.",
    defaultPriority: 1,
    stratum: "stratum-1",
  },
  {
    id: "groq",
    name: "Groq",
    summary: "Very fast responses from open models running on Groq's own chips.",
    envVar: "GROQ_API_KEY",
    keyUrl: "https://console.groq.com/keys",
    docsUrl: "https://console.groq.com/docs/rate-limits",
    freeTierNote:
      "Free plan with per-model limits on requests and tokens per minute and per day.",
    defaultPriority: 2,
    stratum: "stratum-2",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    summary: "Google's Gemini models with long context windows.",
    envVar: "GOOGLE_GENERATIVE_AI_API_KEY",
    keyUrl: "https://aistudio.google.com/apikey",
    docsUrl: "https://ai.google.dev/gemini-api/docs/rate-limits",
    freeTierNote:
      "Free tier with per-model rate limits. On the free tier Google may use prompts to improve its products, so avoid sending private data.",
    defaultPriority: 3,
    stratum: "stratum-3",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    summary: "One key for many model vendors, including models marked as free.",
    envVar: "OPENROUTER_API_KEY",
    keyUrl: "https://openrouter.ai/settings/keys",
    docsUrl: "https://openrouter.ai/docs/api-reference/limits",
    freeTierNote:
      "Models ending in \":free\" cost nothing but have small daily request limits; paid models need credits.",
    defaultPriority: 4,
    stratum: "stratum-4",
  },
] as const;

/** Providers sorted by their default fallback position. */
export function providersByPriority(): ProviderInfo[] {
  return [...PROVIDERS].sort((a, b) => a.defaultPriority - b.defaultPriority);
}
