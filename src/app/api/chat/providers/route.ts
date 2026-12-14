import { getProviderAvailability } from "@/lib/ai/availability";
import { getCurrentUser } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * GET /api/chat/providers
 * Which providers have a key and which models they offer, in the user's
 * order. Used by the message box where the page can't pass it in (the
 * dashboard). Never returns keys.
 */
export async function GET() {
  if (!isSupabaseConfigured()) {
    return Response.json({ error: "Supabase is not connected yet.", code: "supabase_not_configured" }, { status: 503 });
  }
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "You are signed out.", code: "signed_out" }, { status: 401 });

  const providers = await getProviderAvailability(await createSupabaseServerClient());
  return Response.json({ providers }, { headers: { "cache-control": "no-store" } });
}
