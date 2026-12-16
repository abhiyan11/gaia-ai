-- ---------------------------------------------------------------------
-- custom_providers: OpenAI-compatible APIs a user adds in Model manager
-- (name, https base URL, model ID, optional key). Each user can have
-- several. The API key, when given, is encrypted by the app (AES-256-GCM)
-- exactly like user_provider_keys; only its last 4 characters are kept.
--
-- Usage rows and saved replies point at the shared catalogue entry 'custom'
-- below (one row for everyone, not one per user). model_usage also records
-- which custom API was used, so usage stats can show each one.
-- ---------------------------------------------------------------------

-- One shared catalogue row for all custom APIs. Not per user.
insert into public.model_providers (id, name, base_url, docs_url, default_priority)
  values ('custom', 'Custom API', null, null, 50)
  on conflict (id) do nothing;

create table public.custom_providers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  base_url text not null check (char_length(base_url) between 8 and 300 and base_url like 'https://%'),
  model_id text not null check (char_length(model_id) between 1 and 200),
  -- Either all of these are set (a key was saved) or none is.
  ciphertext text check (char_length(ciphertext) <= 4000),
  iv text check (char_length(iv) <= 64),
  auth_tag text check (char_length(auth_tag) <= 64),
  key_hint text check (char_length(key_hint) <= 4),
  constraint custom_providers_key_all_or_none check (
    (ciphertext is null) = (iv is null)
    and (iv is null) = (auth_tag is null)
    and (auth_tag is null) = (key_hint is null)
  ),
  is_enabled boolean not null default true,
  priority integer not null default 50 check (priority between 1 and 100),
  -- Result of the last test, shown on the Model manager page.
  last_test_ok boolean,
  last_test_message text check (char_length(last_test_message) <= 300),
  last_tested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index custom_providers_user_idx on public.custom_providers (user_id);

create trigger custom_providers_set_updated_at
  before update on public.custom_providers
  for each row execute function public.set_updated_at();

alter table public.custom_providers enable row level security;

create policy "custom_providers: read own" on public.custom_providers
  for select to authenticated using (user_id = (select auth.uid()));
create policy "custom_providers: create own" on public.custom_providers
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "custom_providers: update own" on public.custom_providers
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "custom_providers: delete own" on public.custom_providers
  for delete to authenticated using (user_id = (select auth.uid()));

-- Which custom API a usage row belongs to. Set null if the API is removed,
-- so the history stays.
alter table public.model_usage
  add column custom_provider_id uuid references public.custom_providers (id) on delete set null;
