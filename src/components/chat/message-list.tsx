"use client";

import { ArrowRightLeft, CircleAlert, KeyRound, RotateCcw } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { failureLabel } from "@/lib/ai/errors";
import { modelLabel } from "@/lib/ai/models";
import { cn } from "@/lib/utils";

import { CopyButton } from "./copy-button";
import { Markdown } from "./markdown";
import { ProviderBadge, providerName } from "./provider-badge";
import { turnText, type AssistantTurn, type NoticeView, type SegmentView, type Turn } from "./stream-state";

/** Every turn of the conversation, oldest first. */
export function MessageList({
  turns,
  isStreaming,
  onRegenerate,
}: {
  turns: Turn[];
  isStreaming: boolean;
  onRegenerate: () => void;
}) {
  const lastAssistant = turns.findLastIndex((t) => t.kind === "assistant");
  return (
    <ol className="flex flex-col gap-8" aria-label="Conversation">
      {turns.map((turn, index) =>
        turn.kind === "user" ? (
          <li key={turn.key} className="flex justify-end">
            <div className="max-w-[85%] rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-[0.95rem] leading-relaxed whitespace-pre-wrap text-secondary-foreground">
              {turn.content}
            </div>
          </li>
        ) : (
          <li key={turn.key}>
            <AssistantMessage
              turn={turn}
              isLast={index === lastAssistant}
              canRegenerate={index === lastAssistant && !isStreaming}
              onRegenerate={onRegenerate}
            />
          </li>
        ),
      )}
    </ol>
  );
}

function SwitchNoticeRow({ notice }: { notice: NoticeView["notice"] }) {
  return (
    <p className="my-3 flex items-center gap-2 rounded-md border border-dashed px-3 py-1.5 text-xs text-muted-foreground" role="status">
      <ArrowRightLeft className="size-3.5 shrink-0 text-ochre" />
      <span>
        Switched from <strong className="font-medium text-foreground/80">{providerName(notice.from.providerId, notice.from.label)}</strong> to{" "}
        <strong className="font-medium text-foreground/80">{providerName(notice.to.providerId, notice.to.label)}</strong> ({failureLabel(notice.reason)})
        {notice.afterPartialText ? ". The reply continues below without repeating." : "."}
      </span>
    </p>
  );
}

function Segment({ segment, showBadge }: { segment: SegmentView; showBadge: boolean }) {
  return (
    <div>
      {showBadge ? (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <ProviderBadge providerId={segment.providerId} modelId={segment.modelId} label={segment.label} />
          {segment.status === "interrupted" ? (
            <span className="rounded bg-ochre/15 px-1.5 py-0.5 text-[0.7rem] font-medium text-ochre">Interrupted</span>
          ) : null}
          {segment.stopped ? (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[0.7rem] font-medium text-muted-foreground">Stopped</span>
          ) : null}
        </div>
      ) : null}
      {segment.reasoning ? (
        <details className="mb-3 rounded-md border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          <summary className="cursor-pointer select-none">Reasoning</summary>
          <p className="mt-2 whitespace-pre-wrap">{segment.reasoning}</p>
        </details>
      ) : null}
      {segment.text ? <Markdown text={segment.text} /> : null}
      {segment.status === "streaming" ? <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-primary/70 align-middle" aria-hidden="true" /> : null}
    </div>
  );
}

function ErrorCard({ error }: { error: NonNullable<AssistantTurn["error"]> }) {
  const needsKey = error.code === "no_providers" || error.code === "provider_no_key" || error.code === "auth_error";
  const signedOut = error.code === "signed_out";
  const notSetUp = error.code === "supabase_not_configured";
  return (
    <div className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm" role="alert">
      <p className="flex items-start gap-2 font-medium">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
        <span>{error.message}</span>
      </p>
      {error.details.length > 0 ? (
        <ul className="mt-2 list-disc space-y-0.5 pl-10 text-muted-foreground">
          {error.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      ) : null}
      {needsKey || signedOut || notSetUp ? (
        <Button asChild variant="outline" size="sm" className="mt-3 ml-6">
          <Link href={signedOut ? "/login" : notSetUp ? "/setup" : "/models"}>
            <KeyRound />
            {signedOut ? "Sign in" : notSetUp ? "Finish setup" : "Open Model manager"}
          </Link>
        </Button>
      ) : null}
    </div>
  );
}

function AssistantMessage({
  turn,
  isLast,
  canRegenerate,
  onRegenerate,
}: {
  turn: AssistantTurn;
  isLast: boolean;
  canRegenerate: boolean;
  onRegenerate: () => void;
}) {
  const text = turnText(turn);
  const waiting = turn.status === "streaming" && turn.segments.length === 0 && !turn.error;
  const trailingNotices = turn.notices.filter((n) => n.beforeSegment >= turn.segments.length);

  return (
    <article className="min-w-0" aria-busy={turn.status === "streaming"}>
      {turn.segments.map((segment, index) => {
        const previous = turn.segments[index - 1];
        // Show the badge on the first part, and whenever the model changes.
        const showBadge =
          !previous || previous.providerId !== segment.providerId || previous.modelId !== segment.modelId || previous.label !== segment.label;
        return (
          <div key={segment.index}>
            {turn.notices
              .filter((n) => n.beforeSegment === index)
              .map((n, i) => (
                <SwitchNoticeRow key={`${index}-${i}`} notice={n.notice} />
              ))}
            <Segment segment={segment} showBadge={showBadge} />
          </div>
        );
      })}

      {trailingNotices.map((n, i) => (
        <SwitchNoticeRow key={`t-${i}`} notice={n.notice} />
      ))}

      {waiting ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <span className="size-2 animate-pulse rounded-full bg-primary" aria-hidden="true" />
          {turn.activity
            ? `${turn.activity.phase === "trying" ? "Asking" : turn.activity.phase === "retrying" ? "Retrying" : "Waiting to retry"} ${providerName(turn.activity.providerId, turn.activity.label)} (${modelLabel(turn.activity.providerId, turn.activity.modelId)})…`
            : "Connecting…"}
        </p>
      ) : null}

      {turn.error ? <ErrorCard error={turn.error} /> : null}

      {turn.status === "done" ? (
        <div className={cn("mt-2 flex items-center gap-1", !isLast && "opacity-0 focus-within:opacity-100 hover:opacity-100")}>
          {text ? <CopyButton text={text} label="Copy response" /> : null}
          {canRegenerate ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={onRegenerate}
              aria-label="Regenerate response"
              title="Regenerate response"
              className="text-muted-foreground hover:text-foreground"
            >
              <RotateCcw />
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
