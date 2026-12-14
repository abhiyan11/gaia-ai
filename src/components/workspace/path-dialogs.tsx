"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { normalizePathInput, validatePath } from "@/lib/workspace/paths";

/**
 * Dialogs used by the file explorer: one text box for "new file", "new
 * folder" and "rename", and a confirmation for deleting.
 */

export interface PathDialogRequest {
  title: string;
  description: string;
  label: string;
  initialValue: string;
  submitLabel: string;
  /** Extra check (e.g. "already exists"). Return an error or null. */
  check?: (path: string) => string | null;
  /** Do the work; return an error message to keep the dialog open. */
  onSubmit: (path: string) => Promise<string | null>;
}

export function PathDialog({ request, onClose }: { request: PathDialogRequest | null; onClose: () => void }) {
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {/* Keyed so the form state resets for each new request. */}
        {request ? <PathForm key={`${request.title}:${request.initialValue}`} request={request} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function PathForm({ request, onClose }: { request: PathDialogRequest; onClose: () => void }) {
  const [value, setValue] = useState(request.initialValue);
  const [touched, setTouched] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const path = normalizePathInput(value);
  const validation = validatePath(path);
  const problem = !validation.ok ? validation.error : (request.check?.(path) ?? null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (problem || pending) return;
    setPending(true);
    setServerError(null);
    const error = await request.onSubmit(path);
    setPending(false);
    if (error) setServerError(error);
    else onClose();
  }

  const shownError = serverError ?? (touched ? problem : null);

  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{request.title}</DialogTitle>
        <DialogDescription>{request.description}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Label htmlFor="workspace-path">{request.label}</Label>
        <Input
          id="workspace-path"
          value={value}
          autoFocus
          spellCheck={false}
          autoComplete="off"
          className="font-mono"
          aria-invalid={Boolean(shownError)}
          aria-describedby="workspace-path-error"
          onChange={(e) => {
            setValue(e.target.value);
            setServerError(null);
            setTouched(true);
          }}
          onFocus={(e) => {
            // Select the name part (not the folder or extension) for quick renames.
            const slash = e.target.value.lastIndexOf("/") + 1;
            const dot = e.target.value.lastIndexOf(".");
            e.target.setSelectionRange(slash, dot > slash ? dot : e.target.value.length);
          }}
        />
        <p id="workspace-path-error" role="alert" className="min-h-5 text-sm text-destructive">
          {shownError}
        </p>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || (touched && Boolean(problem))}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          {request.submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

export interface DeleteRequest {
  target: string;
  kind: "file" | "folder";
  /** Every file that will be deleted (shown to the user, then re-checked on the server). */
  paths: string[];
  onConfirm: () => Promise<string | null>;
}

export function DeleteDialog({ request, onClose }: { request: DeleteRequest | null; onClose: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm(event: React.MouseEvent) {
    // Keep the dialog open until the server answers.
    event.preventDefault();
    if (!request || pending) return;
    setPending(true);
    setError(null);
    const problem = await request.onConfirm();
    setPending(false);
    if (problem) setError(problem);
    else onClose();
  }

  const shown = request?.paths.slice(0, 8) ?? [];
  const more = (request?.paths.length ?? 0) - shown.length;

  return (
    <AlertDialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open && !pending) {
          setError(null);
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Delete {request?.kind === "folder" ? "folder" : "file"} “{request?.target}”?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {request?.kind === "folder"
              ? `This permanently deletes ${request.paths.length} file${request.paths.length === 1 ? "" : "s"} from the project. It can't be undone.`
              : "This permanently deletes the file from the project. It can't be undone."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {request?.kind === "folder" ? (
          <ul className="max-h-40 overflow-auto rounded-md border bg-muted/40 p-2 font-mono text-xs">
            {shown.map((p) => (
              <li key={p} className="truncate">
                {p}
              </li>
            ))}
            {more > 0 ? <li className="text-muted-foreground">…and {more} more</li> : null}
          </ul>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={confirm} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
}

/** Simple yes/no question (e.g. "discard unsaved changes?"). */
export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | null; onClose: () => void }) {
  return (
    <AlertDialog open={request !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{request?.title}</AlertDialogTitle>
          <AlertDialogDescription>{request?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={request?.destructive ? "destructive" : "default"}
            onClick={() => {
              request?.onConfirm();
              onClose();
            }}
          >
            {request?.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
