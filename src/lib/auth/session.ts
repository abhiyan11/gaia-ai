import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";

import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface CurrentUser {
  id: string;
  email: string | null;
}

/**
 * Who is signed in? Returns null for a visitor.
 *
 * getClaims() verifies the session token's signature, so the answer can be
 * trusted (unlike getSession(), which only reads the cookie).
 * React's cache() makes repeated calls in one request cost one check.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return {
    id: data.claims.sub,
    email: typeof data.claims.email === "string" ? data.claims.email : null,
  };
});

/**
 * Use at the top of every Server Action and protected data function:
 * sends visitors to /login (or /setup if Supabase isn't connected yet).
 */
export async function requireUser(): Promise<CurrentUser> {
  if (!isSupabaseConfigured()) redirect("/setup");
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}
