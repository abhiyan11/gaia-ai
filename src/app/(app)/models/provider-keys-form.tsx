"use client";

import { KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { TestResultLine, type TestResult } from "./test-result";
import { removeProviderKeyAction, saveProviderKeyAction, testProviderAction } from "./actions";

export interface KeyFormProvider {
  id: string;
  name: string;
  userKeyHint: string | null;
  hasEnvKey: boolean;
  activeModel: string;
}

/**
 * One row per provider: paste a key, save it (encrypted on the server),
 * test it, or remove it. A saved key is only ever shown as its last 4
 * characters; the field is always empty after saving.
 */
export function ProviderKeysForm({ providers, canSave }: { providers: KeyFormProvider[]; canSave: boolean }) {
  return (
    <ul className="divide-y rounded-lg border">
      {providers.map((p) => (
        <KeyRow key={p.id} provider={p} canSave={canSave} />
      ))}
    </ul>
  );
}

function KeyRow({ provider, canSave }: { provider: KeyFormProvider; canSave: boolean }) {
  const [value, setValue] = useState("");
  const [pending, start] = useTransition();
  const [test, setTest] = useState<TestResult | null>(null);
  const router = useRouter();
  const inputId = `key-${provider.id}`;

  const run = (fn: () => Promise<void>) => start(fn);

  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={inputId} className="font-medium">{provider.name}</Label>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <KeyRound className="size-3.5" aria-hidden="true" />
          {provider.userKeyHint
            ? `Your key saved ••••${provider.userKeyHint}`
            : provider.hasEnvKey
              ? "Using the server's key"
              : "No key"}
        </span>
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          run(async () => {
            const result = await saveProviderKeyAction({ providerId: provider.id, apiKey: value });
            if (result.error) return void toast.error(result.error);
            setValue("");
            setTest(result.test ?? null);
            toast.success(`${provider.name} key saved.`);
            router.refresh();
          });
        }}
      >
        <Input
          id={inputId}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={provider.userKeyHint ? "Paste a new key to replace it" : "Paste your API key"}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={!canSave || pending}
          className="min-w-56 flex-1 font-mono"
        />
        <Button type="submit" size="sm" disabled={!canSave || pending || !value.trim()}>
          {pending ? "Working…" : "Save"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending || (!provider.userKeyHint && !provider.hasEnvKey)}
          onClick={() =>
            run(async () => {
              const result = await testProviderAction({ providerId: provider.id, modelId: provider.activeModel });
              setTest(result);
            })
          }
        >
          Test
        </Button>
        {provider.userKeyHint ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              run(async () => {
                const result = await removeProviderKeyAction(provider.id);
                if (result.error) return void toast.error(result.error);
                setTest(null);
                toast.success(`${provider.name} key removed.`);
                router.refresh();
              })
            }
          >
            Remove
          </Button>
        ) : null}
      </form>
      <TestResultLine result={test} />
    </li>
  );
}
