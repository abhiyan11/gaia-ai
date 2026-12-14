"use client";

import { CircleAlert, FolderPlus, Trash2 } from "lucide-react";
import { useActionState, useEffect } from "react";
import { useFormStatus } from "react-dom";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  createProject,
  deleteProject,
  updateProject,
  type ProjectFormState,
} from "@/lib/data/project-actions";

function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="flex gap-2 text-sm leading-relaxed text-destructive">
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      {message}
    </p>
  );
}

/** "New project" button that opens a short form in a dialog. */
export function NewProjectDialog({ variant = "default" }: { variant?: "default" | "outline" }) {
  const [state, formAction, pending] = useActionState<ProjectFormState, FormData>(createProject, {});

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant={variant}>
          <FolderPlus />
          New project
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>
            You can add instructions and files after creating it.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="new-project-name">Name</Label>
            <Input id="new-project-name" name="name" required maxLength={80} autoFocus />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-project-description">
              Description <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea id="new-project-description" name="description" maxLength={500} rows={3} />
          </div>
          <FormError message={state.error} />
          <Button type="submit" disabled={pending}>
            {pending ? "Creating…" : "Create project"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Edit a project's name, description and AI instructions. */
export function ProjectSettingsForm({
  project,
}: {
  project: { id: string; name: string; description: string; instructions: string };
}) {
  const [state, formAction, pending] = useActionState<ProjectFormState, FormData>(updateProject, {});

  useEffect(() => {
    if (state.saved) toast.success("Project saved");
  }, [state]);

  return (
    <form action={formAction} className="grid gap-5">
      <input type="hidden" name="id" value={project.id} />
      <div className="grid gap-1.5">
        <Label htmlFor="project-name">Name</Label>
        <Input id="project-name" name="name" required maxLength={80} defaultValue={project.name} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="project-description">Description</Label>
        <Textarea
          id="project-description"
          name="description"
          maxLength={500}
          rows={2}
          defaultValue={project.description}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="project-instructions">Instructions for the AI</Label>
        <p id="instructions-hint" className="text-sm leading-relaxed text-muted-foreground">
          Every model reads these before answering in this project: your stack,
          coding style, rules, what to avoid.
        </p>
        <Textarea
          id="project-instructions"
          name="instructions"
          maxLength={20000}
          rows={9}
          aria-describedby="instructions-hint"
          defaultValue={project.instructions}
          placeholder="Example: This is a Next.js app using TypeScript and Tailwind. Prefer small components. Explain changes in simple language."
          className="font-mono text-[0.85rem] leading-relaxed"
        />
      </div>
      <FormError message={state.error} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

function DeleteSubmit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="destructive" disabled={pending}>
      {pending ? "Deleting…" : "Delete project"}
    </Button>
  );
}

/** Delete, behind a confirmation that says exactly what will be lost. */
export function DeleteProjectButton({ id, name }: { id: string; name: string }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive">
          <Trash2 />
          Delete project
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete &ldquo;{name}&rdquo;?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently deletes the project, its files and its memory. Its
            chats are kept but no longer linked to a project. This can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form action={deleteProject}>
          <input type="hidden" name="id" value={id} />
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
            <DeleteSubmit />
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
