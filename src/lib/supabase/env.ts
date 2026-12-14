/**
 * Supabase connection settings.
 *
 * NEXT_PUBLIC_ variables are copied into the browser bundle when the app is
 * built, so they must be safe to share. The project URL and the publishable
 * (or legacy "anon") key are: Row Level Security protects the data.
 *
 * Supabase now calls the browser-safe key the "publishable key"
 * (sb_publishable_...). Older projects show an "anon" key. Either works.
 */
export function getSupabaseEnv(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !key) return null;
  return { url, key };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseEnv() !== null;
}
