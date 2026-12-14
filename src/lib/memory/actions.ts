"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import { projectIdSchema } from "@/lib/data/projects";

import { addProjectMemory, deleteProjectMemory, memoryIdSchema } from "./project-memory";

// Server Actions for the project memory panel. RLS limits rows to the signed-in user.

const addSchema = z.object({
  projectId: projectIdSchema,
  kind: z.enum(["decision", "fact", "change"], { error: "Pick decision, fact or change." }),
  content: z.string().trim().min(1, { error: "Write the note first." }).max(2000, { error: "Keep notes under 2000 characters." }),
});

export async function addMemoryAction(input: unknown): Promise<{ error?: string }> {
  await requireUser();
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  try {
    await addProjectMemory(parsed.data);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not save the note." };
  }
  revalidatePath(`/projects/${parsed.data.projectId}`);
  return {};
}

export async function deleteMemoryAction(id: string, projectId: string): Promise<{ error?: string }> {
  await requireUser();
  const parsedId = memoryIdSchema.safeParse(id);
  const parsedProject = projectIdSchema.safeParse(projectId);
  if (!parsedId.success || !parsedProject.success) return { error: "That memory note link is not valid." };
  try {
    await deleteProjectMemory(parsedId.data);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not delete the note." };
  }
  revalidatePath(`/projects/${parsedProject.data}`);
  return {};
}
