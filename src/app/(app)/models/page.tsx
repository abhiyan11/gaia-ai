import { ExternalLink, KeyRound, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { PageShell, Panel } from "@/components/page-shell";
import { KeyStatus, StrataChain, StrataChainSkeleton } from "@/components/strata-chain";
import { Skeleton } from "@/components/ui/skeleton";
import { UsageStats } from "@/components/usage/usage-stats";
import { getProviderAvailability } from "@/lib/ai/availability";
import { listCustomApis } from "@/lib/ai/custom-apis";
import { PROVIDERS } from "@/lib/ai/providers";
import { isCustomRoute } from "@/lib/ai/routes";
import { keysSecretStatus } from "@/lib/ai/user-keys";
import { getCurrentUser } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { CustomApisForm } from "./custom-apis-form";
import { ProviderKeysForm } from "./provider-keys-form";
import { ProviderSettingsForm } from "./provider-settings-form";

export const metadata: Metadata = { title: "Model manager" };

export default function ModelsPage() {
  return (
    <PageShell
      title="Model manager"
      description="The AI providers Gaia can use, the order it tries them in, and how they have been doing."
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-6">
          {/* Keys, settings and usage are read per request, so they stream in. */}
          <Suspense
            fallback={
              <Panel title="Fallback order" description="Checking which providers have a key…">
                <StrataChainSkeleton />
              </Panel>
            }
          >
            <ProviderSections />
          </Suspense>
        </div>

        <div className="space-y-6">
          <Panel title="Add a key">
            <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed marker:text-muted-foreground">
              <li>Create a free key using the provider&apos;s &ldquo;Get a key&rdquo; link.</li>
              <li>Paste it into &ldquo;Your API keys&rdquo; and press Save.</li>
              <li>Gaia sends one tiny request right away and shows whether the key works.</li>
            </ol>
            <p className="mt-4 flex gap-2 text-sm leading-relaxed text-muted-foreground">
              <KeyRound className="mt-0.5 size-4 shrink-0" />
              Your key is encrypted on the server before it is stored in your own
              Supabase database. Only its last 4 characters are ever shown again,
              and it is never sent back to your browser.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Running Gaia yourself? You can also put keys in{" "}
              <code className="font-mono text-[0.8rem]">.env.local</code> (see{" "}
              <code className="font-mono text-[0.8rem]">.env.example</code>) as a fallback for every user.
            </p>
          </Panel>

          <Panel title="How switching works">
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
              <li>
                <strong className="font-medium text-foreground">Auto</strong> tries the providers from top to
                bottom. Rate limits, outages, timeouts and rejected keys move it to the next one.
              </li>
              <li>A provider that just failed rests for a short while and is tried last.</li>
              <li>
                If a provider stops mid-reply, the next one continues the same answer without repeating it,
                and the chat shows &ldquo;Switched from X to Y&rdquo;.
              </li>
              <li>
                Picking one exact model in the message box turns switching off for that chat message: if that
                model fails, Gaia tells you instead.
              </li>
            </ul>
          </Panel>

          <Panel title="About free tiers">
            <p className="flex gap-2 text-sm leading-relaxed text-muted-foreground">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-ochre" />
              Free access is limited and providers change their limits without
              notice. Expect occasional rate-limit errors; that is what the
              fallback order is for. Check each provider&apos;s limits page before
              relying on it.
            </p>
          </Panel>
        </div>
      </div>
    </PageShell>
  );
}

async function ProviderSections() {
  const configured = isSupabaseConfigured();
  const user = configured ? await getCurrentUser() : null;
  const db = user ? await createSupabaseServerClient() : null;
  const providers = await getProviderAvailability(db);
  const customApis = db ? await listCustomApis(db) : [];
  const secretStatus = keysSecretStatus();
  // Start the order form afresh when a provider or custom API is added, edited or removed.
  const orderKey = providers.map((p) => `${p.id}|${p.name}|${p.hasKey}|${p.activeModel}`).join(",");

  return (
    <>
      <Panel
        title="Fallback order"
        description={
          db
            ? "Drag order with the arrows, switch providers off, and pick the model Auto uses for each. Saved to your account."
            : "This is the default order. Sign in (with Supabase connected) to change it."
        }
      >
        {db ? <ProviderSettingsForm key={orderKey} providers={providers} canSave /> : <StrataChain providers={providers} detailed />}
      </Panel>

      <Panel
        title="Your API keys"
        description="Your own key is used first; the server's key (if any) is the fallback."
      >
        {!db ? (
          <p className="text-sm text-muted-foreground">Sign in (with Supabase connected) to save your own keys.</p>
        ) : (
          <>
            {secretStatus !== "ok" ? (
              <p className="mb-4 rounded-md border border-ochre/40 bg-ochre/10 p-3 text-sm leading-relaxed">
                Saving keys is turned off because the server&apos;s{" "}
                <code className="font-mono text-[0.8rem]">GAIA_KEYS_SECRET</code> is{" "}
                {secretStatus === "missing" ? "not set" : "not 32 bytes of base64"}. Generate one with{" "}
                <code className="font-mono text-[0.8rem]">
                  node -e &quot;console.log(require(&apos;crypto&apos;).randomBytes(32).toString(&apos;base64&apos;))&quot;
                </code>
                , put it in <code className="font-mono text-[0.8rem]">.env.local</code>, and restart the server.
              </p>
            ) : null}
            <ProviderKeysForm providers={providers.filter((p) => !isCustomRoute(p.id))} canSave={secretStatus === "ok"} />
          </>
        )}
      </Panel>

      <Panel
        title="Custom APIs"
        description="Add any service that speaks the OpenAI chat format. It joins the fallback order above and the model list in chat."
      >
        {db ? (
          <CustomApisForm apis={customApis} canSaveKeys={secretStatus === "ok"} />
        ) : (
          <p className="text-sm text-muted-foreground">Sign in (with Supabase connected) to add your own APIs.</p>
        )}
      </Panel>

      <div className="grid gap-4 sm:grid-cols-2">
        {PROVIDERS.map((provider) => {
          const status = providers.find((p) => p.id === provider.id);
          return (
            <section key={provider.id} className="flex flex-col rounded-xl border bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-semibold">{provider.name}</h2>
                <KeyStatus hasKey={Boolean(status?.hasKey)} />
              </div>
              <p className="mt-2 text-sm leading-relaxed">{provider.summary}</p>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{provider.freeTierNote}</p>
              <p className="mt-3 text-sm">
                <span className="text-muted-foreground">Variable: </span>
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.8rem]">{provider.envVar}</code>
              </p>
              <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1 pt-4 text-sm">
                <a
                  href={provider.keyUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
                >
                  Get a key <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
                <a
                  href={provider.docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  Current limits <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              </div>
            </section>
          );
        })}
      </div>

      <Panel title="Usage, last 30 days" description="Every attempt Gaia made, including the ones that failed and were switched.">
        {db ? (
          <Suspense fallback={<Skeleton className="h-40 w-full" />}>
            <UsageStats db={db} />
          </Suspense>
        ) : (
          <p className="text-sm text-muted-foreground">Usage is recorded per account. Sign in to see yours.</p>
        )}
      </Panel>
    </>
  );
}
