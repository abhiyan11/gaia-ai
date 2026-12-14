import { Check } from "lucide-react";

import { CURRENT_PHASE, PHASES } from "@/config/roadmap";
import { cn } from "@/lib/utils";

/** The seven build phases, with finished, current and upcoming states. */
export function RoadmapList() {
  return (
    <ol className="space-y-3">
      {PHASES.map((phase) => {
        const done = phase.number < CURRENT_PHASE;
        const current = phase.number === CURRENT_PHASE;
        return (
          <li key={phase.number} className="flex gap-3">
            <span
              className={cn(
                "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums",
                done && "border-primary bg-primary text-primary-foreground",
                current && "border-primary text-primary",
                !done && !current && "text-muted-foreground",
              )}
            >
              {done ? <Check className="size-3.5" /> : phase.number}
            </span>
            <div className="min-w-0">
              <p className={cn("text-sm font-medium", !done && !current && "text-muted-foreground")}>
                {phase.title}
                {current ? (
                  <span className="ml-2 text-xs font-normal text-primary">In progress</span>
                ) : null}
              </p>
              <p className="text-sm leading-snug text-muted-foreground">{phase.detail}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
