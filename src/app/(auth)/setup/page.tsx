import { CircleCheck, CircleDashed, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Connect Supabase" };

const code = "rounded bg-muted px-1.5 py-0.5 font-mono text-[0.8rem]";

/**
 * Setup guide, shown until the Supabase variables are set.
 * (NEXT_PUBLIC_ values are fixed when the server starts, so this page can
 * be pre-built; restart `npm run dev` after editing .env.local.)
 */
export default function SetupPage() {
  const configured = isSupabaseConfigured();

  return (
    <div className="w-full max-w-2xl">
      <h1 className="type-chisel text-2xl font-semibold sm:text-3xl">Connect Supabase</h1>
      <p className="mt-2 leading-relaxed text-muted-foreground">
        Gaia stores accounts, projects and chats in your own Supabase project.
        The free plan is enough to start; free projects pause after about a
        week without activity and can be resumed from the dashboard.
      </p>

      <p className="mt-5 flex items-center gap-2 text-sm font-medium">
        {configured ? (
          <>
            <CircleCheck className="size-4 text-primary" /> Supabase variables found.
          </>
        ) : (
          <>
            <CircleDashed className="size-4 text-ochre" /> Supabase variables not set yet.
          </>
        )}
      </p>

      <ol className="mt-7 space-y-6">
        <Step n={1} title="Create a project">
          Sign in at{" "}
          <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">
            supabase.com/dashboard <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>{" "}
          and create a new project on the Free plan. Save the database password somewhere safe.
        </Step>
        <Step n={2} title="Create the tables">
          In your project open <strong>SQL Editor</strong>. Run every file in{" "}
          <code className={code}>supabase/migrations</code> in name order (oldest date first,
          starting with <code className={code}>20261214000000_initial_schema.sql</code>): for each one choose{" "}
          <strong>New query</strong>, paste the whole file and press <strong>Run</strong>. Each should finish
          with &ldquo;Success. No rows returned&rdquo;.
        </Step>
        <Step n={3} title="Allow sign-in links back to this app">
          Open <strong>Authentication → URL Configuration</strong>. Set <strong>Site URL</strong> to{" "}
          <code className={code}>http://localhost:3000</code> and add{" "}
          <code className={code}>http://localhost:3000/**</code> under <strong>Redirect URLs</strong>.
        </Step>
        <Step n={4} title="Copy two values into .env.local">
          Open <strong>Project Settings → API Keys</strong> (or the <strong>Connect</strong> button).
          In the project folder, copy <code className={code}>.env.example</code> to{" "}
          <code className={code}>.env.local</code> and fill in{" "}
          <code className={code}>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code className={code}>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> (the key starting{" "}
          <code className={code}>sb_publishable_</code>; older projects call it the &ldquo;anon&rdquo; key).
          Never use the secret or service-role key here.
        </Step>
        <Step n={5} title="Restart the app">
          Stop <code className={code}>npm run dev</code> with Ctrl+C, start it again, and reload this page.
        </Step>
      </ol>

      {configured ? (
        <Button asChild size="lg" className="mt-8 h-10">
          <Link href="/signup">Create your account</Link>
        </Button>
      ) : null}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-primary text-sm text-primary tabular-nums">
        {n}
      </span>
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{children}</p>
      </div>
    </li>
  );
}
