-- =====================================================================
-- Gaia AI: initial database schema
-- =====================================================================
-- How to run it (beginner path, no CLI needed):
--   Supabase dashboard > SQL Editor > New query > paste this whole file
--   > Run. Run it once, on a fresh project.
--
-- Security model in one sentence: every table has Row Level Security (RLS)
-- turned on, and each policy only lets a signed-in user see or change rows
-- whose user_id is their own id (auth.uid()).
--
-- API keys for AI providers are NOT stored here. They live in server
-- environment variables, so a database leak cannot expose them.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Helper: keep updated_at current on every UPDATE
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- profiles: one row per user, created automatically at sign-up
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  avatar_url text check (char_length(avatar_url) <= 2048),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Runs as the table owner (security definer) because a brand-new user has
-- no permission to insert into profiles yet.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)), 80)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- projects: shared ground for every model (instructions, files, memory)
-- ---------------------------------------------------------------------
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  instructions text not null default '' check (char_length(instructions) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index projects_user_updated_idx on public.projects (user_id, updated_at desc);

create trigger projects_set_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- project_files: text files inside a project (the coding workspace)
-- ---------------------------------------------------------------------
create table public.project_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Relative path like "src/app/page.tsx": no leading slash, no "..",
  -- no backslashes, no empty segments.
  path text not null check (
    char_length(path) between 1 and 512
    and path !~ '(^/|\\|(^|/)\.\.(/|$)|//|/$)'
  ),
  content text not null default '' check (octet_length(content) <= 1048576),
  language text check (char_length(language) <= 40),
  size_bytes integer generated always as (octet_length(content)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, path)
);

create index project_files_project_idx on public.project_files (project_id);

create trigger project_files_set_updated_at
  before update on public.project_files
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- conversations: a chat, optionally attached to a project
-- ---------------------------------------------------------------------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Deleting a project keeps its chats, detached.
  project_id uuid references public.projects (id) on delete set null,
  title text not null default 'New chat' check (char_length(title) between 1 and 200),
  -- Rolling summary written by Gaia (Phase 6), so any model can catch up
  -- without reading every message.
  summary text check (char_length(summary) <= 20000),
  summary_through_message_id uuid,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index conversations_user_recent_idx on public.conversations (user_id, last_message_at desc);
create index conversations_project_idx on public.conversations (project_id);

create trigger conversations_set_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- messages: every turn in a conversation, from any provider
-- ---------------------------------------------------------------------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  role text not null check (role in ('system', 'user', 'assistant', 'tool')),
  content text not null default '' check (char_length(content) <= 200000),
  -- complete: finished normally. streaming: still arriving.
  -- interrupted: the provider failed mid-stream; another provider continued.
  -- error: no provider could answer.
  status text not null default 'complete'
    check (status in ('complete', 'streaming', 'interrupted', 'error')),
  provider_id text,
  model text check (char_length(model) <= 200),
  -- When a provider switch continues an interrupted reply, this points at
  -- the interrupted message so the UI can show the hand-over.
  continues_message_id uuid references public.messages (id) on delete set null,
  prompt_tokens integer check (prompt_tokens >= 0),
  completion_tokens integer check (completion_tokens >= 0),
  -- Tool calls, error details, switch notices. Never secrets.
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index messages_conversation_created_idx on public.messages (conversation_id, created_at);

-- Keep the conversation's "last activity" time fresh for the sidebar.
create or replace function public.touch_conversation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations
     set last_message_at = new.created_at
   where id = new.conversation_id;
  return new;
end;
$$;

create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation();

-- ---------------------------------------------------------------------
-- model_providers: catalogue of providers (public facts, no secrets)
-- Read-only for users; changed only by migrations.
-- ---------------------------------------------------------------------
create table public.model_providers (
  id text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  name text not null,
  base_url text,
  docs_url text,
  default_priority integer not null,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.model_providers (id, name, base_url, docs_url, default_priority) values
  ('nvidia', 'NVIDIA NIM', 'https://integrate.api.nvidia.com/v1', 'https://docs.api.nvidia.com/nim/reference/llm-apis', 1),
  ('groq', 'Groq', 'https://api.groq.com/openai/v1', 'https://console.groq.com/docs/rate-limits', 2),
  ('gemini', 'Google Gemini', 'https://generativelanguage.googleapis.com/v1beta', 'https://ai.google.dev/gemini-api/docs/rate-limits', 3),
  ('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/docs/api-reference/limits', 4);

-- messages.provider_id must name a known provider (or be empty).
alter table public.messages
  add constraint messages_provider_fk
  foreign key (provider_id) references public.model_providers (id);

-- ---------------------------------------------------------------------
-- provider_settings: each user's order and on/off switch per provider
-- (There is deliberately no api_key column.)
-- ---------------------------------------------------------------------
create table public.provider_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider_id text not null references public.model_providers (id) on delete cascade,
  priority integer not null check (priority between 1 and 100),
  is_enabled boolean not null default true,
  preferred_model text check (char_length(preferred_model) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider_id)
);

create trigger provider_settings_set_updated_at
  before update on public.provider_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- model_usage: one row per provider attempt (success or failure)
-- ---------------------------------------------------------------------
create table public.model_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  message_id uuid references public.messages (id) on delete set null,
  provider_id text not null references public.model_providers (id),
  model text not null check (char_length(model) <= 200),
  status text not null check (status in (
    'success', 'rate_limited', 'provider_error', 'timeout',
    'auth_error', 'invalid_request', 'refused', 'interrupted', 'aborted'
  )),
  prompt_tokens integer check (prompt_tokens >= 0),
  completion_tokens integer check (completion_tokens >= 0),
  latency_ms integer check (latency_ms >= 0),
  http_status integer,
  error_message text check (char_length(error_message) <= 2000),
  created_at timestamptz not null default now()
);

create index model_usage_user_created_idx on public.model_usage (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- project_memory: what Gaia remembers about a project (Phase 6)
-- ---------------------------------------------------------------------
create table public.project_memory (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('summary', 'decision', 'fact', 'change', 'snippet', 'tool_result')),
  content text not null check (char_length(content) between 1 and 20000),
  source_conversation_id uuid references public.conversations (id) on delete set null,
  source_message_id uuid references public.messages (id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  -- Plain keyword search, free and built into Postgres.
  search tsvector generated always as (to_tsvector('english', content)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index project_memory_project_idx on public.project_memory (project_id, created_at desc);
create index project_memory_search_idx on public.project_memory using gin (search);

create trigger project_memory_set_updated_at
  before update on public.project_memory
  for each row execute function public.set_updated_at();

-- =====================================================================
-- Row Level Security
-- (select auth.uid()) is wrapped in a subquery so Postgres evaluates it
-- once per query instead of once per row.
-- =====================================================================
alter table public.profiles          enable row level security;
alter table public.projects          enable row level security;
alter table public.project_files     enable row level security;
alter table public.conversations     enable row level security;
alter table public.messages          enable row level security;
alter table public.model_providers   enable row level security;
alter table public.provider_settings enable row level security;
alter table public.model_usage       enable row level security;
alter table public.project_memory    enable row level security;

-- Helper: does the current user own this project / conversation?
-- security definer lets the check read the parent row; it only ever
-- answers true/false about the caller's own id.
create or replace function public.owns_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.projects
     where id = p_project_id and user_id = (select auth.uid())
  );
$$;

create or replace function public.owns_conversation(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations
     where id = p_conversation_id and user_id = (select auth.uid())
  );
$$;

-- profiles: read and edit only your own (rows are created by the trigger)
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- projects
create policy "projects: read own" on public.projects
  for select to authenticated using (user_id = (select auth.uid()));
create policy "projects: create own" on public.projects
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "projects: update own" on public.projects
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "projects: delete own" on public.projects
  for delete to authenticated using (user_id = (select auth.uid()));

-- project_files: must be yours AND inside a project you own
create policy "project_files: read own" on public.project_files
  for select to authenticated using (user_id = (select auth.uid()));
create policy "project_files: create own" on public.project_files
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.owns_project(project_id));
create policy "project_files: update own" on public.project_files
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.owns_project(project_id));
create policy "project_files: delete own" on public.project_files
  for delete to authenticated using (user_id = (select auth.uid()));

-- conversations: a project link, if any, must point at your own project
create policy "conversations: read own" on public.conversations
  for select to authenticated using (user_id = (select auth.uid()));
create policy "conversations: create own" on public.conversations
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (project_id is null or public.owns_project(project_id))
  );
create policy "conversations: update own" on public.conversations
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (project_id is null or public.owns_project(project_id))
  );
create policy "conversations: delete own" on public.conversations
  for delete to authenticated using (user_id = (select auth.uid()));

-- messages: only inside your own conversations
create policy "messages: read own" on public.messages
  for select to authenticated using (user_id = (select auth.uid()));
create policy "messages: create own" on public.messages
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.owns_conversation(conversation_id));
create policy "messages: update own" on public.messages
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.owns_conversation(conversation_id));
create policy "messages: delete own" on public.messages
  for delete to authenticated using (user_id = (select auth.uid()));

-- model_providers: everyone signed in can read the catalogue; nobody writes
create policy "model_providers: read all" on public.model_providers
  for select to authenticated using (true);

-- provider_settings
create policy "provider_settings: read own" on public.provider_settings
  for select to authenticated using (user_id = (select auth.uid()));
create policy "provider_settings: create own" on public.provider_settings
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "provider_settings: update own" on public.provider_settings
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "provider_settings: delete own" on public.provider_settings
  for delete to authenticated using (user_id = (select auth.uid()));

-- model_usage: read and add your own; history is never edited
create policy "model_usage: read own" on public.model_usage
  for select to authenticated using (user_id = (select auth.uid()));
create policy "model_usage: create own" on public.model_usage
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (conversation_id is null or public.owns_conversation(conversation_id))
  );

-- project_memory
create policy "project_memory: read own" on public.project_memory
  for select to authenticated using (user_id = (select auth.uid()));
create policy "project_memory: create own" on public.project_memory
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.owns_project(project_id));
create policy "project_memory: update own" on public.project_memory
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.owns_project(project_id));
create policy "project_memory: delete own" on public.project_memory
  for delete to authenticated using (user_id = (select auth.uid()));

-- The helper functions are for policies only; don't expose them as API calls.
revoke execute on function public.owns_project(uuid) from anon, public;
revoke execute on function public.owns_conversation(uuid) from anon, public;
grant execute on function public.owns_project(uuid) to authenticated;
grant execute on function public.owns_conversation(uuid) to authenticated;
revoke execute on function public.handle_new_user() from anon, authenticated, public;
revoke execute on function public.touch_conversation() from anon, authenticated, public;
