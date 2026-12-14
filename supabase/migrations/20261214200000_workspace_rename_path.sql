-- =====================================================================
-- Gaia AI: coding workspace helpers (Phase 5)
-- =====================================================================
-- Run after 20261214000000_initial_schema.sql (Supabase dashboard >
-- SQL Editor > paste > Run).
--
-- rename_project_path(project, from, to) renames one file, or a whole
-- folder (every file whose path starts with "from/"), in ONE statement,
-- so a folder rename either fully succeeds or changes nothing.
--
-- It is SECURITY INVOKER: it runs as the signed-in user, so the normal
-- Row Level Security policies on project_files decide which rows it can
-- touch. It cannot reach another user's files.
-- =====================================================================

create or replace function public.rename_project_path(
  p_project_id uuid,
  p_from text,
  p_to text
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  moved integer;
begin
  if coalesce(p_from, '') = '' or coalesce(p_to, '') = '' then
    raise exception 'Both the old and the new path are required.' using errcode = '22023';
  end if;
  if p_from = p_to then
    return 0;
  end if;
  -- Moving a folder inside itself ("src" -> "src/old") would loop forever.
  if left(p_to, char_length(p_from) + 1) = p_from || '/' then
    raise exception 'A folder can''t be moved inside itself.' using errcode = '22023';
  end if;
  -- Refuse to overwrite anything that already lives at the new path.
  -- (left() instead of LIKE, so "_" and "%" in names are not wildcards.)
  if exists (
    select 1 from public.project_files
     where project_id = p_project_id
       and (path = p_to or left(path, char_length(p_to) + 1) = p_to || '/')
  ) then
    raise exception 'Something named "%" already exists.', p_to using errcode = '23505';
  end if;

  update public.project_files
     set path = p_to || substr(path, char_length(p_from) + 1)
   where project_id = p_project_id
     and (path = p_from or left(path, char_length(p_from) + 1) = p_from || '/');

  get diagnostics moved = row_count;
  return moved;
end;
$$;

revoke execute on function public.rename_project_path(uuid, text, text) from public, anon;
grant execute on function public.rename_project_path(uuid, text, text) to authenticated;
