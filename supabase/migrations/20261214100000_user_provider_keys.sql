-- ---------------------------------------------------------------------
-- user_provider_keys: API keys a user pasted into Model manager.
-- Keys are encrypted by the app server (AES-256-GCM, secret GAIA_KEYS_SECRET)
-- before they reach the database; only ciphertext and the last 4
-- characters (key_hint) are stored. Owner-only access via RLS.
-- ---------------------------------------------------------------------
create table public.user_provider_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider_id text not null references public.model_providers (id) on delete cascade,
  ciphertext text not null check (char_length(ciphertext) between 1 and 4000),
  iv text not null check (char_length(iv) between 1 and 64),
  auth_tag text not null check (char_length(auth_tag) between 1 and 64),
  key_hint text not null check (char_length(key_hint) <= 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider_id)
);

create trigger user_provider_keys_set_updated_at
  before update on public.user_provider_keys
  for each row execute function public.set_updated_at();

alter table public.user_provider_keys enable row level security;

create policy "user_provider_keys: read own" on public.user_provider_keys
  for select to authenticated using (user_id = (select auth.uid()));
create policy "user_provider_keys: create own" on public.user_provider_keys
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "user_provider_keys: update own" on public.user_provider_keys
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "user_provider_keys: delete own" on public.user_provider_keys
  for delete to authenticated using (user_id = (select auth.uid()));
