/**
 * Usage statistics from model_usage rows (one row per provider attempt).
 * Pure code, unit tested; the page loads the rows and calls this.
 */

import type { UsageStatus } from "@/lib/database.types";

import { PROVIDERS } from "./providers";
import { CUSTOM_CATALOGUE_ID, customRouteId } from "./routes";

export interface UsageRow {
  provider_id: string;
  /** Set for custom APIs that still exist. */
  custom_provider_id?: string | null;
  model: string;
  status: UsageStatus;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  latency_ms: number | null;
  http_status: number | null;
  error_message: string | null;
  created_at: string;
}

export interface ProviderUsage {
  /** A built-in provider, "custom:<id>", or "custom" for APIs since removed. */
  providerId: string;
  requests: number;
  successes: number;
  rateLimited: number;
  /** Failures other than rate limits and user stops. */
  errors: number;
  promptTokens: number;
  completionTokens: number;
  /** Average time for successful attempts. */
  avgLatencyMs: number | null;
  lastUsedAt: string | null;
}

export interface UsageSummary {
  totals: { requests: number; successes: number; failures: number; promptTokens: number; completionTokens: number };
  byProvider: ProviderUsage[];
  recentFailures: UsageRow[];
}

const NOT_A_FAILURE: UsageStatus[] = ["success", "aborted"];

/** Which line of the table a row belongs to. */
export function usageKey(row: Pick<UsageRow, "provider_id" | "custom_provider_id">): string {
  return row.provider_id === CUSTOM_CATALOGUE_ID && row.custom_provider_id ? customRouteId(row.custom_provider_id) : row.provider_id;
}

export function aggregateUsage(rows: UsageRow[], recentFailureLimit = 10): UsageSummary {
  const byProvider = new Map<string, ProviderUsage & { latencySum: number; latencyCount: number }>();
  const builtIn: string[] = PROVIDERS.map((p) => p.id);
  const custom = [...new Set(rows.map(usageKey).filter((key) => key.startsWith(CUSTOM_CATALOGUE_ID)))];
  for (const key of [...builtIn, ...custom]) {
    byProvider.set(key, {
      providerId: key,
      requests: 0,
      successes: 0,
      rateLimited: 0,
      errors: 0,
      promptTokens: 0,
      completionTokens: 0,
      avgLatencyMs: null,
      lastUsedAt: null,
      latencySum: 0,
      latencyCount: 0,
    });
  }

  const totals = { requests: 0, successes: 0, failures: 0, promptTokens: 0, completionTokens: 0 };
  for (const row of rows) {
    const entry = byProvider.get(usageKey(row));
    if (!entry) continue;
    entry.requests++;
    totals.requests++;
    entry.promptTokens += row.prompt_tokens ?? 0;
    entry.completionTokens += row.completion_tokens ?? 0;
    totals.promptTokens += row.prompt_tokens ?? 0;
    totals.completionTokens += row.completion_tokens ?? 0;
    if (!entry.lastUsedAt || row.created_at > entry.lastUsedAt) entry.lastUsedAt = row.created_at;

    if (row.status === "success") {
      entry.successes++;
      totals.successes++;
      if (row.latency_ms !== null) {
        entry.latencySum += row.latency_ms;
        entry.latencyCount++;
      }
    } else if (row.status === "rate_limited") {
      entry.rateLimited++;
      totals.failures++;
    } else if (!NOT_A_FAILURE.includes(row.status)) {
      entry.errors++;
      totals.failures++;
    }
  }

  const providers = [...byProvider.values()].map((entry) => {
    const { latencySum, latencyCount, ...rest } = entry;
    return { ...rest, avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : null };
  });

  const recentFailures = rows
    .filter((r) => !NOT_A_FAILURE.includes(r.status))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, recentFailureLimit);

  return { totals, byProvider: providers, recentFailures };
}
