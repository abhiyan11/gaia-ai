import "server-only";

import { notFound } from "next/navigation";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import type { Tables } from "@/lib/database.types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Reading projects. Every function checks the signed-in user first;
 * Row Level Security in the database is the second lock.
 */

export type Project = Tables<"projects">;
export type ProjectSummary = Pick<Project, "id" | "name" | "description" | "updated_at">;

export const projectIdSchema = z.uuid({ error: "That project link is not valid." });

export async function listProjects(): Promise<ProjectSummary[]> {
  await requireUser();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, description, updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(`Could not load projects: ${error.message}`);
  return data;
}

/** One project, or the 404 page if it doesn't exist or isn't yours. */
export async function getProject(id: string): Promise<Project> {
  await requireUser();
  if (!projectIdSchema.safeParse(id).success) notFound();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("projects").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not load the project: ${error.message}`);
  if (!data) notFound();
  return data;
}
