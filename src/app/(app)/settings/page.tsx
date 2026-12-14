import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AccountForm } from "@/components/account-form";
import { PageShell, Panel } from "@/components/page-shell";
import { ThemePicker } from "@/components/theme-picker";
import { Button } from "@/components/ui/button";
import { getAccount } from "@/lib/data/profile";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <PageShell title="Settings" description="Your account, appearance and AI preferences.">
      <div className="max-w-3xl space-y-6">
        <Panel title="Account">
          <Suspense fallback={<div className="h-40 animate-pulse rounded-md bg-muted" aria-busy="true" />}>
            <Account />
          </Suspense>
        </Panel>

        <Panel title="Theme" description="Saved in this browser. “Match system” follows your device's light or dark setting.">
          <ThemePicker />
        </Panel>

        <Panel
          title="AI providers, model preferences and usage"
          description="Fallback order, which providers are on, preferred models and usage statistics live in the Model manager."
        >
          <Button asChild variant="outline">
            <Link href="/models">Open Model manager</Link>
          </Button>
        </Panel>

        <Panel
          title="Project preferences"
          description="Each project has its own AI instructions and memory. Edit them on the project's page."
        >
          <Button asChild variant="outline">
            <Link href="/projects">Open projects</Link>
          </Button>
        </Panel>
      </div>
    </PageShell>
  );
}

async function Account() {
  const account = await getAccount();
  return <AccountForm displayName={account.displayName} email={account.email} />;
}
