"use client";

import { ArrowDown, ArrowUp, CircleCheck, CircleDashed, Hourglass, PlugZap } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ProviderAvailability } from "@/lib/ai/availability";
import { MODEL_REGISTRY } from "@/lib/ai/models";
import { isCustomRoute } from "@/lib/ai/routes";
import { cn } from "@/lib/utils";

import { saveProviderSettingsAction, testProviderAction } from "./actions";

const STRATUM_BG = {
  "stratum-1": "bg-stratum-1",
  "stratum-2": "bg-stratum-2",
  "stratum-3": "bg-stratum-3",
  "stratum-4": "bg-stratum-4",
  custom: "bg-muted-foreground",
} as const;

interface Row {
  id: ProviderAvailability["id"];
  name: string;
  stratum: ProviderAvailability["stratum"];
  hasKey: boolean;
  isEnabled: boolean;
  preferredModel: string;
  coolingDownMs: number;
}

/**
 * Edit the fallback order: move providers up or down, switch them on or
 * off, and choose the model Auto mode uses for each. Saved to the
 * provider_settings table for this user only.
 */
export function ProviderSettingsForm({ providers, canSave }: { providers: ProviderAvailability[]; canSave: boolean }) {
  const [rows, setRows] = useState<Row[]>(() =>
    providers.map((p) => ({
      id: p.id,
      name: p.name,
      stratum: p.stratum,
      hasKey: p.hasKey,
      isEnabled: p.isEnabled,
      preferredModel: p.preferredModel ?? "",
      coolingDownMs: p.coolingDownMs,
    })),
  );
  const [dirty, setDirty] = useState(false);
  const [saving, startSaving] = useTransition();
  const [tests, setTests] = useState<Record<string, { pending: boolean; ok?: boolean; message?: string }>>({});

  function update(next: Row[]) {
    setRows(next);
    setDirty(true);
  }

  function move(index: number, by: -1 | 1) {
    const target = index + by;
    if (target < 0 || target >= rows.length) return;
    const next = [...rows];
    [next[index], next[target]] = [next[target], next[index]];
    update(next);
  }

  function save() {
    startSaving(async () => {
      const result = await saveProviderSettingsAction(
        rows.map((r) => ({ providerId: r.id, isEnabled: r.isEnabled, // A custom API's model is edited in its own form.
          preferredModel: isCustomRoute(r.id) ? null : r.preferredModel.trim() || null })),
      );
      if (result.error) {
        toast.error(result.error);
      } else {
        setDirty(false);
        toast.success("Provider order saved.");
      }
    });
  }

  async function test(row: Row) {
    const modelId = row.preferredModel.trim() || (isCustomRoute(row.id) ? "" : MODEL_REGISTRY[row.id].defaultModel);
    setTests((t) => ({ ...t, [row.id]: { pending: true } }));
    const result = await testProviderAction({ providerId: row.id, modelId }).catch(() => ({
      ok: false,
      message: "The test could not run.",
    }));
    setTests((t) => ({ ...t, [row.id]: { pending: false, ...result } }));
  }

  const activeCount = rows.filter((r) => r.isEnabled && r.hasKey).length;

  return (
    <div>
      <ol className="overflow-hidden rounded-lg border" aria-label="Provider fallback order">
        {rows.map((row, index) => {
          const testState = tests[row.id];
          const usable = row.isEnabled && row.hasKey;
          return (
            <li key={row.id} className="grid grid-cols-[0.75rem_1fr] border-b last:border-b-0">
              <span aria-hidden="true" className={cn(STRATUM_BG[row.stratum], !usable && "opacity-30")} />
              <div className="space-y-3 px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="w-5 text-sm tabular-nums text-muted-foreground">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className={cn("font-medium", !row.isEnabled && "text-muted-foreground line-through")}>{row.name}</p>
                    <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                      {row.hasKey ? (
                        <span className="inline-flex items-center gap-1 text-primary">
                          <CircleCheck className="size-3.5" /> {isCustomRoute(row.id) ? "Custom API" : "Key added"}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <CircleDashed className="size-3.5" /> No key: skipped
                        </span>
                      )}
                      {row.coolingDownMs > 0 ? (
                        <span className="inline-flex items-center gap-1 text-ochre">
                          <Hourglass className="size-3.5" /> Resting {Math.ceil(row.coolingDownMs / 1000)} s after failures
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={row.isEnabled}
                      onChange={(e) => update(rows.map((r) => (r.id === row.id ? { ...r, isEnabled: e.target.checked } : r)))}
                    />
                    On
                  </label>
                  <div className="flex">
                    <Button variant="ghost" size="icon-sm" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`Move ${row.name} up`}>
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => move(index, 1)}
                      disabled={index === rows.length - 1}
                      aria-label={`Move ${row.name} down`}
                    >
                      <ArrowDown />
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pl-8">
                  {isCustomRoute(row.id) ? (
                    <code className="max-w-xs flex-1 truncate font-mono text-xs">{row.preferredModel}</code>
                  ) : (
                    <>
                  <label htmlFor={`model-${row.id}`} className="text-xs text-muted-foreground">
                    Model for Auto
                  </label>
                  <Input
                    id={`model-${row.id}`}
                    list={`models-${row.id}`}
                    value={row.preferredModel}
                    placeholder={MODEL_REGISTRY[row.id].defaultModel}
                    onChange={(e) => update(rows.map((r) => (r.id === row.id ? { ...r, preferredModel: e.target.value } : r)))}
                    className="h-8 max-w-xs flex-1 font-mono text-xs"
                  />
                  <datalist id={`models-${row.id}`}>
                    {MODEL_REGISTRY[row.id].models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </datalist>
                    </>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!row.hasKey || testState?.pending || !canSave}
                    onClick={() => test(row)}
                    title={row.hasKey ? "Send one tiny request to check the key and model" : "Add a key first"}
                  >
                    <PlugZap />
                    {testState?.pending ? "Testing…" : "Test"}
                  </Button>
                  {testState && !testState.pending ? (
                    <span className={cn("text-xs", testState.ok ? "text-primary" : "text-destructive")} role="status">
                      {testState.message}
                    </span>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={!dirty || saving || !canSave}>
          {saving ? "Saving…" : "Save order"}
        </Button>
        <p className="text-sm text-muted-foreground">
          {!canSave
            ? "Connect Supabase and sign in to save your order."
            : activeCount === 0
              ? "No provider is both on and has a key, so chat can't answer yet."
              : `${activeCount} provider${activeCount === 1 ? "" : "s"} in use. Leave a model box empty to use the default.`}
        </p>
      </div>
    </div>
  );
}
