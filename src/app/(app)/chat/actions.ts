"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth/session";
import {
  conversationIdSchema,
  conversationTitleSchema,
  deleteConversation,
  renameConversation,
} from "@/lib/data/conversations";

/**
 * Server Actions for the chat header. Each re-checks the user and validates
 * its input; the browser is never trusted.
 */

export async function renameConversationAction(id: string, title: string): Promise<{ error?: string }> {
  await requireUser();
  const parsedId = conversationIdSchema.safeParse(id);
  if (!parsedId.success) return { error: parsedId.error.issues[0]?.message };
  const parsedTitle = conversationTitleSchema.safeParse(title);
  if (!parsedTitle.success) return { error: parsedTitle.error.issues[0]?.message };
  try {
    await renameConversation(parsedId.data, parsedTitle.data);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not rename the chat." };
  }
  // The sidebar lists chat titles, so refresh the whole layout.
  revalidatePath("/", "layout");
  return {};
}

export async function deleteConversationAction(id: string): Promise<{ error?: string }> {
  await requireUser();
  const parsedId = conversationIdSchema.safeParse(id);
  if (!parsedId.success) return { error: parsedId.error.issues[0]?.message };
  try {
    await deleteConversation(parsedId.data);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not delete the chat." };
  }
  revalidatePath("/", "layout");
  redirect("/chat");
}
