"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ChatComposer } from "@/components/chat-composer";
import { GaiaMark } from "@/components/gaia-logo";
import type { ProviderAvailability } from "@/lib/ai/availability";

import { ConversationHeader } from "./conversation-header";
import { MessageList } from "./message-list";
import { takePendingMessage, useRoutingChoice } from "./routing-store";
import type { Turn } from "./stream-state";
import { useGaiaChat } from "./use-gaia-chat";

export interface ChatScreenProps {
  conversationId: string | null;
  title: string | null;
  initialTurns: Turn[];
  project: { id: string; name: string } | null;
  providers: ProviderAvailability[];
}

/**
 * Keeps one live chat on screen across the page refresh that follows a
 * brand-new chat's first reply (its address changes from /chat to
 * /chat/<id>), but starts fresh when the user opens a different chat.
 */
export function ChatScreen(props: ChatScreenProps) {
  const [binding, setBinding] = useState({ propsId: props.conversationId, key: props.conversationId ?? "new", ownedId: null as string | null });

  // React's "adjust state when a prop changes" pattern (runs during render).
  if (props.conversationId !== binding.propsId) {
    const isOurNewChat = props.conversationId !== null && props.conversationId === binding.ownedId;
    setBinding({
      propsId: props.conversationId,
      key: isOurNewChat ? binding.key : nextBindingKey(props.conversationId),
      ownedId: isOurNewChat ? binding.ownedId : null,
    });
  }

  const onCreated = useCallback((id: string) => {
    setBinding((current) => (current.ownedId === id ? current : { ...current, ownedId: id }));
  }, []);

  return <ChatView key={binding.key} {...props} onCreated={onCreated} />;
}

function ChatView({
  conversationId: initialId,
  title: initialTitle,
  initialTurns,
  project,
  providers,
  onCreated,
}: ChatScreenProps & { onCreated: (id: string) => void }) {
  const chat = useGaiaChat({ initialTurns, conversationId: initialId, projectId: project?.id ?? null });
  const [routing] = useRoutingChoice();
  const bottomRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const { send, conversationId } = chat;

  // Tell the wrapper which chat this view created.
  useEffect(() => {
    if (conversationId && conversationId !== initialId) onCreated(conversationId);
  }, [conversationId, initialId, onCreated]);

  // A message typed on the dashboard arrives here: send it once.
  const pendingHandled = useRef(false);
  useEffect(() => {
    if (pendingHandled.current || initialId) return;
    pendingHandled.current = true;
    const pending = takePendingMessage();
    if (pending) send(pending, routing);
  }, [initialId, routing, send]);

  // Follow the reply as it streams, unless the user scrolled up to read.
  useEffect(() => {
    const onScroll = () => {
      const distance = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
      stickToBottom.current = distance < 160;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (stickToBottom.current) bottomRef.current?.scrollIntoView({ block: "end" });
  }, [chat.turns]);

  const title = initialTitle ?? chat.title;
  const empty = chat.turns.length === 0;

  return (
    <div className="mx-auto flex min-h-[calc(100svh-3.5rem)] w-full max-w-3xl flex-col px-4 sm:px-6">
      <ConversationHeader conversationId={conversationId} title={title} project={project} />

      {empty ? (
        <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
          <GaiaMark className="size-11" />
          <h1 className="type-chisel mt-5 text-2xl font-semibold sm:text-3xl">
            {project ? `New chat in ${project.name}` : "Start a new conversation"}
          </h1>
          <p className="mt-2 max-w-md text-[0.95rem] leading-relaxed text-muted-foreground">
            {project
              ? "Every model reads this project's instructions, memory and relevant files."
              : "Replies stream in here, with the provider and model shown on each one."}
          </p>
        </div>
      ) : (
        <div className="flex-1 py-6">
          <MessageList
            turns={chat.turns}
            isStreaming={chat.isStreaming}
            onRegenerate={() => chat.regenerate(routing)}
          />
          <div ref={bottomRef} />
        </div>
      )}

      <div className="sticky bottom-0 bg-background pt-2 pb-4 sm:pb-6">
        <ChatComposer
          providers={providers}
          onSend={(text, choice) => {
            stickToBottom.current = true;
            send(text, choice);
          }}
          onStop={chat.stop}
          isStreaming={chat.isStreaming}
          autoFocus
          placeholder={empty ? undefined : "Reply…"}
        />
        <p className="mt-2 text-center text-xs text-muted-foreground">
          AI can be wrong. Free tiers have limits; Gaia switches providers when one runs out.
        </p>
      </div>
    </div>
  );
}

// Fresh key each time the page switches chats, so the chat state resets.
let bindingSeq = 0;
function nextBindingKey(id: string | null | undefined): string {
  bindingSeq += 1;
  return `${id ?? "new"}-${bindingSeq}`;
}
