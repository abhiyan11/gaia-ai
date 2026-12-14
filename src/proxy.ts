import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getSupabaseEnv } from "@/lib/supabase/env";

/**
 * Runs before every page request (Next.js 16 calls this file "proxy";
 * older versions called it "middleware").
 *
 * Two jobs:
 * 1. Refresh the Supabase session cookie, so sign-ins don't silently expire.
 * 2. Send visitors to the right place: /setup if Supabase isn't connected,
 *    /login if they aren't signed in.
 *
 * This is a convenience, not the security boundary. Every Server Action and
 * data function checks the user again, and the database enforces Row Level
 * Security on top of that.
 */

/** Pages anyone can open without signing in. */
const PUBLIC_PATHS = ["/login", "/signup", "/auth", "/setup"];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const env = getSupabaseEnv();

  // Not connected to Supabase yet: everything leads to the setup guide.
  if (!env) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Supabase is not configured on the server yet." },
        { status: 503 },
      );
    }
    if (pathname === "/setup") return NextResponse.next();
    return NextResponse.redirect(new URL("/setup", request.url));
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(env.url, env.key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        // Stops CDNs from caching a response that carries a session cookie.
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });

  // Verifies the token and refreshes it when needed. Do not put code
  // between createServerClient and this call.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  // API routes answer for themselves (with a 401), never with a redirect.
  if (pathname.startsWith("/api/")) return response;

  if (!signedIn && !isPublic(pathname)) {
    const url = new URL("/login", request.url);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return redirectWithCookies(url, response);
  }

  if (signedIn && (pathname === "/login" || pathname === "/signup" || pathname === "/setup")) {
    return redirectWithCookies(new URL("/", request.url), response);
  }

  return response;
}

/** A redirect that keeps any refreshed session cookies. */
function redirectWithCookies(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) redirect.cookies.set(cookie);
  // Copy only the no-cache headers; the rest belong to the "continue" response.
  for (const key of ["cache-control", "expires", "pragma"]) {
    const value = from.headers.get(key);
    if (value) redirect.headers.set(key, value);
  }
  return redirect;
}

export const config = {
  // Skip Next.js internals and static files (images, icons, fonts).
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)",
  ],
};
