import { ArrowLeft, CodeXml, MessageSquare, MessageSquarePlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ProjectMemoryPanel } from "@/components/memory/project-memory-panel";
import { EmptyState, Panel } from "@/components/page-shell";
import { DeleteProjectButton, ProjectSettingsForm } from "@/components/projects/project-forms";
import { Button } from "@/components/ui/button";
import { listProjectConversations } from "@/lib/data/conversations";
import { getProject } from "@/lib/data/projects";
import { formatRelative } from "@/lib/format";

export const metadata: Metadata = { title: "Project" };

/**
 * `params` comes from the URL at request time, so the page reads it inside
 * <Suspense>; the back link and frame render instantly.
 */
export default function ProjectPage({ params }: PageProps<"/projects/[id]">) {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-12">
      <Link
        href="/projects"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        All projects
      </Link>
      <Suspense fallback={<ProjectSkeleton />}>
        <ProjectDetail params={params} />
      </Suspense>
    </div>
  );
}

async function ProjectDetail({ params }: { params: PageProps<"/projects/[id]">["params"] }) {
  const { id } = await params;
  const project = await getProject(id);

  return (
    <>
      <div className="mt-4 mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="type-chisel truncate text-3xl font-semibold sm:text-[2.25rem] sm:leading-tight">
            {project.name}
          </h1>
          {project.description ? (
            <p className="mt-2 max-w-2xl leading-relaxed text-muted-foreground">{project.description}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href={`/workspace/${project.id}`}>
              <CodeXml />
              Open workspace
            </Link>
          </Button>
          <Button asChild>
            <Link href={`/chat?project=${project.id}`}>
              <MessageSquarePlus />
              New chat here
            </Link>
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Panel title="Project settings">
            <ProjectSettingsForm project={project} />
          </Panel>

          <Panel
            title="Project memory"
            description="Notes every model sees in this project's chats and workspace, whichever provider answers."
          >
            <Suspense fallback={<div className="h-24 animate-pulse rounded-md bg-muted" />}>
              <ProjectMemoryPanel projectId={project.id} />
            </Suspense>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Chats in this project">
            <Suspense fallback={<div className="h-16 animate-pulse rounded-md bg-muted" />}>
              <ProjectChats projectId={project.id} />
            </Suspense>
          </Panel>

          <Panel
            title="Delete project"
            description="Removes the project with its files and memory. Chats are kept."
          >
            <DeleteProjectButton id={project.id} name={project.name} />
          </Panel>
        </div>
      </div>
    </>
  );
}

async function ProjectChats({ projectId }: { projectId: string }) {
  const chats = await listProjectConversations(projectId);
  if (chats.length === 0) {
    return (
      <EmptyState icon={MessageSquare} title="No chats yet">
        Chats started from this project share its instructions, files and memory.
      </EmptyState>
    );
  }
  return (
    <ul className="-my-1 divide-y">
      {chats.map((chat) => (
        <li key={chat.id}>
          <Link
            href={`/chat/${chat.id}`}
            className="flex items-baseline justify-between gap-3 py-2.5 text-sm hover:text-primary"
          >
            <span className="truncate font-medium">{chat.title}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{formatRelative(chat.last_message_at)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ProjectSkeleton() {
  return (
    <div className="mt-4" aria-busy="true" aria-label="Loading project">
      <div className="mb-8 h-10 w-64 animate-pulse rounded-md bg-muted" />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="h-96 animate-pulse rounded-xl border bg-card" />
        <div className="h-48 animate-pulse rounded-xl border bg-card" />
      </div>
    </div>
  );
}
