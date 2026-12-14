"use client";

import { CircleAlert, MailCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signIn, signUp, type AuthFormState } from "@/lib/auth/actions";

/**
 * One form for both sign-in and sign-up. useActionState sends the form to
 * the Server Action and gives back its result (an error or a message).
 */
export function AuthForm({ mode }: { mode: "sign-in" | "sign-up" }) {
  const isSignUp = mode === "sign-up";
  const searchParams = useSearchParams();
  const next = searchParams.get("next") ?? "/";
  const linkError = searchParams.get("error");

  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(
    isSignUp ? signUp : signIn,
    {},
  );

  const error = state.error ?? (state.message ? undefined : linkError);

  if (state.message) {
    return (
      <div role="status" className="flex flex-col items-start gap-3">
        <MailCheck className="size-6 text-primary" />
        <p className="leading-relaxed">{state.message}</p>
        <p className="text-sm text-muted-foreground">
          No email after a few minutes? Check spam. Supabase&apos;s free email
          service only sends a few emails per hour.
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />

      {isSignUp ? (
        <div className="grid gap-1.5">
          <Label htmlFor="displayName">
            Name <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input id="displayName" name="displayName" autoComplete="name" maxLength={80} />
        </div>
      ) : null}

      <div className="grid gap-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={state.email}
          aria-invalid={Boolean(error) || undefined}
        />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete={isSignUp ? "new-password" : "current-password"}
          required
          minLength={isSignUp ? 8 : undefined}
          maxLength={72}
          aria-describedby={isSignUp ? "password-hint" : undefined}
          aria-invalid={Boolean(error) || undefined}
        />
        {isSignUp ? (
          <p id="password-hint" className="text-xs text-muted-foreground">
            At least 8 characters.
          </p>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="flex gap-2 text-sm leading-relaxed text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      ) : null}

      <Button type="submit" size="lg" disabled={pending} className="mt-1 h-10">
        {pending ? (isSignUp ? "Creating account…" : "Signing in…") : isSignUp ? "Create account" : "Sign in"}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        {isSignUp ? "Already have an account? " : "New to Gaia? "}
        <Link
          href={isSignUp ? "/login" : "/signup"}
          className="font-medium text-foreground underline underline-offset-4"
        >
          {isSignUp ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}

/** Shown for a moment while the form reads the URL. */
export function AuthFormSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="h-14 rounded-md bg-muted" />
      <div className="h-14 rounded-md bg-muted" />
      <div className="h-10 rounded-md bg-muted" />
    </div>
  );
}
