import { modelLabel } from "@/lib/ai/models";
import { PROVIDERS } from "@/lib/ai/providers";
import { cn } from "@/lib/utils";

/** Tailwind needs full class names written out. */
const STRATUM_BG = {
  "stratum-1": "bg-stratum-1",
  "stratum-2": "bg-stratum-2",
  "stratum-3": "bg-stratum-3",
  "stratum-4": "bg-stratum-4",
} as const;

export function providerName(providerId: string | null | undefined, label?: string | null): string {
  if (label) return label;
  if (providerId?.startsWith("custom")) return "Custom API";
  return PROVIDERS.find((p) => p.id === providerId)?.name ?? "Unknown provider";
}

/** "● Groq · Llama 3.3 70B": which provider and model wrote this part. */
export function ProviderBadge({
  providerId,
  modelId,
  label,
  className,
}: {
  providerId: string | null;
  modelId: string | null;
  /** Name of a custom API. */
  label?: string | null;
  className?: string;
}) {
  const info = PROVIDERS.find((p) => p.id === providerId);
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground", className)}>
      <span
        aria-hidden="true"
        className={cn("size-2 shrink-0 rounded-[2px]", info ? STRATUM_BG[info.stratum] : "bg-muted-foreground")}
      />
      <span className="font-medium text-foreground/80">{providerName(providerId, label)}</span>
      {modelId ? (
        <>
          <span aria-hidden="true">·</span>
          <span className="truncate">{modelLabel(providerId, modelId)}</span>
        </>
      ) : null}
    </span>
  );
}
