import "server-only";

import { requireUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface Account {
  id: string;
  email: string | null;
  displayName: string;
}

/** The signed-in user plus their profile row (created at sign-up). */
export async function getAccount(): Promise<Account> {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle();
  const fallback = user.email?.split("@")[0] ?? "You";
  return { id: user.id, email: user.email, displayName: data?.display_name?.trim() || fallback };
}
