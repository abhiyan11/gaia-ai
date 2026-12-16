import { Activity } from "lucide-react";
import { connection } from "next/server";

import { EmptyState } from "@/components/page-shell";
import { failureLabel, type FailureKind } from "@/lib/ai/errors";
import { modelLabel } from "@/lib/ai/models";
import { PROVIDERS } from "@/lib/ai/providers";
import { listCustomApis } from "@/lib/ai/custom-apis";
import { aggregateUsage, usageKey, type UsageRow } from "@/lib/ai/usage-stats";
import { formatRelative } from "@/lib/format";
import type { GaiaSupabaseClient } from "@/lib/supabase/server";

const DAYS = 30;

const numberFormat = new Intl.NumberFormat("en");

/**
 * Usage statistics from model_usage for the last 30 days: requests, tokens
 * and errors per provider, plus the most recent failures. Server component;
 * the caller wraps it in <Suspense>.
 */
export async function UsageStats({ db }: { db: GaiaSupabaseClient }) {
  // Per-request data: never prerendered.
  await connection();
  const since = daysAgoIso(DAYS);
  const [{ data, error }, customs] = await Promise.all([
    db
    .from("model_usage")
    .select("provider_id, custom_provider_id, model, status, prompt_tokens, completion_tokens, latency_ms, http_status, error_message, created_at")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(5000),
    listCustomApis(db),
  ]);
  const nameOf = (key: string) =>
    PROVIDERS.find((p) => p.id === key)?.name ?? customs.find((c) => c.routeId === key)?.name ?? "Removed custom API";

  if (error) {
    return <p className="text-sm text-destructive">Could not load usage: {error.message}</p>;
  }

  const summary = aggregateUsage(data as unknown as UsageRow[]);
  if (summary.totals.requests === 0) {
    return (
      <EmptyState icon={Activity} title="No requests yet">
        Every request Gaia sends to a provider, successful or not, is counted here.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Requests", summary.totals.requests],
          ["Succeeded", summary.totals.successes],
          ["Failed", summary.totals.failures],
          ["Tokens", summary.totals.promptTokens + summary.totals.completionTokens],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border px-3 py-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{numberFormat.format(Number(value))}</dd>
          </div>
        ))}
      </dl>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Requests per provider, last {DAYS} days</caption>
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Provider</th>
              <th className="py-2 pr-3 text-right font-medium">Requests</th>
              <th className="py-2 pr-3 text-right font-medium">OK</th>
              <th className="py-2 pr-3 text-right font-medium">Rate-limited</th>
              <th className="py-2 pr-3 text-right font-medium">Errors</th>
              <th className="py-2 pr-3 text-right font-medium">Tokens in / out</th>
              <th className="py-2 text-right font-medium">Avg time</th>
            </tr>
          </thead>
          <tbody>
            {summary.byProvider.map((p) => (
              <tr key={p.providerId} className="border-b last:border-b-0">
                <td className="py-2 pr-3">{nameOf(p.providerId)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{numberFormat.format(p.requests)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{numberFormat.format(p.successes)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{numberFormat.format(p.rateLimited)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{numberFormat.format(p.errors)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">
                  {numberFormat.format(p.promptTokens)} / {numberFormat.format(p.completionTokens)}
                </td>
                <td className="py-2 text-right tabular-nums">
                  {p.avgLatencyMs === null ? "–" : `${(p.avgLatencyMs / 1000).toFixed(1)} s`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <h3 className="text-sm font-semibold">Recent failures</h3>
        {summary.recentFailures.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">None in the last {DAYS} days.</p>
        ) : (
          <ul className="mt-2 divide-y rounded-lg border">
            {summary.recentFailures.map((row, i) => (
              <li key={`${row.created_at}-${i}`} className="px-3 py-2 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">
                    {nameOf(usageKey(row))}{" "}
                    <span className="font-normal text-muted-foreground">· {modelLabel(row.provider_id, row.model)}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{formatRelative(row.created_at)}</span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  <span className="font-medium text-ochre">
                    {row.status === "interrupted" ? "cut off mid-reply" : failureLabel(row.status as FailureKind)}
                  </span>
                  {row.error_message ? ` — ${row.error_message}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Start of the stats window. Outside the component so render stays pure. */
function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}
