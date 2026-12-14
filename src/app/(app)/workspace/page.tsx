import { ArrowRight, FolderPlus, PlugZap, SquareCode } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState, PageShell, Panel } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { listMyProjects } from "@/lib/workspace/files.server";

export const metadata: Metadata = { title: "Coding workspace" };

/**
 * /workspace: pick which project to open in the coding workspace.
 * The project list reads the signed-in user, so it sits inside <Suspense>
 * (Cache Components streams it in after the static page shell).
 */
export default function WorkspacePickerPage() {
  return (
    <PageShell
      title="Coding workspace"
      description="Pick a project to edit its files with an AI that reads them first and proposes changes you approve or reject."
      actions={
        <Button asChild variant="outline">
          <Link href="/projects">
            <FolderPlus /> Manage projects
          </Link>
        </Button>
      }
    >
      <Panel title="Open a project">
        <Suspense fallback={<ProjectListSkeleton />}>
          <ProjectList />
        </Suspense>
      </Panel>
      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
        AI-generated code is never run on Gaia&apos;s server. Web pages preview
        in a locked-down sandbox inside your browser.
      </p>
    </PageShell>
  );
}

async function ProjectList() {
  if (!isSupabaseConfigured()) {
    return (
      <EmptyState
        icon={PlugZap}
        title="Connect the database first"
        action={
          <Button asChild size="sm">
            <Link href="/setup">Open setup</Link>
          </Button>
        }
      >
        Projects and their files are stored in Supabase. Add your Supabase
        keys to .env.local (the Setup page shows how), then sign in.
      </EmptyState>
    );
  }

  // Sends visitors to /login (requireUser inside).
  const projects = await listMyProjects();

  if (projects.length === 0) {
    return (
      <EmptyState
        icon={FolderPlus}
        title="No projects yet"
        action={
          <Button asChild size="sm">
            <Link href="/projects">Create a project</Link>
          </Button>
        }
      >
        The workspace edits a project&apos;s files. Create your first project,
        then come back here to open it.
      </EmptyState>
    );
  }

  return (
    <ul className="divide-y">
      {projects.map((project) => (
        <li key={project.id}>
          <Link
            href={`/workspace/${project.id}`}
            className="group flex items-center gap-3 rounded-lg px-2 py-3 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SquareCode className="size-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{project.name}</span>
              {project.description ? (
                <span className="block truncate text-sm text-muted-foreground">{project.description}</span>
              ) : null}
            </span>
            <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ProjectListSkeleton() {
  return (
    <div className="space-y-3" aria-label="Loading projects">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-2/3" />
    </div>
  );
}
