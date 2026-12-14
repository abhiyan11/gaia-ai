import { CodeXml, Cpu, FolderPlus, MessageSquare, MessageSquarePlus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ChatComposer } from "@/components/chat-composer";
import { EmptyState, Panel } from "@/components/page-shell";
import { RoadmapList } from "@/components/roadmap-list";
import { StrataChain, StrataChainSkeleton } from "@/components/strata-chain";
import { Button } from "@/components/ui/button";
import { getProviderStatuses } from "@/lib/ai/provider-status";
import { listRecentConversations } from "@/lib/data/conversations";
import { listProjects } from "@/lib/data/projects";
import { formatRelative } from "@/lib/format";
import { NewProjectDialog } from "@/components/projects/project-forms";

export default function DashboardPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-14">
      {/* Start: the main thing you do in Gaia */}
      <section className="max-w-3xl">
        <h1 className="type-chisel text-[2rem] leading-[1.1] font-semibold sm:text-[2.75rem]">
          What should we work on?
        </h1>
        <p className="mt-3 max-w-xl text-[0.95rem] leading-relaxed text-muted-foreground">
          Every model you connect reads the same chats, projects and files, so
          you can switch providers mid-task without starting over.
        </p>
        <ChatComposer className="mt-7" />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/chat">
              <MessageSquarePlus />
              New chat
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/workspace">
              <CodeXml />
              Coding workspace
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/models">
              <Cpu />
              Model manager
            </Link>
          </Button>
        </div>
      </section>

      <div className="mt-12 grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <div className="space-y-6">
          {/* The key check runs per request, so it streams in after the page shell. */}
          <Suspense
            fallback={
              <Panel title="Routing order" description="Checking which providers have a key…">
                <StrataChainSkeleton />
              </Panel>
            }
          >
            <RoutingOrderPanel />
          </Suspense>

          <Panel title="Recent conversations">
            <Suspense fallback={<ListSkeleton />}>
              <RecentChats />
            </Suspense>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Projects">
            <Suspense fallback={<ListSkeleton />}>
              <RecentProjects />
            </Suspense>
          </Panel>

          <Panel title="Build progress">
            <RoadmapList />
          </Panel>
        </div>
      </div>
    </div>
  );
}

async function RoutingOrderPanel() {
  const providers = await getProviderStatuses();
  const readyCount = providers.filter((p) => p.hasKey).length;

  return (
    <Panel
      title="Routing order"
      description={
        readyCount === 0
          ? "Gaia tries these providers from top to bottom. No keys are set yet, so every layer is skipped."
          : `Gaia tries these providers from top to bottom. ${readyCount} of ${providers.length} have a key.`
      }
    >
      <StrataChain providers={providers} />
      <Button asChild variant="link" className="mt-3 h-auto px-0">
        <Link href="/models">Set up providers</Link>
      </Button>
    </Panel>
  );
}

async function RecentChats() {
  const chats = await listRecentConversations(6);
  if (chats.length === 0) {
    return (
      <EmptyState icon={MessageSquare} title="No conversations yet">
        Ask something above, or start a chat from a project so it shares that
        project&apos;s instructions and files.
      </EmptyState>
    );
  }
  return (
    <ul className="-my-1 divide-y">
      {chats.map((chat) => (
        <li key={chat.id}>
          <Link href={`/chat/${chat.id}`} className="flex items-baseline justify-between gap-3 py-2.5 text-sm hover:text-primary">
            <span className="truncate font-medium">{chat.title}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{formatRelative(chat.last_message_at)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

async function RecentProjects() {
  const projects = (await listProjects()).slice(0, 5);
  if (projects.length === 0) {
    return (
      <EmptyState icon={FolderPlus} title="No projects yet" action={<NewProjectDialog variant="outline" />}>
        A project holds instructions, files and memory that every model shares.
      </EmptyState>
    );
  }
  return (
    <>
      <ul className="-my-1 divide-y">
        {projects.map((project) => (
          <li key={project.id}>
            <Link href={`/projects/${project.id}`} className="block py-2.5 text-sm hover:text-primary">
              <span className="block truncate font-medium">{project.name}</span>
              <span className="block text-xs text-muted-foreground">Updated {formatRelative(project.updated_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Button asChild variant="link" className="mt-2 h-auto px-0">
        <Link href="/projects">All projects</Link>
      </Button>
    </>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-8 animate-pulse rounded-md bg-muted" />
      ))}
    </div>
  );
}
