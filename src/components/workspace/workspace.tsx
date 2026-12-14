"use client";

import type { OnMount } from "@monaco-editor/react";
import { Bot, Code2, Eye, FolderTree, GitCompare, Loader2, Save } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import {
  applyProposalAction,
  createFileAction,
  createFolderAction,
  deletePathAction,
  listFilesAction,
  readFileAction,
  renamePathAction,
  saveFileAction,
} from "@/lib/workspace/actions";
import { languageFromPath, previewKindFromPath } from "@/lib/workspace/language";
import { baseName, isInsideFolder, renamedPath, utf8ByteLength } from "@/lib/workspace/paths";
import { upsertProposal, type FileProposal } from "@/lib/workspace/proposals";
import { findPathConflict } from "@/lib/workspace/tree";

import { AgentPanel } from "./agent-panel";
import { FileExplorer, type ExplorerActions } from "./file-explorer";
import { EDITOR_OPTIONS, MonacoEditor, useMonacoTheme } from "./monaco";
import {
  ConfirmDialog,
  DeleteDialog,
  PathDialog,
  type ConfirmRequest,
  type DeleteRequest,
  type PathDialogRequest,
} from "./path-dialogs";
import { PreviewPane } from "./preview-pane";
import { ProposalsPanel } from "./proposals-panel";
import { useAgentChat } from "./use-agent-chat";

/**
 * The coding workspace: file explorer | editor / preview / changes | AI.
 *
 * All file changes go through Server Actions (src/lib/workspace/actions.ts)
 * that re-check the user and project on the server. AI proposals stay in
 * this component's state until the user applies or rejects them.
 */

export interface WorkspaceFileMeta {
  path: string;
  sizeBytes: number;
  updatedAt: string;
}

interface OpenFile {
  path: string;
  /** Last saved content (what the database has). */
  saved: string;
  /** What's in the editor now. */
  draft: string;
  /** Database updated_at when loaded/saved, for conflict-safe saving. */
  updatedAt: string;
}

type CenterView = "editor" | "preview" | "changes";

export function Workspace({
  project,
  initialFiles,
}: {
  project: { id: string; name: string };
  initialFiles: WorkspaceFileMeta[];
}) {
  const projectId = project.id;
  const isMobile = useIsMobile();
  const monacoTheme = useMonacoTheme();

  const [files, setFiles] = useState<WorkspaceFileMeta[]>(initialFiles);
  const [open, setOpen] = useState<OpenFile | null>(null);
  const [loadingPath, setLoadingPath] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<CenterView>("editor");
  const [proposals, setProposals] = useState<FileProposal[]>([]);
  const [selectedProposal, setSelectedProposal] = useState<string | null>(null);
  // null = follow the screen size (open on desktop, closed on phones).
  const [explorerChoice, setExplorerChoice] = useState<boolean | null>(null);
  const [agentChoice, setAgentChoice] = useState<boolean | null>(null);
  const showExplorer = explorerChoice ?? !isMobile;
  const showAgent = agentChoice ?? !isMobile;

  const [pathRequest, setPathRequest] = useState<PathDialogRequest | null>(null);
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);

  const paths = useMemo(() => files.map((f) => f.path), [files]);
  const isDirty = open !== null && open.draft !== open.saved;
  const previewKind = open ? previewKindFromPath(open.path) : null;

  // Latest values for callbacks registered once (Monaco keybinding, agent).
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  // ---------------------------------------------------------------------
  // Files
  // ---------------------------------------------------------------------

  const refreshFiles = useCallback(async () => {
    const result = await listFilesAction(projectId);
    if (result.ok) setFiles(result.data.map(({ path, sizeBytes, updatedAt }) => ({ path, sizeBytes, updatedAt })));
    else toast.error(result.error);
  }, [projectId]);

  const loadIntoEditor = useCallback(
    async (path: string) => {
      setLoadingPath(path);
      const result = await readFileAction(projectId, path);
      setLoadingPath(null);
      if (!result.ok) return toast.error(result.error);
      if (!result.data) {
        toast.error(`${path} no longer exists.`);
        return refreshFiles();
      }
      const { content, updatedAt } = result.data;
      setOpen({ path, saved: content, draft: content, updatedAt });
      if (view === "changes") setView("editor");
    },
    [projectId, refreshFiles, view],
  );

  /** Run `next` now, or after the user agrees to drop unsaved changes. */
  const guardUnsaved = useCallback((next: () => void) => {
    const current = openRef.current;
    if (current && current.draft !== current.saved) {
      setConfirmRequest({
        title: "Discard unsaved changes?",
        description: `${baseName(current.path)} has changes that are not saved yet. They will be lost.`,
        confirmLabel: "Discard changes",
        destructive: true,
        onConfirm: next,
      });
    } else {
      next();
    }
  }, []);

  const openFile = useCallback(
    (path: string) => {
      if (openRef.current?.path === path) {
        if (view === "changes") setView("editor");
        return;
      }
      guardUnsaved(() => void loadIntoEditor(path));
      if (isMobile) setExplorerChoice(false);
    },
    [guardUnsaved, isMobile, loadIntoEditor, view],
  );

  // A ref, not just state: Ctrl+S can fire twice before React re-renders.
  const savingRef = useRef(false);
  const save = useCallback(async () => {
    const current = openRef.current;
    if (!current || current.draft === current.saved || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    const result = await saveFileAction(projectId, current.path, current.draft, current.updatedAt);
    savingRef.current = false;
    setSaving(false);
    if (!result.ok) return toast.error(result.error);
    const { content, updatedAt } = result.data;
    // Keep typing that happened while the save was in flight.
    setOpen((o) => (o && o.path === current.path ? { ...o, saved: content, updatedAt } : o));
    setFiles((list) =>
      list.map((f) => (f.path === current.path ? { ...f, updatedAt, sizeBytes: utf8ByteLength(content) } : f)),
    );
    toast.success(`Saved ${baseName(current.path)}`);
  }, [projectId]);

  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  // Ctrl/Cmd+S anywhere in the workspace saves (instead of the browser's
  // "save page" dialog). Inside Monaco the editor command below handles it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  const onEditorMount: OnMount = (editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => void saveRef.current());
  };

  /** Load a file's saved content (null when missing). Used by preview and diffs. */
  const loadSaved = useCallback(
    async (path: string): Promise<string | null> => {
      const result = await readFileAction(projectId, path);
      if (!result.ok) throw new Error(result.error);
      return result.data?.content ?? null;
    },
    [projectId],
  );

  /** For the preview: unsaved text of the open file, saved text of others. */
  const loadForPreview = useCallback(
    async (path: string): Promise<string | null> => {
      const current = openRef.current;
      if (current && current.path === path) return current.draft;
      try {
        return await loadSaved(path);
      } catch {
        return null;
      }
    },
    [loadSaved],
  );

  // ---------------------------------------------------------------------
  // Explorer actions (each one asks first, then calls a Server Action)
  // ---------------------------------------------------------------------

  const explorerActions: ExplorerActions = {
    onOpen: openFile,

    onNewFile: (folder) =>
      setPathRequest({
        title: "New file",
        description: "Use “/” for folders, e.g. src/components/Button.tsx. Missing folders are created for you.",
        label: "File path",
        initialValue: folder ? `${folder}/` : "",
        submitLabel: "Create file",
        check: (p) => findPathConflict(p, paths),
        onSubmit: async (p) => {
          const result = await createFileAction(projectId, p);
          if (!result.ok) return result.error;
          const { path, content, updatedAt } = result.data;
          setFiles((list) => [...list, { path, sizeBytes: 0, updatedAt }]);
          guardUnsaved(() => {
            setOpen({ path, saved: content, draft: content, updatedAt });
            setView("editor");
          });
          return null;
        },
      }),

    onNewFolder: (folder) =>
      setPathRequest({
        title: "New folder",
        description: "Gaia stores files, not folders, so an empty folder holds a hidden .gitkeep file until you add something.",
        label: "Folder path",
        initialValue: folder ? `${folder}/` : "",
        submitLabel: "Create folder",
        check: (p) => findPathConflict(p, paths),
        onSubmit: async (p) => {
          const result = await createFolderAction(projectId, p);
          if (!result.ok) return result.error;
          setFiles((list) => [...list, { path: result.data.path, sizeBytes: 0, updatedAt: result.data.updatedAt }]);
          return null;
        },
      }),

    onRename: (from, kind) =>
      setPathRequest({
        title: kind === "folder" ? "Rename or move folder" : "Rename or move file",
        description:
          kind === "folder"
            ? "Every file inside moves with the folder. Change the folders in the path to move it."
            : "Change the folders in the path to move the file.",
        label: "New path",
        initialValue: from,
        submitLabel: "Rename",
        check: (p) => {
          if (p === from) return "That's the current name.";
          if (kind === "folder" && p.startsWith(`${from}/`)) return "A folder can't be moved inside itself.";
          return findPathConflict(p, paths);
        },
        onSubmit: async (to) => {
          const result = await renamePathAction(projectId, from, to);
          if (!result.ok) return result.error;
          setFiles((list) => list.map((f) => ({ ...f, path: renamedPath(f.path, from, to) ?? f.path })));
          setOpen((o) => (o ? { ...o, path: renamedPath(o.path, from, to) ?? o.path } : o));
          // updated_at changed on the server; reload the list so saves stay conflict-safe.
          await refreshFiles();
          const current = openRef.current;
          if (current && renamedPath(current.path, from, to)) {
            const fresh = await readFileAction(projectId, renamedPath(current.path, from, to)!);
            if (fresh.ok && fresh.data) {
              const { updatedAt } = fresh.data;
              setOpen((o) => (o ? { ...o, updatedAt } : o));
            }
          }
          toast.success(`Renamed to ${to}`);
          return null;
        },
      }),

    onDelete: (target, kind) => {
      const affected = paths.filter((p) => (kind === "file" ? p === target : isInsideFolder(p, target)));
      setDeleteRequest({
        target,
        kind,
        paths: affected,
        onConfirm: async () => {
          const result = await deletePathAction(projectId, target, affected);
          if (!result.ok) return result.error;
          const gone = new Set(affected);
          setFiles((list) => list.filter((f) => !gone.has(f.path)));
          setOpen((o) => (o && gone.has(o.path) ? null : o));
          toast.success(`Deleted ${target}`);
          return null;
        },
      });
    },
  };

  // ---------------------------------------------------------------------
  // AI agent and proposals
  // ---------------------------------------------------------------------

  const onProposal = useCallback((proposal: FileProposal) => {
    setProposals((list) => upsertProposal(list, proposal));
    toast.info(`The AI proposed ${proposal.kind === "create" ? "a new file" : "a change to"} ${proposal.path}`, {
      description: "Review it in the Changes tab.",
    });
  }, []);

  const getActivePath = useCallback(() => openRef.current?.path ?? null, []);
  const agent = useAgentChat({ projectId, getActivePath, onProposal });

  const showProposal = (id: string) => {
    setSelectedProposal(id);
    setView("changes");
  };

  const applyProposal = async (proposal: FileProposal): Promise<string | null> => {
    const current = openRef.current;
    if (current && current.path === proposal.path && current.draft !== current.saved) {
      return `You have unsaved changes in ${proposal.path}. Save or undo them first, then apply.`;
    }
    const result = await applyProposalAction(projectId, proposal);
    if (!result.ok) return result.error;
    const { path, content, updatedAt } = result.data;
    setFiles((list) =>
      list.some((f) => f.path === path)
        ? list.map((f) => (f.path === path ? { ...f, updatedAt, sizeBytes: utf8ByteLength(content) } : f))
        : [...list, { path, sizeBytes: utf8ByteLength(content), updatedAt }],
    );
    setProposals((list) => list.filter((p) => p.id !== proposal.id));
    // Show the result in the editor, unless another file has unsaved work.
    const latest = openRef.current;
    if (!latest || latest.path === path || latest.draft === latest.saved) {
      setOpen({ path, saved: content, draft: content, updatedAt });
    }
    toast.success(proposal.kind === "create" ? `Created ${path}` : `Applied the change to ${path}`);
    return null;
  };

  const rejectProposal = (id: string) => {
    setProposals((list) => list.filter((p) => p.id !== id));
  };

  const proposalPaths = useMemo(() => new Set(proposals.map((p) => p.path)), [proposals]);

  // ---------------------------------------------------------------------
  // Layout
  // ---------------------------------------------------------------------

  return (
    <div className="relative flex h-[calc(100svh-3.5rem)] min-h-[28rem] overflow-hidden">
      {showExplorer ? (
        <aside
          className={cn(
            "flex w-60 shrink-0 flex-col border-r bg-sidebar",
            isMobile && "absolute inset-y-0 left-0 z-20 shadow-lg",
          )}
          aria-label="File explorer"
        >
          <div className="border-b px-3 py-2">
            <Link href="/workspace" className="text-xs text-muted-foreground hover:text-foreground">
              ← All projects
            </Link>
            <p className="truncate font-semibold" title={project.name}>
              {project.name}
            </p>
          </div>
          <div className="min-h-0 flex-1">
            <FileExplorer
              paths={paths}
              activePath={open?.path ?? loadingPath}
              dirtyPath={isDirty ? open!.path : null}
              proposalPaths={proposalPaths}
              actions={explorerActions}
            />
          </div>
        </aside>
      ) : null}

      <section className="flex min-w-0 flex-1 flex-col" aria-label="Editor">
        {/* Toolbar */}
        <div className="flex h-10 shrink-0 items-center gap-1 border-b px-2">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-pressed={showExplorer}
            aria-label="Show or hide files"
            title="Files"
            onClick={() => setExplorerChoice(!showExplorer)}
          >
            <FolderTree />
          </Button>
          <div className="mx-1 flex min-w-0 items-center gap-1.5 text-sm">
            {open ? (
              <>
                <span className="truncate font-mono text-xs" title={open.path}>
                  {open.path}
                </span>
                {isDirty ? (
                  <span className="shrink-0 rounded bg-primary/15 px-1.5 text-[0.7rem] font-medium text-primary">Unsaved</span>
                ) : null}
              </>
            ) : (
              <span className="text-muted-foreground">No file open</span>
            )}
          </div>
          <div className="ml-auto flex items-center gap-1">
            <div className="flex rounded-lg border p-0.5" role="tablist" aria-label="View">
              <ViewTab active={view === "editor"} onClick={() => setView("editor")} icon={Code2} label="Code" />
              <ViewTab
                active={view === "preview"}
                onClick={() => setView("preview")}
                icon={Eye}
                label="Preview"
                disabled={!previewKind}
                title={previewKind ? undefined : "Preview works for .md, .html, .css and .js files"}
              />
              <ViewTab
                active={view === "changes"}
                onClick={() => setView("changes")}
                icon={GitCompare}
                label={proposals.length ? `Changes (${proposals.length})` : "Changes"}
                highlight={proposals.length > 0}
              />
            </div>
            <Button size="sm" onClick={() => void save()} disabled={!isDirty || saving} title="Save (Ctrl/Cmd+S)">
              {saving ? <Loader2 className="animate-spin" /> : <Save />}
              Save
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-pressed={showAgent}
              aria-label="Show or hide the AI assistant"
              title="AI assistant"
              onClick={() => setAgentChoice(!showAgent)}
            >
              <Bot />
            </Button>
          </div>
        </div>

        {/* Center */}
        <div className="min-h-0 flex-1">
          {view === "changes" ? (
            <ProposalsPanel
              proposals={proposals}
              selectedId={selectedProposal}
              onSelect={setSelectedProposal}
              loadCurrent={loadSaved}
              onApply={applyProposal}
              onReject={rejectProposal}
            />
          ) : loadingPath ? (
            <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Opening {loadingPath}…
            </div>
          ) : !open ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
              <Code2 className="size-6" />
              <p className="font-medium text-foreground">Open a file to start editing</p>
              <p className="max-w-sm leading-relaxed">
                Pick a file on the left, create one, or ask the AI assistant to build something.
              </p>
            </div>
          ) : view === "preview" && previewKind ? (
            <PreviewPane kind={previewKind} path={open.path} content={open.draft} loadFile={loadForPreview} />
          ) : (
            <MonacoEditor
              // A new model per file keeps undo history separate.
              path={open.path}
              value={open.draft}
              language={languageFromPath(open.path)}
              theme={monacoTheme}
              options={EDITOR_OPTIONS}
              onMount={onEditorMount}
              onChange={(value) => setOpen((o) => (o ? { ...o, draft: value ?? "" } : o))}
            />
          )}
        </div>
      </section>

      {showAgent ? (
        <aside
          className={cn(
            "flex w-[22rem] shrink-0 flex-col border-l bg-card",
            isMobile && "absolute inset-y-0 right-0 z-20 w-[min(22rem,100%)] shadow-lg",
          )}
          aria-label="AI assistant"
        >
          <AgentPanel
            messages={agent.messages}
            status={agent.status}
            error={agent.error}
            onSend={(text) => void agent.send(text)}
            onStop={agent.stop}
            onClear={agent.clear}
            onShowProposal={showProposal}
          />
        </aside>
      ) : null}

      <PathDialog request={pathRequest} onClose={() => setPathRequest(null)} />
      <DeleteDialog request={deleteRequest} onClose={() => setDeleteRequest(null)} />
      <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />
    </div>
  );
}

function ViewTab({
  active,
  onClick,
  icon: Icon,
  label,
  disabled,
  title,
  highlight,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  disabled?: boolean;
  title?: string;
  highlight?: boolean;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        "flex items-center gap-1 rounded-md px-2 py-0.5 text-xs outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40",
        active && "bg-accent font-medium text-foreground",
        !active && "text-muted-foreground",
        highlight && !active && "text-ochre",
      )}
    >
      <Icon className="size-3.5" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
