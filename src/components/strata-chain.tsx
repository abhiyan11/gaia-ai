import { CircleCheck, CircleDashed, CirclePause, Hourglass } from "lucide-react";

import type { ProviderInfo } from "@/lib/ai/providers";
import { cn } from "@/lib/utils";

/**
 * What the chain needs per provider. ProviderStatus (key check only) and
 * ProviderAvailability (with the user's order, on/off and rest state) both fit.
 */
export interface StrataProvider {
  id: ProviderInfo["id"];
  name: string;
  summary?: string;
  stratum: ProviderInfo["stratum"];
  hasKey: boolean;
  /** Switched off in Model manager (defaults to on). */
  isEnabled?: boolean;
  /** Resting after recent failures, in milliseconds. */
  coolingDownMs?: number;
}

/** Tailwind needs full class names written out, so map each token here. */
const STRATUM_BG: Record<ProviderInfo["stratum"], string> = {
  "stratum-1": "bg-stratum-1",
  "stratum-2": "bg-stratum-2",
  "stratum-3": "bg-stratum-3",
  "stratum-4": "bg-stratum-4",
};

/**
 * The routing order drawn as a core sample: one rock layer per provider,
 * stacked in the order Gaia tries them. Layers without a key, or switched
 * off, are drawn faded, because the router skips them.
 */
export function StrataChain({
  providers,
  detailed = false,
}: {
  providers: StrataProvider[];
  detailed?: boolean;
}) {
  return (
    <ol className="overflow-hidden rounded-lg border" aria-label="Provider fallback order">
      {providers.map((provider, index) => (
        <li
          key={provider.id}
          className={cn(
            "grid grid-cols-[0.75rem_1fr] border-b last:border-b-0",
          )}
        >
          {/* The layer of the core sample */}
          <span
            aria-hidden="true"
            className={cn(
              STRATUM_BG[provider.stratum],
              (!provider.hasKey || provider.isEnabled === false) && "opacity-30",
            )}
          />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
            <span className="w-5 text-sm tabular-nums text-muted-foreground">
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{provider.name}</p>
              {detailed && provider.summary ? (
                <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                  {provider.summary}
                </p>
              ) : null}
            </div>
            {provider.isEnabled === false ? (
              <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <CirclePause className="size-4" />
                Off
              </span>
            ) : provider.coolingDownMs && provider.coolingDownMs > 0 && provider.hasKey ? (
              <span className="inline-flex items-center gap-1.5 text-sm text-ochre">
                <Hourglass className="size-4" />
                Resting
              </span>
            ) : (
              <KeyStatus hasKey={provider.hasKey} />
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Placeholder shown for a moment while the server checks the keys. */
export function StrataChainSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-lg border" aria-busy="true" aria-label="Loading providers">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="grid grid-cols-[0.75rem_1fr] border-b last:border-b-0">
          <span className="bg-muted" />
          <div className="flex items-center gap-4 px-4 py-3">
            <span className="h-4 w-5 rounded bg-muted" />
            <span className="h-4 w-32 animate-pulse rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function KeyStatus({ hasKey }: { hasKey: boolean }) {
  return hasKey ? (
    <span className="inline-flex items-center gap-1.5 text-sm text-primary">
      <CircleCheck className="size-4" />
      Key added
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <CircleDashed className="size-4" />
      No key
    </span>
  );
}
