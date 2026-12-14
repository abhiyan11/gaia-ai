import { cn } from "@/lib/utils";

/**
 * The Gaia mark: a round core sample cut into four rock layers.
 * The four layers use the same colors as the four provider layers in the
 * routing order, so the logo doubles as a small picture of how Gaia works.
 */
export function GaiaMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-7 shrink-0 overflow-hidden rounded-full ring-1 ring-foreground/10",
        className,
      )}
    >
      <svg viewBox="0 0 32 32" className="size-full" focusable="false">
        <rect width="32" height="32" className="fill-stratum-1" />
        <path
          d="M0 11 C8 8 14 14 22 11 S30 10 32 11 V32 H0 Z"
          className="fill-stratum-2"
        />
        <path
          d="M0 18.5 C7 16 13 21.5 20 18.5 S28 17 32 19 V32 H0 Z"
          className="fill-stratum-3"
        />
        <path
          d="M0 25 C6 23 14 27.5 21 24.5 S29 24 32 25.5 V32 H0 Z"
          className="fill-stratum-4"
        />
      </svg>
    </span>
  );
}

export function GaiaLogo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <GaiaMark />
      <span className="type-chisel text-[1.05rem] font-semibold">Gaia AI</span>
    </span>
  );
}
