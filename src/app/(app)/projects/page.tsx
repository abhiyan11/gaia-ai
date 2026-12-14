import { FolderPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { EmptyState, PageShell } from "@/components/page-shell";
import { NewProjectDialog } from "@/components/projects/project-forms";
import { listProjects } from "@/lib/data/projects";
import { formatRelative } from "@/lib/format";

export const metadata: Metadata = { title: "Projects" };

export default function ProjectsPage() {
  return (
    <PageShell
      title="Projects"
      description="A project is shared ground for every model: switch providers and the new one sees the same instructions, files and history."
      actions={<NewProjectDialog />}
    >
      <Suspense fallback={<ProjectListSkeleton />}>
        <ProjectList />
      </Suspense>
    </PageShell>
  );
}

async function ProjectList() {
  const projects = await listProjects();

  if (projects.length === 0) {
    return (
      <div className="rounded-xl border bg-card p-6">
        <EmptyState icon={FolderPlus} title="No projects yet" action={<NewProjectDialog variant="outline" />}>
          Create one for each app or piece of work. Give it instructions once,
          and every model follows them.
        </EmptyState>
      </div>
    );
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {projects.map((project) => (
        <li key={project.id}>
          <Link
            href={`/projects/${project.id}`}
            className="flex h-full flex-col rounded-xl border bg-card p-5 outline-none transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="font-semibold">{project.name}</span>
            <span className="mt-1 line-clamp-2 flex-1 text-sm leading-relaxed text-muted-foreground">
              {project.description || "No description"}
            </span>
            <span className="mt-4 text-xs text-muted-foreground">
              Updated {formatRelative(project.updated_at)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ProjectListSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading projects">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-32 animate-pulse rounded-xl border bg-card" />
      ))}
    </div>
  );
}
