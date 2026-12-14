/**
 * Usage statistics from model_usage rows (one row per provider attempt).
 * Pure code, unit tested; the page loads the rows and calls this.
 */

import type { UsageStatus } from "@/lib/database.types";

import { PROVIDERS, type ProviderId } from "./providers";

export interface UsageRow {
  provider_id: string;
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
  providerId: ProviderId;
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

export function aggregateUsage(rows: UsageRow[], recentFailureLimit = 10): UsageSummary {
  const byProvider = new Map<ProviderId, ProviderUsage & { latencySum: number; latencyCount: number }>();
  for (const provider of PROVIDERS) {
    byProvider.set(provider.id, {
      providerId: provider.id,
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
    const entry = byProvider.get(row.provider_id as ProviderId);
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

  const providers = PROVIDERS.map((p) => {
    const { latencySum, latencyCount, ...rest } = byProvider.get(p.id)!;
    return { ...rest, avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : null };
  });

  const recentFailures = rows
    .filter((r) => !NOT_A_FAILURE.includes(r.status))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, recentFailureLimit);

  return { totals, byProvider: providers, recentFailures };
}
