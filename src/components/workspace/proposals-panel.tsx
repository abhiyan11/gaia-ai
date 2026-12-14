"use client";

import { AlertTriangle, Check, FilePlus2, FilePen, GitCompare, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { contentFingerprint } from "@/lib/workspace/hash";
import { languageFromPath } from "@/lib/workspace/language";
import type { FileProposal } from "@/lib/workspace/proposals";

import { EDITOR_OPTIONS, MonacoDiffEditor, useMonacoTheme } from "./monaco";

/**
 * Pending AI proposals, each shown as a side-by-side diff (current file on
 * the left, proposed file on the right) with Apply and Reject. Nothing is
 * written until the user clicks Apply.
 */

type CurrentState =
  | { status: "loading" }
  | { status: "ready"; content: string }
  | { status: "missing" }
  | { status: "error"; error: string };

export function ProposalsPanel({
  proposals,
  selectedId,
  onSelect,
  loadCurrent,
  onApply,
  onReject,
}: {
  proposals: FileProposal[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Current saved content of a file; null when it doesn't exist. Throws on errors. */
  loadCurrent: (path: string) => Promise<string | null>;
  /** Returns an error message, or null when applied. */
  onApply: (proposal: FileProposal) => Promise<string | null>;
  onReject: (id: string) => void;
}) {
  const selected = proposals.find((p) => p.id === selectedId) ?? proposals[0] ?? null;

  if (!selected) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
        <GitCompare className="size-6" />
        <p className="font-medium text-foreground">No pending changes</p>
        <p className="max-w-sm leading-relaxed">
          When the AI assistant proposes a new file or an edit, it appears here as a diff. Nothing
          changes in your project until you apply it.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {proposals.length > 1 ? (
        <div className="flex shrink-0 gap-1 overflow-x-auto border-b px-2 py-1.5" role="tablist" aria-label="Pending changes">
          {proposals.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={p.id === selected.id}
              onClick={() => onSelect(p.id)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 font-mono text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                p.id === selected.id && "bg-accent font-medium",
              )}
            >
              {p.kind === "create" ? <FilePlus2 className="size-3.5" /> : <FilePen className="size-3.5" />}
              {p.path}
            </button>
          ))}
        </div>
      ) : null}
      {/* Keyed: a fresh review (and fresh "current file" load) per proposal. */}
      <ProposalReview key={selected.id} proposal={selected} loadCurrent={loadCurrent} onApply={onApply} onReject={onReject} />
    </div>
  );
}

function ProposalReview({
  proposal,
  loadCurrent,
  onApply,
  onReject,
}: {
  proposal: FileProposal;
  loadCurrent: (path: string) => Promise<string | null>;
  onApply: (proposal: FileProposal) => Promise<string | null>;
  onReject: (id: string) => void;
}) {
  const theme = useMonacoTheme();
  const [current, setCurrent] = useState<CurrentState>({ status: "loading" });
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadCurrent(proposal.path).then(
      (content) => !cancelled && setCurrent(content === null ? { status: "missing" } : { status: "ready", content }),
      (e: unknown) => !cancelled && setCurrent({ status: "error", error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      cancelled = true;
    };
  }, [proposal.path, loadCurrent]);

  // Is the proposal still based on what's in the project?
  let problem: string | null = null;
  if (current.status === "error") problem = current.error;
  if (proposal.kind === "create" && current.status === "ready") {
    problem = "A file with this path now exists. Applying would fail; reject this and ask the AI to edit the file instead.";
  }
  if (proposal.kind === "edit") {
    if (current.status === "missing") problem = "This file no longer exists in the project.";
    if (current.status === "ready" && contentFingerprint(current.content) !== proposal.baseFingerprint) {
      problem = "The file changed after the AI read it, so this proposal is out of date. Reject it and ask again.";
    }
  }

  const original = current.status === "ready" ? current.content : "";

  async function apply() {
    setApplying(true);
    setError(null);
    const result = await onApply(proposal);
    setApplying(false);
    if (result) setError(result);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            {proposal.kind === "create" ? (
              <FilePlus2 className="size-4 text-primary" />
            ) : (
              <FilePen className="size-4 text-ochre" />
            )}
            <span>{proposal.kind === "create" ? "New file" : "Edit"}</span>
            <span className="truncate font-mono text-xs">{proposal.path}</span>
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground">{proposal.summary}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => onReject(proposal.id)} disabled={applying}>
          <X /> Reject
        </Button>
        <Button size="sm" onClick={apply} disabled={applying || current.status === "loading" || problem !== null}>
          {applying ? <Loader2 className="animate-spin" /> : <Check />}
          {proposal.kind === "create" ? "Create file" : "Apply change"}
        </Button>
      </div>
      {problem || error ? (
        <p role="alert" className="flex shrink-0 items-start gap-2 border-b bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          {error ?? problem}
        </p>
      ) : null}
      <div className="grid shrink-0 grid-cols-2 border-b text-xs text-muted-foreground">
        <span className="px-3 py-1">{proposal.kind === "create" ? "(new file)" : "Current file"}</span>
        <span className="px-3 py-1">Proposed by the AI</span>
      </div>
      <div className="min-h-0 flex-1">
        {current.status === "loading" ? null : (
          <MonacoDiffEditor
            original={original}
            modified={proposal.newContent}
            language={languageFromPath(proposal.path)}
            theme={theme}
            options={{ ...EDITOR_OPTIONS, readOnly: true, originalEditable: false, renderSideBySide: true }}
          />
        )}
      </div>
    </div>
  );
}
