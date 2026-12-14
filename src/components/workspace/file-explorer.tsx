"use client";

import {
  ChevronRight,
  File,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { buildTree, type FolderNode, type TreeNode } from "@/lib/workspace/tree";

/**
 * The project's file tree. It only displays and asks; the workspace does
 * the actual creating, renaming and deleting (through Server Actions).
 */

export interface ExplorerActions {
  onOpen: (path: string) => void;
  onNewFile: (folder: string) => void;
  onNewFolder: (folder: string) => void;
  onRename: (path: string, kind: "file" | "folder") => void;
  onDelete: (path: string, kind: "file" | "folder") => void;
}

export function FileExplorer({
  paths,
  activePath,
  dirtyPath,
  proposalPaths,
  actions,
}: {
  paths: string[];
  activePath: string | null;
  /** The open file, when it has unsaved changes. */
  dirtyPath: string | null;
  /** Files with a pending AI proposal (marked in the tree). */
  proposalPaths: Set<string>;
  actions: ExplorerActions;
}) {
  const tree = useMemo(() => buildTree(paths), [paths]);
  // Folders the user collapsed. Everything starts expanded: projects are small.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const toggle = (path: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 border-b px-2">
        <span className="flex-1 truncate px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Files
        </span>
        <Button variant="ghost" size="icon-sm" title="New file" aria-label="New file" onClick={() => actions.onNewFile("")}>
          <FilePlus />
        </Button>
        <Button variant="ghost" size="icon-sm" title="New folder" aria-label="New folder" onClick={() => actions.onNewFolder("")}>
          <FolderPlus />
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto py-1" role="tree" aria-label="Project files">
        {tree.children.length === 0 ? (
          <div className="px-3 py-4 text-sm leading-relaxed text-muted-foreground">
            <p>This project has no files yet.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => actions.onNewFile("")}>
              <FilePlus /> Create a file
            </Button>
            <p className="mt-3">Or ask the AI assistant to create one for you.</p>
          </div>
        ) : (
          <TreeLevel
            folder={tree}
            depth={0}
            collapsed={collapsed}
            onToggle={toggle}
            activePath={activePath}
            dirtyPath={dirtyPath}
            proposalPaths={proposalPaths}
            actions={actions}
          />
        )}
      </div>
    </div>
  );
}

function TreeLevel({
  folder,
  depth,
  collapsed,
  onToggle,
  activePath,
  dirtyPath,
  proposalPaths,
  actions,
}: {
  folder: FolderNode;
  depth: number;
  collapsed: Set<string>;
  onToggle: (path: string) => void;
  activePath: string | null;
  dirtyPath: string | null;
  proposalPaths: Set<string>;
  actions: ExplorerActions;
}) {
  return (
    <ul role="group">
      {folder.children.map((node) => (
        <li key={node.path} role="treeitem" aria-selected={node.path === activePath} aria-expanded={node.kind === "folder" ? !collapsed.has(node.path) : undefined}>
          <TreeRow
            node={node}
            depth={depth}
            isOpen={node.kind === "folder" && !collapsed.has(node.path)}
            isActive={node.path === activePath}
            isDirty={node.path === dirtyPath}
            hasProposal={proposalPaths.has(node.path)}
            onClick={() => (node.kind === "folder" ? onToggle(node.path) : actions.onOpen(node.path))}
            actions={actions}
          />
          {node.kind === "folder" && !collapsed.has(node.path) ? (
            <TreeLevel
              folder={node}
              depth={depth + 1}
              collapsed={collapsed}
              onToggle={onToggle}
              activePath={activePath}
              dirtyPath={dirtyPath}
              proposalPaths={proposalPaths}
              actions={actions}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function TreeRow({
  node,
  depth,
  isOpen,
  isActive,
  isDirty,
  hasProposal,
  onClick,
  actions,
}: {
  node: TreeNode;
  depth: number;
  isOpen: boolean;
  isActive: boolean;
  isDirty: boolean;
  hasProposal: boolean;
  onClick: () => void;
  actions: ExplorerActions;
}) {
  const Icon = node.kind === "folder" ? (isOpen ? FolderOpen : Folder) : File;
  return (
    <div
      className={cn(
        "group flex items-center pr-1 text-sm hover:bg-accent",
        isActive && "bg-accent font-medium text-foreground",
      )}
    >
      <button
        type="button"
        onClick={onClick}
        title={node.path}
        className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        style={{ paddingLeft: `${0.5 + depth * 0.85}rem` }}
      >
        {node.kind === "folder" ? (
          <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-90")} />
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
        <Icon className={cn("size-4 shrink-0", node.kind === "folder" ? "text-ochre" : "text-muted-foreground")} />
        <span className="truncate">{node.name}</span>
        {isDirty ? <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="unsaved changes" /> : null}
        {hasProposal ? (
          <span className="ml-auto shrink-0 rounded bg-ochre/15 px-1 text-[0.65rem] font-medium text-ochre" title="The AI proposed a change">
            AI
          </span>
        ) : null}
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Actions for ${node.name}`}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {node.kind === "folder" ? (
            <>
              <DropdownMenuItem onSelect={() => actions.onNewFile(node.path)}>
                <FilePlus /> New file here
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => actions.onNewFolder(node.path)}>
                <FolderPlus /> New folder here
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          ) : null}
          <DropdownMenuItem onSelect={() => actions.onRename(node.path, node.kind)}>
            <Pencil /> Rename or move
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => actions.onDelete(node.path, node.kind)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
