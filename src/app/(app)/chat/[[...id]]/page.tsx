import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ChatScreen } from "@/components/chat/chat-view";
import { turnsFromMessages } from "@/components/chat/stream-state";
import { Skeleton } from "@/components/ui/skeleton";
import { getProviderAvailability } from "@/lib/ai/availability";
import { requireUser } from "@/lib/auth/session";
import { conversationIdSchema, getConversation } from "@/lib/data/conversations";
import { listMessages } from "@/lib/data/messages";
import { projectIdSchema } from "@/lib/data/projects";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Chat" };

/**
 * One page for every chat address:
 *   /chat                    a new chat
 *   /chat?project=<id>       a new chat inside a project
 *   /chat/<conversationId>   an existing chat with its history
 * Using one page means a new chat keeps its place on screen when its
 * address changes to /chat/<id> after the first reply.
 */
export default function ChatPage({ params, searchParams }: PageProps<"/chat/[[...id]]">) {
  return (
    // Reading the user, the database and the URL happens per request, so it
    // streams in behind this boundary (required with Cache Components).
    <Suspense fallback={<ChatSkeleton />}>
      <ChatLoader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ChatLoader({
  params,
  searchParams,
}: {
  params: PageProps<"/chat/[[...id]]">["params"];
  searchParams: PageProps<"/chat/[[...id]]">["searchParams"];
}) {
  await requireUser();
  const [{ id: segments }, query] = await Promise.all([params, searchParams]);
  if (segments && segments.length > 1) notFound();

  const db = await createSupabaseServerClient();
  const ctx = { db };
  const providersPromise = getProviderAvailability(db);
  const conversationId = segments?.[0] ?? null;

  if (conversationId) {
    if (!conversationIdSchema.safeParse(conversationId).success) notFound();
    const conversation = await getConversation(conversationId, ctx);
    if (!conversation) notFound();
    const [messages, project, providers] = await Promise.all([
      listMessages(conversation.id, ctx),
      conversation.project_id
        ? db.from("projects").select("id, name").eq("id", conversation.project_id).maybeSingle().then((r) => r.data)
        : Promise.resolve(null),
      providersPromise,
    ]);
    return (
      <ChatScreen
        conversationId={conversation.id}
        title={conversation.title}
        initialTurns={turnsFromMessages(messages)}
        project={project}
        providers={providers}
      />
    );
  }

  // New chat. A ?project= link is used only if it is a valid id of the
  // user's own project (Row Level Security hides everyone else's).
  const projectParam = typeof query.project === "string" ? query.project : null;
  let project: { id: string; name: string } | null = null;
  if (projectParam && projectIdSchema.safeParse(projectParam).success) {
    const { data } = await db.from("projects").select("id, name").eq("id", projectParam).maybeSingle();
    project = data;
  }

  return (
    <ChatScreen
      conversationId={null}
      title={null}
      initialTurns={[]}
      project={project}
      providers={await providersPromise}
    />
  );
}

function ChatSkeleton() {
  return (
    <div className="mx-auto flex min-h-[calc(100svh-3.5rem)] w-full max-w-3xl flex-col px-4 sm:px-6" aria-busy="true">
      <div className="flex-1 space-y-6 py-10">
        <Skeleton className="ml-auto h-10 w-2/3 rounded-2xl" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-24 w-full" />
      </div>
      <div className="pb-6">
        <Skeleton className="h-32 w-full rounded-2xl" />
      </div>
    </div>
  );
}
