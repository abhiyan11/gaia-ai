"use client";

import { ChevronDown, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ProviderAvailability } from "@/lib/ai/availability";
import { modelLabel, type RoutingChoice } from "@/lib/ai/models";
import type { RouteId } from "@/lib/ai/routes";

const AUTO = "auto";
const valueOf = (choice: RoutingChoice) => (choice.mode === "auto" ? AUTO : `${choice.providerId}::${choice.modelId}`);

/**
 * Pick "Auto" (Gaia chooses and falls back between providers) or one exact
 * model (no fallback). Providers without a key are listed but disabled, so
 * the user can see what setting up another key would unlock.
 */
export function ModelSelector({
  providers,
  value,
  onChange,
  disabled,
}: {
  providers: ProviderAvailability[] | null;
  value: RoutingChoice;
  onChange: (choice: RoutingChoice) => void;
  disabled?: boolean;
}) {
  const label = value.mode === "auto" ? "Auto" : modelLabel(value.providerId, value.modelId);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button variant="ghost" size="sm" className="max-w-[14rem] text-muted-foreground" aria-label={`Model: ${label}`}>
          {value.mode === "auto" ? <Sparkles /> : null}
          <span className="truncate">{label}</span>
          <ChevronDown className="opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[22rem] w-72 overflow-y-auto">
        <DropdownMenuRadioGroup
          value={valueOf(value)}
          onValueChange={(next) => {
            if (next === AUTO) return onChange({ mode: "auto" });
            const [providerId, ...rest] = next.split("::");
            onChange({ mode: "manual", providerId: providerId as RouteId, modelId: rest.join("::") });
          }}
        >
          <DropdownMenuRadioItem value={AUTO} className="items-start">
            <div>
              <p className="font-medium">Auto</p>
              <p className="text-xs leading-snug text-muted-foreground">
                Tries your providers in order and switches when one fails.
              </p>
            </div>
          </DropdownMenuRadioItem>

          {providers === null ? (
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Loading models…</DropdownMenuLabel>
          ) : (
            providers.map((provider) => {
              // Include a custom preferred model the registry doesn't list.
              const models = [...provider.models];
              if (provider.preferredModel && !models.some((m) => m.id === provider.preferredModel)) {
                models.unshift({ id: provider.preferredModel, label: provider.preferredModel, note: "Your preferred model" });
              }
              return (
                <DropdownMenuGroup key={provider.id}>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="flex items-center justify-between text-xs">
                    <span>{provider.name}</span>
                    {!provider.hasKey ? <span className="font-normal text-muted-foreground">No key</span> : null}
                  </DropdownMenuLabel>
                  {models.map((model) => (
                    <DropdownMenuRadioItem
                      key={model.id}
                      value={`${provider.id}::${model.id}`}
                      disabled={!provider.hasKey}
                      className="items-start"
                    >
                      <div className="min-w-0">
                        <p className="truncate">{model.label}</p>
                        <p className="truncate text-xs text-muted-foreground">{model.note}</p>
                      </div>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuGroup>
              );
            })
          )}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
