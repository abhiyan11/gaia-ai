import type { Metadata } from "next";
import { Suspense } from "react";

import { AuthForm, AuthFormSkeleton } from "@/components/auth/auth-form";

export const metadata: Metadata = { title: "Create account" };

export default function Page() {
  return (
    <div className="w-full max-w-sm">
      <h1 className="type-chisel text-2xl font-semibold">Create your Gaia account</h1>
      <p className="mt-1.5 mb-7 text-[0.95rem] text-muted-foreground">Free to use. Your data stays in your own Supabase project.</p>
      {/* The form reads ?next= and ?error= from the URL, which is request data. */}
      <Suspense fallback={<AuthFormSkeleton />}>
        <AuthForm mode="sign-up" />
      </Suspense>
    </div>
  );
}
