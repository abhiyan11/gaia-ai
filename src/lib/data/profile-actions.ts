"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface ProfileFormState {
  error?: string;
  saved?: boolean;
}

const schema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, { error: "Enter a name." })
    .max(80, { error: "Use 80 characters or fewer." }),
});

export async function updateProfile(_prev: ProfileFormState, formData: FormData): Promise<ProfileFormState> {
  const user = await requireUser();
  const parsed = schema.safeParse({ displayName: formData.get("displayName") ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("profiles")
    .update({ display_name: parsed.data.displayName })
    .eq("id", user.id);
  if (error) return { error: `Could not save: ${error.message}` };

  revalidatePath("/", "layout");
  return { saved: true };
}
