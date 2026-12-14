"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { addMemoryAction, deleteMemoryAction } from "@/lib/memory/actions";

export function DeleteMemoryButton({ id, projectId }: { id: string; projectId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Delete this note"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await deleteMemoryAction(id, projectId);
          if (result.error) toast.error(result.error);
          else router.refresh();
        })
      }
    >
      <Trash2 className="size-4" />
    </Button>
  );
}

export function AddMemoryForm({ projectId }: { projectId: string }) {
  const [kind, setKind] = useState("decision");
  const [content, setContent] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await addMemoryAction({ projectId, kind, content });
          if (result.error) return void toast.error(result.error);
          setContent("");
          router.refresh();
        });
      }}
    >
      <div className="flex gap-2">
        <label className="sr-only" htmlFor="memory-kind">Kind</label>
        <select
          id="memory-kind"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          className="h-9 rounded-md border bg-background px-2 text-sm"
        >
          <option value="decision">Decision</option>
          <option value="fact">Fact</option>
          <option value="change">Change</option>
        </select>
        <Button type="submit" size="sm" disabled={pending || !content.trim()}>
          {pending ? "Saving…" : "Add note"}
        </Button>
      </div>
      <Textarea
        aria-label="Note"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="e.g. We use Tailwind, not CSS modules."
        rows={2}
      />
    </form>
  );
}
