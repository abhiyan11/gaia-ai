import "server-only";

import { requireUser, type CurrentUser } from "@/lib/auth/session";
import type { Tables } from "@/lib/database.types";
import { createSupabaseServerClient, type GaiaSupabaseClient } from "@/lib/supabase/server";

import type { StoredFileInfo, WorkspaceFileStore } from "./agent/tools";
import { languageFromPath } from "./language";
import type { SearchableFile } from "./search";

/**
 * Server-side access to a project's files (`project_files`).
 *
 * Two locks protect every call:
 *  1. openProject() runs requireUser() and confirms the project belongs to
 *     the signed-in user (a project someone else owns looks "not found").
 *  2. The Supabase client acts AS the user, so Row Level Security in the
 *     database filters every query again.
 */

export type WorkspaceProject = Pick<Tables<"projects">, "id" | "name" | "description" | "instructions">;

export interface ProjectContext {
  user: CurrentUser;
  supabase: GaiaSupabaseClient;
  project: WorkspaceProject;
}

/** A user-facing problem (bad input, missing file). Safe to show as-is. */
export class WorkspaceError extends Error {
  constructor(
    message: string,
    readonly code: "not_found" | "conflict" | "invalid" | "database" = "invalid",
  ) {
    super(message);
    this.name = "WorkspaceError";
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Translate a Postgres/PostgREST error into plain English. */
function dbError(action: string, error: { code?: string; message: string }): WorkspaceError {
  if (error.code === "23505") return new WorkspaceError(`${action}: a file with that path already exists.`, "conflict");
  if (error.code === "23514") return new WorkspaceError(`${action}: the path or file size breaks the project rules.`, "invalid");
  if (error.code === "22023") return new WorkspaceError(`${action}: ${error.message}`, "invalid");
  return new WorkspaceError(`${action}: ${error.message}`, "database");
}

/** Sign-in + ownership check. Throws WorkspaceError("not_found") otherwise. */
export async function openProject(projectId: string): Promise<ProjectContext> {
  const user = await requireUser();
  if (!UUID.test(projectId)) throw new WorkspaceError("This project link is not valid.", "not_found");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, description, instructions")
    .eq("id", projectId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw dbError("Could not open the project", error);
  if (!data) throw new WorkspaceError("Project not found, or it belongs to another account.", "not_found");
  return { user, supabase, project: data };
}

/** The signed-in user's projects, newest activity first (for /workspace). */
export async function listMyProjects(): Promise<Pick<Tables<"projects">, "id" | "name" | "description" | "updated_at">[]> {
  const user = await requireUser();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, description, updated_at")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) throw dbError("Could not load your projects", error);
  return data;
}

export interface FileListing extends StoredFileInfo {
  language: string | null;
}

export async function listFiles(ctx: ProjectContext): Promise<FileListing[]> {
  const { data, error } = await ctx.supabase
    .from("project_files")
    .select("path, size_bytes, updated_at, language")
    .eq("project_id", ctx.project.id)
    .order("path");
  if (error) throw dbError("Could not list files", error);
  return data.map((row) => ({
    path: row.path,
    sizeBytes: row.size_bytes ?? 0,
    updatedAt: row.updated_at,
    language: row.language,
  }));
}

export interface FileWithContent {
  path: string;
  content: string;
  updatedAt: string;
}

export async function readFile(ctx: ProjectContext, path: string): Promise<FileWithContent | null> {
  const { data, error } = await ctx.supabase
    .from("project_files")
    .select("path, content, updated_at")
    .eq("project_id", ctx.project.id)
    .eq("path", path)
    .maybeSingle();
  if (error) throw dbError(`Could not read ${path}`, error);
  return data ? { path: data.path, content: data.content, updatedAt: data.updated_at } : null;
}

/** Search reads at most this many bytes of files, to keep requests quick. */
const SEARCH_BYTE_BUDGET = 8 * 1024 * 1024;

export async function readFilesForSearch(ctx: ProjectContext): Promise<SearchableFile[]> {
  const listing = await listFiles(ctx);
  // Smallest files first, until the byte budget is used up.
  const chosen: string[] = [];
  let budget = SEARCH_BYTE_BUDGET;
  for (const file of [...listing].sort((a, b) => a.sizeBytes - b.sizeBytes)) {
    if (file.sizeBytes > budget) break;
    budget -= file.sizeBytes;
    chosen.push(file.path);
  }
  if (chosen.length === 0) return [];
  const { data, error } = await ctx.supabase
    .from("project_files")
    .select("path, content")
    .eq("project_id", ctx.project.id)
    .in("path", chosen);
  if (error) throw dbError("Could not search files", error);
  return data;
}

export async function createFile(ctx: ProjectContext, path: string, content: string): Promise<FileWithContent> {
  const { data, error } = await ctx.supabase
    .from("project_files")
    .insert({
      project_id: ctx.project.id,
      user_id: ctx.user.id,
      path,
      content,
      language: languageFromPath(path),
    })
    .select("path, content, updated_at")
    .single();
  if (error) throw dbError(`Could not create ${path}`, error);
  return { path: data.path, content: data.content, updatedAt: data.updated_at };
}

/**
 * Save new content. `expectedUpdatedAt` makes the save conditional: if the
 * file changed since the browser loaded it (another tab, an applied AI
 * proposal), nothing is written and the user is told, instead of silently
 * overwriting someone's work. Pass null to skip the check.
 */
export async function saveFile(
  ctx: ProjectContext,
  path: string,
  content: string,
  expectedUpdatedAt: string | null,
): Promise<FileWithContent> {
  let query = ctx.supabase
    .from("project_files")
    .update({ content })
    .eq("project_id", ctx.project.id)
    .eq("path", path);
  if (expectedUpdatedAt) query = query.eq("updated_at", expectedUpdatedAt);
  const { data, error } = await query.select("path, content, updated_at").maybeSingle();
  if (error) throw dbError(`Could not save ${path}`, error);
  if (!data) {
    const exists = await readFile(ctx, path);
    throw exists
      ? new WorkspaceError(`${path} was changed somewhere else since you opened it. Reload it before saving.`, "conflict")
      : new WorkspaceError(`${path} no longer exists.`, "not_found");
  }
  return { path: data.path, content: data.content, updatedAt: data.updated_at };
}

/**
 * Rename a file or a whole folder in one database statement (see the
 * 20261214200000_workspace_rename_path.sql migration), so a folder rename
 * can't stop halfway.
 */
export async function renamePath(ctx: ProjectContext, from: string, to: string): Promise<number> {
  // The generated database types don't know this function yet (it lives in
  // the workspace's own migration), so we describe its shape here.
  type RenameRpc = (
    fn: "rename_project_path",
    args: { p_project_id: string; p_from: string; p_to: string },
  ) => PromiseLike<{ data: number | null; error: { code?: string; message: string } | null }>;
  const rpc = ctx.supabase.rpc.bind(ctx.supabase) as unknown as RenameRpc;
  const { data, error } = await rpc("rename_project_path", {
    p_project_id: ctx.project.id,
    p_from: from,
    p_to: to,
  });
  if (error) {
    if (error.code === "PGRST202") {
      throw new WorkspaceError(
        "Renaming needs the workspace database update. Run supabase/migrations/20261214200000_workspace_rename_path.sql in the Supabase SQL Editor.",
        "database",
      );
    }
    throw dbError(`Could not rename ${from}`, error);
  }
  if (!data) throw new WorkspaceError(`${from} was not found.`, "not_found");
  return data;
}

/** Delete exactly these paths (one statement: all or nothing). */
export async function deletePaths(ctx: ProjectContext, paths: string[]): Promise<number> {
  if (paths.length === 0) return 0;
  const { data, error } = await ctx.supabase
    .from("project_files")
    .delete()
    .eq("project_id", ctx.project.id)
    .in("path", paths)
    .select("path");
  if (error) throw dbError("Could not delete", error);
  return data.length;
}

/** The AI tools' view of the project (read-only). */
export function createSupabaseFileStore(ctx: ProjectContext): WorkspaceFileStore {
  return {
    listFiles: () => listFiles(ctx),
    readFile: async (path) => (await readFile(ctx, path))?.content ?? null,
    readFilesForSearch: () => readFilesForSearch(ctx),
  };
}
