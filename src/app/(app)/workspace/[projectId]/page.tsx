import { PlugZap } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { EmptyState, PageShell } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Workspace } from "@/components/workspace/workspace";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { listFiles, openProject, WorkspaceError } from "@/lib/workspace/files.server";

export const metadata: Metadata = { title: "Coding workspace" };

/**
 * /workspace/[projectId]: the coding workspace for one project.
 *
 * This component is NOT async: it passes the params promise down so the
 * page frame renders immediately, and only <ProjectWorkspace> (which reads
 * the user and the database) waits inside <Suspense>.
 */
export default function WorkspaceProjectPage({ params }: PageProps<"/workspace/[projectId]">) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <ProjectWorkspace params={params} />
    </Suspense>
  );
}

async function ProjectWorkspace({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;

  if (!isSupabaseConfigured()) {
    return (
      <PageShell title="Coding workspace">
        <EmptyState
          icon={PlugZap}
          title="Connect the database first"
          action={
            <Button asChild size="sm">
              <Link href="/setup">Open setup</Link>
            </Button>
          }
        >
          Project files are stored in Supabase. Add your Supabase keys to
          .env.local (the Setup page shows how), then sign in.
        </EmptyState>
      </PageShell>
    );
  }

  // Load first (outside any JSX), so "not found" can become a 404 page.
  const loaded = await loadWorkspace(projectId);
  return <Workspace project={loaded.project} initialFiles={loaded.files} />;
}

async function loadWorkspace(projectId: string) {
  try {
    const ctx = await openProject(projectId);
    const files = await listFiles(ctx);
    return {
      project: { id: ctx.project.id, name: ctx.project.name },
      files: files.map((f) => ({ path: f.path, sizeBytes: f.sizeBytes, updatedAt: f.updatedAt })),
    };
  } catch (error) {
    if (error instanceof WorkspaceError && error.code === "not_found") notFound();
    throw error;
  }
}

function WorkspaceSkeleton() {
  return (
    <div className="grid h-[calc(100svh-3.5rem)] grid-cols-[15rem_1fr] gap-px bg-border" aria-label="Loading workspace">
      <div className="space-y-2 bg-background p-3">
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-5/6" />
        <Skeleton className="h-5 w-4/6" />
      </div>
      <div className="bg-background p-3">
        <Skeleton className="h-full w-full" />
      </div>
    </div>
  );
}
