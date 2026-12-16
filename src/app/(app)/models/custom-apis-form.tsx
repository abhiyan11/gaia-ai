"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CustomApi } from "@/lib/ai/custom-apis";

import { removeCustomApiAction, saveCustomApiAction, testProviderAction } from "./actions";
import { TestResultLine, type TestResult } from "./test-result";

/** The user's own OpenAI-compatible APIs: add, edit, test, remove. Order and on/off live in the fallback list. */
export function CustomApisForm({ apis, canSaveKeys }: { apis: CustomApi[]; canSaveKeys: boolean }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-4">
      {apis.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {apis.map((api) => (
            <ApiRow key={api.id} api={api} canSaveKeys={canSaveKeys} />
          ))}
        </ul>
      ) : null}
      {adding ? (
        <div className="rounded-lg border p-4">
          <ApiFields canSaveKeys={canSaveKeys} onDone={() => setAdding(false)} />
        </div>
      ) : (
        <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
          <Plus /> Add custom API
        </Button>
      )}
    </div>
  );
}

function ApiRow({ api, canSaveKeys }: { api: CustomApi; canSaveKeys: boolean }) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  // Saved with the API, so it is still here after a reload.
  const lastTest: TestResult | null = api.lastTestOk === null ? null : { ok: api.lastTestOk, message: api.lastTestMessage ?? "" };

  if (editing) {
    return (
      <li className="p-4">
        <ApiFields api={api} canSaveKeys={canSaveKeys} onDone={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{api.name}</p>
          <p className="truncate font-mono text-xs text-muted-foreground">{api.modelId}</p>
          <p className="truncate text-xs text-muted-foreground">
            {api.baseUrl} · {api.keyHint ? `key ••••${api.keyHint}` : "no key"}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() =>
              start(async () => {
                await testProviderAction({ providerId: api.routeId, modelId: api.modelId });
                router.refresh();
              })
            }
          >
            {pending ? "Working…" : "Test"}
          </Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const result = await removeCustomApiAction(api.id);
                if (result.error) return void toast.error(result.error);
                toast.success(`${api.name} removed.`);
                router.refresh();
              })
            }
          >
            Remove
          </Button>
        </div>
      </div>
      <TestResultLine result={lastTest} />
    </li>
  );
}

function ApiFields({ api, canSaveKeys, onDone }: { api?: CustomApi; canSaveKeys: boolean; onDone: () => void }) {
  const [name, setName] = useState(api?.name ?? "");
  const [baseUrl, setBaseUrl] = useState(api?.baseUrl ?? "");
  const [modelId, setModelId] = useState(api?.modelId ?? "");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const prefix = `custom-${api?.id ?? "new"}`;

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        start(async () => {
          const result = await saveCustomApiAction({ id: api?.id, name, baseUrl, modelId, apiKey });
          if (result.error) return setError(result.error);
          if (result.test?.ok) toast.success(`${name} saved and working.`);
          else toast.warning(`${name} saved, but its test failed.`);
          router.refresh();
          onDone();
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={`${prefix}-name`}>Name</Label>
          <Input id={`${prefix}-name`} value={name} onChange={(e) => setName(e.target.value)} placeholder="My API" maxLength={60} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${prefix}-model`}>Model ID</Label>
          <Input id={`${prefix}-model`} value={modelId} onChange={(e) => setModelId(e.target.value)} placeholder="model-name" className="font-mono" required />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${prefix}-url`}>Base URL</Label>
          <Input id={`${prefix}-url`} type="url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.example.com/v1" className="font-mono" required />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${prefix}-key`}>API key (optional)</Label>
          <Input
            id={`${prefix}-key`}
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            disabled={!canSaveKeys}
            placeholder={!canSaveKeys ? "Set GAIA_KEYS_SECRET first" : api?.keyHint ? `Keep ••••${api.keyHint}` : ""}
            className="font-mono"
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Your chats are sent to this address when it is used, so only add services you trust. Changing the address means entering the key again.
      </p>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving and testing…" : "Save and test"}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
