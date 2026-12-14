"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { projectIdSchema } from "./projects";

/**
 * Server Actions that change projects. Each one re-checks the user and
 * validates every field; never trust what the browser sends.
 */

export interface ProjectFormState {
  error?: string;
  saved?: boolean;
}

const projectFields = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: "Give the project a name." })
    .max(80, { error: "Keep the name to 80 characters or fewer." }),
  description: z.string().trim().max(500, { error: "Keep the description to 500 characters or fewer." }),
  instructions: z
    .string()
    .trim()
    .max(20000, { error: "Instructions can be up to 20,000 characters." }),
});

function readFields(formData: FormData) {
  return projectFields.safeParse({
    name: formData.get("name") ?? "",
    description: formData.get("description") ?? "",
    instructions: formData.get("instructions") ?? "",
  });
}

export async function createProject(_prev: ProjectFormState, formData: FormData): Promise<ProjectFormState> {
  await requireUser();
  const parsed = readFields(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("projects").insert(parsed.data).select("id").single();
  if (error) return { error: `Could not create the project: ${error.message}` };

  revalidatePath("/", "layout");
  redirect(`/projects/${data.id}`);
}

export async function updateProject(_prev: ProjectFormState, formData: FormData): Promise<ProjectFormState> {
  await requireUser();
  const id = projectIdSchema.safeParse(formData.get("id"));
  if (!id.success) return { error: id.error.issues[0]?.message };
  const parsed = readFields(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("projects")
    .update(parsed.data)
    .eq("id", id.data)
    .select("id");
  if (error) return { error: `Could not save: ${error.message}` };
  if (data.length === 0) return { error: "This project no longer exists, or it isn't yours." };

  revalidatePath("/", "layout");
  return { saved: true };
}

export async function deleteProject(formData: FormData): Promise<void> {
  await requireUser();
  const id = projectIdSchema.safeParse(formData.get("id"));
  if (!id.success) throw new Error("That project link is not valid.");

  const supabase = await createSupabaseServerClient();
  // Files and memory are deleted with it; chats stay, detached (see migration).
  const { error } = await supabase.from("projects").delete().eq("id", id.data);
  if (error) throw new Error(`Could not delete the project: ${error.message}`);

  revalidatePath("/", "layout");
  redirect("/projects");
}
