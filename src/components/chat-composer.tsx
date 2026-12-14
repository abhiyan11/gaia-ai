"use client";

import { ArrowUp, KeyRound, Square } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";

import { ModelSelector } from "@/components/chat/model-selector";
import { savePendingMessage, useRoutingChoice } from "@/components/chat/routing-store";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ProviderAvailability } from "@/lib/ai/availability";
import type { RoutingChoice } from "@/lib/ai/models";
import { cn } from "@/lib/utils";

/**
 * The message box.
 *
 * Two ways to use it:
 * - Inside a chat (ChatView passes onSend/onStop/isStreaming): sends into
 *   that chat and turns into a Stop button while a reply streams.
 * - On its own (the dashboard: <ChatComposer className=... />): sending
 *   opens a new chat with the message. It loads the provider list itself.
 *
 * With no provider key set, it says so and links to Model manager instead
 * of offering a send button that can't work.
 */

type LoadState =
  | { status: "loading" }
  | { status: "ready"; providers: ProviderAvailability[] }
  | { status: "error"; message: string; code: string };

export interface ChatComposerProps {
  className?: string;
  /** Provider list from the server; when omitted the composer fetches it. */
  providers?: ProviderAvailability[];
  onSend?: (text: string, routing: RoutingChoice) => void;
  onStop?: () => void;
  isStreaming?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
}

export function ChatComposer({
  className,
  providers: providedList,
  onSend,
  onStop,
  isStreaming = false,
  autoFocus = false,
  placeholder = "Ask anything, or describe what you want to build…",
}: ChatComposerProps) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [routing, setRouting] = useRoutingChoice();
  const [fetched, setFetched] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    if (providedList) return;
    let cancelled = false;
    fetch("/api/chat/providers", { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => null)) as
          | { providers?: ProviderAvailability[]; error?: string; code?: string }
          | null;
        if (cancelled) return;
        if (response.ok && data?.providers) setFetched({ status: "ready", providers: data.providers });
        else setFetched({ status: "error", message: data?.error ?? "Could not load providers.", code: data?.code ?? "error" });
      })
      .catch(() => {
        if (!cancelled) setFetched({ status: "error", message: "Could not reach the server.", code: "network" });
      });
    return () => {
      cancelled = true;
    };
  }, [providedList]);

  const state: LoadState = providedList ? { status: "ready", providers: providedList } : fetched;
  const providers = state.status === "ready" ? state.providers : null;
  const anyKey = providers?.some((p) => p.hasKey && p.isEnabled) ?? false;
  const noProviders = state.status === "ready" && !anyKey;
  // A manual choice whose provider lost its key falls back to Auto.
  const manualUnavailable =
    routing.mode === "manual" && providers !== null && !providers.find((p) => p.id === routing.providerId)?.hasKey;
  const effectiveRouting: RoutingChoice = manualUnavailable ? { mode: "auto" } : routing;

  const canSend = text.trim().length > 0 && !isStreaming && state.status === "ready" && !noProviders;

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canSend) return;
    const message = text.trim();
    setText("");
    if (onSend) {
      onSend(message, effectiveRouting);
    } else {
      savePendingMessage(message);
      router.push("/chat");
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter makes a new line. Ignore Enter while an
    // input method (e.g. Japanese) is composing a word.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form onSubmit={submit} className={cn("rounded-2xl border bg-card shadow-xs", className)}>
      <label htmlFor="composer" className="sr-only">
        Message Gaia
      </label>
      <Textarea
        id="composer"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        rows={3}
        autoFocus={autoFocus}
        placeholder={noProviders ? "Add a provider key to start chatting." : placeholder}
        disabled={noProviders}
        className="max-h-[40vh] min-h-24 resize-none border-0 bg-transparent px-4 pt-4 text-base shadow-none focus-visible:ring-0 disabled:cursor-not-allowed dark:bg-transparent"
      />
      <div className="flex items-center gap-2 border-t px-2 py-2">
        {state.status === "error" ? (
          <p className="flex min-w-0 flex-1 items-center gap-2 px-2 text-sm text-muted-foreground">
            <span className="truncate">{state.message}</span>
            {state.code === "supabase_not_configured" ? (
              <Link href="/setup" className="shrink-0 font-medium text-foreground underline underline-offset-4">
                Finish setup
              </Link>
            ) : state.code === "signed_out" ? (
              <Link href="/login" className="shrink-0 font-medium text-foreground underline underline-offset-4">
                Sign in
              </Link>
            ) : null}
          </p>
        ) : noProviders ? (
          <p className="flex min-w-0 flex-1 items-start gap-2 px-2 text-sm leading-snug text-muted-foreground">
            <KeyRound className="mt-0.5 size-4 shrink-0 text-ochre" />
            <span>
              No AI provider is connected yet.{" "}
              <Link href="/models" className="font-medium text-foreground underline underline-offset-4">
                Add a key in Model manager
              </Link>
              .
            </span>
          </p>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <ModelSelector providers={providers} value={effectiveRouting} onChange={setRouting} disabled={isStreaming} />
            {manualUnavailable ? (
              <span className="truncate text-xs text-muted-foreground">Chosen model has no key; using Auto.</span>
            ) : null}
          </div>
        )}

        {isStreaming && onStop ? (
          <Button type="button" size="icon" variant="secondary" onClick={onStop} aria-label="Stop generating">
            <Square className="fill-current" />
          </Button>
        ) : (
          <Button type="submit" size="icon" disabled={!canSend} aria-label="Send message">
            <ArrowUp />
          </Button>
        )}
      </div>
    </form>
  );
}
