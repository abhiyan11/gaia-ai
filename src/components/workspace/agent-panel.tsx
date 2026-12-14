"use client";

import { getToolName, isToolUIPart, type UIMessage } from "ai";
import {
  AlertTriangle,
  ArrowRightLeft,
  Bot,
  Eraser,
  FilePlus2,
  FilePen,
  FileSearch,
  FileText,
  FolderTree,
  Loader2,
  Send,
  Square,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { isProposalToolOutput } from "@/lib/workspace/proposals";

import type { AgentStatus } from "./use-agent-chat";

/**
 * The AI assistant column: messages (with a compact line for every tool
 * the agent used) and the message box. State lives in useAgentChat.
 */

const SUGGESTIONS = [
  "Explain what this project does",
  "Review the open file for bugs",
  "Create a simple index.html with a heading and a button",
];

export function AgentPanel({
  messages,
  status,
  error,
  onSend,
  onStop,
  onClear,
  onShowProposal,
}: {
  messages: UIMessage[];
  status: AgentStatus;
  error: string | null;
  onSend: (text: string) => void;
  onStop: () => void;
  onClear: () => void;
  onShowProposal: (proposalId: string) => void;
}) {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const busy = status === "streaming";

  // Keep the newest text in view while the reply streams in.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  function submit() {
    if (!input.trim() || busy) return;
    onSend(input);
    setInput("");
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <Bot className="size-4 text-primary" />
        <span className="flex-1 text-sm font-medium">AI assistant</span>
        <Button variant="ghost" size="icon-sm" onClick={onClear} disabled={messages.length === 0} title="Clear chat" aria-label="Clear chat">
          <Eraser />
        </Button>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto px-3 py-3" aria-live="polite">
        {messages.length === 0 ? (
          <div className="space-y-3 text-sm text-muted-foreground">
            <p className="leading-relaxed">
              Ask for an explanation, a review, a fix or a new component. The assistant reads your
              files first and <strong className="text-foreground">proposes</strong> changes; you
              review each diff and decide.
            </p>
            <div className="flex flex-col gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onSend(s)}
                  className="rounded-lg border bg-background px-3 py-2 text-left text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {s}
                </button>
              ))}
            </div>
            <p className="text-xs leading-relaxed">This chat is kept only while this tab is open.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((message) => (
              <MessageView key={message.id} message={message} onShowProposal={onShowProposal} />
            ))}
            {busy && messages.at(-1)?.role === "user" ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Thinking…
              </p>
            ) : null}
          </div>
        )}
        {error ? (
          <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {error}
          </p>
        ) : null}
      </div>

      <form
        className="shrink-0 border-t p-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends; Shift+Enter makes a new line.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Ask about your code…"
          aria-label="Message the AI assistant"
          className="max-h-40 min-h-16 resize-none text-sm"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Enter to send · Shift+Enter for a new line</span>
          {busy ? (
            <Button type="button" size="sm" variant="outline" onClick={onStop}>
              <Square /> Stop
            </Button>
          ) : (
            <Button type="submit" size="sm" disabled={!input.trim()}>
              <Send /> Send
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

function MessageView({ message, onShowProposal }: { message: UIMessage; onShowProposal: (id: string) => void }) {
  if (message.role === "user") {
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    return (
      <div className="ml-6 rounded-lg bg-primary/10 px-3 py-2 text-sm whitespace-pre-wrap">{text}</div>
    );
  }

  return (
    <div className="space-y-2 text-sm">
      {message.parts.map((part, index) => {
        if (part.type === "text") {
          return part.text ? <AssistantText key={index} text={part.text} /> : null;
        }
        if (isToolUIPart(part)) {
          return <ToolLine key={part.toolCallId} part={part} onShowProposal={onShowProposal} />;
        }
        // Notices from the AI engine's fallback router (provider switch, failure).
        if (part.type === "data-gaia-switch") {
          const data = part.data as {
            from?: { providerId?: string; modelId?: string };
            to?: { providerId?: string; modelId?: string };
            reason?: string;
          };
          const describe = (ref?: { providerId?: string; modelId?: string }) =>
            ref?.providerId ? `${ref.providerId}${ref.modelId ? ` (${ref.modelId})` : ""}` : "another provider";
          return (
            <p key={index} className="flex items-center gap-1.5 text-xs text-ochre">
              <ArrowRightLeft className="size-3.5 shrink-0" />
              Switched from {describe(data.from)} to {describe(data.to)}
              {data.reason ? ` (${data.reason.replace(/_/g, " ")})` : ""}.
            </p>
          );
        }
        if (part.type === "data-gaia-error") {
          const data = part.data as { message?: string; kind?: string };
          return (
            <div key={index} role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                {data.message ?? "No AI provider could answer."}
                {data.kind === "no_providers" ? (
                  <>
                    {" "}
                    <Link href="/models" className="font-medium underline underline-offset-2">
                      Set up AI providers
                    </Link>
                  </>
                ) : null}
              </span>
            </div>
          );
        }
        return null;
      })}
    </div>
  );
}

function AssistantText({ text }: { text: string }) {
  return (
    <div className="leading-relaxed [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.85em] [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_pre]:my-2 [&_pre]:overflow-auto [&_pre]:rounded-md [&_pre]:border [&_pre]:bg-muted/60 [&_pre]:p-2 [&_pre]:text-xs [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_ul]:list-disc [&_ul]:pl-5">
      {/* No raw HTML: model output can't inject markup into the page. */}
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  );
}

const TOOL_LABELS: Record<string, { icon: React.ComponentType<{ className?: string }>; verb: string }> = {
  list_files: { icon: FolderTree, verb: "Listed files" },
  read_file: { icon: FileText, verb: "Read" },
  search_files: { icon: FileSearch, verb: "Searched for" },
  create_file: { icon: FilePlus2, verb: "Proposed new file" },
  propose_edit: { icon: FilePen, verb: "Proposed edit to" },
};

function ToolLine({
  part,
  onShowProposal,
}: {
  part: Extract<UIMessage["parts"][number], { toolCallId: string }>;
  onShowProposal: (id: string) => void;
}) {
  if (!isToolUIPart(part)) return null;
  const name = getToolName(part);
  const label = TOOL_LABELS[name] ?? { icon: FileText, verb: name };
  const Icon = label.icon;
  const input = (part.input ?? {}) as { path?: string; query?: string; folder?: string };
  const target = input.path ?? (input.query ? `“${input.query}”` : input.folder);
  const running = part.state === "input-streaming" || part.state === "input-available";

  let outcome: React.ReactNode = null;
  if (part.state === "output-error") {
    outcome = <span className="text-destructive">failed: {part.errorText}</span>;
  } else if (part.state === "output-available") {
    const output = part.output as Record<string, unknown> | undefined;
    if (isProposalToolOutput(output)) {
      outcome =
        output.status === "proposed" ? (
          <button
            type="button"
            onClick={() => onShowProposal(output.proposal.id)}
            className="font-medium text-primary underline-offset-2 hover:underline"
          >
            Review diff
          </button>
        ) : (
          <span className="text-destructive">rejected: {output.error}</span>
        );
    } else if (output && output.ok === false && typeof output.error === "string") {
      outcome = <span className="text-destructive">{output.error}</span>;
    }
  }

  return (
    <div className={cn("flex items-start gap-1.5 rounded-md border bg-muted/40 px-2 py-1 text-xs text-muted-foreground")}>
      {running ? <Loader2 className="mt-0.5 size-3.5 shrink-0 animate-spin" /> : <Icon className="mt-0.5 size-3.5 shrink-0" />}
      <span className="min-w-0 break-words">
        {label.verb}
        {target ? <span className="font-mono text-foreground"> {target}</span> : null}
        {outcome ? <> · {outcome}</> : null}
      </span>
    </div>
  );
}
