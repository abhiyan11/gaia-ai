import { NextResponse, type NextRequest } from "next/server";

import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * The confirmation email links here with a one-time `code`. We trade the
 * code for a session (which sets the sign-in cookie) and continue to the app.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/";
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";

  if (code) {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(safeNext, origin));
  }

  const login = new URL("/login", origin);
  login.searchParams.set(
    "error",
    "That confirmation link didn't work. It may have expired or been opened in a different browser. Sign in, or sign up again for a new link.",
  );
  return NextResponse.redirect(login);
}
