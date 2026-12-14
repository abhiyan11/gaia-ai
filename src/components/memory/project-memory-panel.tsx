import { Badge } from "@/components/ui/badge";
import { formatRelative } from "@/lib/format";
import { listProjectMemory } from "@/lib/memory/project-memory";

import { AddMemoryForm, DeleteMemoryButton } from "./memory-controls";

/**
 * Notes Gaia remembers for a project and shows every model.
 * Reads the database, so render it inside <Suspense>.
 */
export async function ProjectMemoryPanel({ projectId }: { projectId: string }) {
  let entries;
  try {
    entries = await listProjectMemory(projectId);
  } catch (error) {
    return (
      <p className="text-sm text-destructive">
        {error instanceof Error ? error.message : "Could not load project memory."}
      </p>
    );
  }
  return (
    <div className="space-y-4">
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No notes yet. Gaia saves decisions from project chats here, or you can add one.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {entries.map((entry) => (
            <li key={entry.id} className="flex items-start gap-3 p-3">
              <Badge variant="secondary" className="mt-0.5 capitalize">{entry.kind.replace("_", " ")}</Badge>
              <div className="min-w-0 flex-1">
                <p className="text-sm leading-relaxed break-words">{entry.content}</p>
                <p className="mt-1 text-xs text-muted-foreground">{formatRelative(entry.created_at)}</p>
              </div>
              <DeleteMemoryButton id={entry.id} projectId={projectId} />
            </li>
          ))}
        </ul>
      )}
      <AddMemoryForm projectId={projectId} />
    </div>
  );
}
