"use client";

import { Ellipsis, FolderKanban, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";

import { deleteConversationAction, renameConversationAction } from "@/app/(app)/chat/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Chat title with rename and delete. Shown once the chat exists. */
export function ConversationHeader({
  conversationId,
  title,
  project,
}: {
  conversationId: string | null;
  title: string | null;
  project: { id: string; name: string } | null;
}) {
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [draft, setDraft] = useState(title ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!conversationId && !project) return null;

  function rename() {
    if (!conversationId) return;
    startTransition(async () => {
      const result = await renameConversationAction(conversationId, draft);
      if (result.error) setError(result.error);
      else setRenameOpen(false);
    });
  }

  function remove() {
    if (!conversationId) return;
    startTransition(async () => {
      const result = await deleteConversationAction(conversationId);
      if (result?.error) setError(result.error);
    });
  }

  return (
    <div className="flex min-h-12 items-center gap-2 border-b py-2">
      <div className="min-w-0 flex-1">
        {project ? (
          <Link
            href={`/projects/${project.id}`}
            className="inline-flex max-w-full items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <FolderKanban className="size-3.5 shrink-0" />
            <span className="truncate">{project.name}</span>
          </Link>
        ) : null}
        <h1 className="truncate text-[0.95rem] font-semibold">{title ?? "New chat"}</h1>
      </div>

      {conversationId ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Chat options">
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() => {
                setDraft(title ?? "");
                setError(null);
                setRenameOpen(true);
              }}
            >
              <Pencil />
              Rename
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => {
                setError(null);
                setDeleteOpen(true);
              }}
            >
              <Trash2 />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              rename();
            }}
          >
            <DialogHeader>
              <DialogTitle>Rename chat</DialogTitle>
              <DialogDescription>The new name shows in the sidebar.</DialogDescription>
            </DialogHeader>
            <div className="my-4 grid gap-2">
              <Label htmlFor="chat-title">Title</Label>
              <Input id="chat-title" value={draft} maxLength={200} onChange={(e) => setDraft(e.target.value)} autoFocus />
              {error ? <p className="text-sm text-destructive">{error}</p> : null}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenameOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || !draft.trim()}>
                {pending ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
            <AlertDialogDescription>
              Its messages are deleted for good. Usage statistics are kept. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending}
              onClick={(event) => {
                event.preventDefault();
                remove();
              }}
            >
              {pending ? "Deleting…" : "Delete chat"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
