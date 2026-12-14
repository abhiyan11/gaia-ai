import { tool } from "ai";
import { z } from "zod";

import { applyEdits } from "../edits";
import { contentFingerprint } from "../hash";
import { checkContentSize, validatePath } from "../paths";
import type { FileProposal, ProposalToolOutput } from "../proposals";
import { ReadTracker } from "../read-guard";
import { searchFiles, type SearchableFile } from "../search";
import { findPathConflict } from "../tree";

/**
 * The coding agent's tools (AI SDK v7 `tool()` with zod-validated input).
 *
 * The tools only READ project files. The two "write" tools, create_file
 * and propose_edit, never write: they return a FileProposal that the user
 * reviews as a diff and applies (or rejects) in the workspace.
 *
 * Tools talk to files through the small WorkspaceFileStore interface. In
 * the app it is backed by Supabase (files.server.ts, which checks the user
 * and project ownership); in tests it is an in-memory map. That keeps the
 * rules here testable without a database.
 */

export interface StoredFileInfo {
  path: string;
  sizeBytes: number;
  updatedAt: string;
}

export interface WorkspaceFileStore {
  /** Every file in the project (no content). */
  listFiles(): Promise<StoredFileInfo[]>;
  /** One file's content, or null when it doesn't exist. */
  readFile(path: string): Promise<string | null>;
  /** Files with content, for search (the store may cap how many). */
  readFilesForSearch(): Promise<SearchableFile[]>;
}

export interface WorkspaceToolOptions {
  store: WorkspaceFileStore;
  /** One tracker per agent run: remembers what the model has read. */
  tracker?: ReadTracker;
  /** Id generator for proposals (injectable so tests are deterministic). */
  newId?: () => string;
}

/** Most characters of one file returned to the model in one read. */
export const MAX_READ_CHARS = 60_000;

const pathSchema = z
  .string()
  .min(1)
  .max(512)
  .describe('Project-relative path with "/" separators, e.g. "src/app/page.tsx". No leading slash.');

const summarySchema = z
  .string()
  .min(1)
  .max(300)
  .describe("One short sentence for the user explaining why this change is needed.");

/** Short text sent back to the MODEL for a proposal (the browser gets the full proposal). */
function proposalForModel(output: ProposalToolOutput): string {
  if (output.status === "rejected") return `Rejected: ${output.error}`;
  const { proposal } = output;
  return (
    `Proposal ${proposal.id} (${proposal.kind} ${proposal.path}) is waiting for the user's approval. ` +
    "It is NOT applied yet. Do not repeat it; tell the user what you proposed."
  );
}

export function createWorkspaceTools({
  store,
  tracker = new ReadTracker(),
  newId = () => crypto.randomUUID(),
}: WorkspaceToolOptions) {
  return {
    list_files: tool({
      description:
        "List every file in the project with its size in bytes. Call this first to see what exists.",
      inputSchema: z.object({
        folder: z
          .string()
          .max(512)
          .optional()
          .describe('Only list files inside this folder, e.g. "src/components". Omit for all files.'),
      }),
      execute: async ({ folder }) => {
        const prefix = folder ? `${folder.replace(/\/+$/, "")}/` : "";
        const files = (await store.listFiles())
          .filter((f) => !prefix || f.path.startsWith(prefix))
          .sort((a, b) => a.path.localeCompare(b.path));
        return {
          count: files.length,
          files: files.map((f) => ({ path: f.path, sizeBytes: f.sizeBytes })),
        };
      },
    }),

    read_file: tool({
      description:
        "Read a file's full text. You MUST read a file before proposing an edit to it. " +
        "Long files are cut at about 60,000 characters; use startLine/endLine to read further.",
      inputSchema: z.object({
        path: pathSchema,
        startLine: z.number().int().min(1).optional().describe("First line to return (1-based)."),
        endLine: z.number().int().min(1).optional().describe("Last line to return (inclusive)."),
      }),
      execute: async ({ path, startLine, endLine }) => {
        const check = validatePath(path);
        if (!check.ok) return { ok: false as const, error: check.error };
        const content = await store.readFile(path);
        if (content === null) {
          return { ok: false as const, error: `“${path}” does not exist. Use list_files to see the real paths.` };
        }
        // Record the FULL content: the edit guard compares against it.
        tracker.recordRead(path, content);

        const lines = content.split("\n");
        const from = startLine ?? 1;
        const to = Math.min(endLine ?? lines.length, lines.length);
        let text = lines.slice(from - 1, to).join("\n");
        let truncated = false;
        if (text.length > MAX_READ_CHARS) {
          text = text.slice(0, MAX_READ_CHARS);
          truncated = true;
        }
        return {
          ok: true as const,
          path,
          totalLines: lines.length,
          fromLine: from,
          toLine: to,
          truncated,
          content: text,
        };
      },
    }),

    search_files: tool({
      description:
        "Find text in the project's files (plain text, not a regular expression). " +
        "Returns matching lines with line numbers. File names that match are listed with line 0.",
      inputSchema: z.object({
        query: z.string().min(1).max(200).describe("The exact text to look for."),
        caseSensitive: z.boolean().optional().describe("Default false."),
        folder: z.string().max(512).optional().describe("Only search inside this folder."),
      }),
      execute: async ({ query, caseSensitive, folder }) => {
        const files = await store.readFilesForSearch();
        return searchFiles(files, query, {
          caseSensitive,
          pathPrefix: folder ? `${folder.replace(/\/+$/, "")}/` : "",
          maxResults: 50,
        });
      },
    }),

    create_file: tool({
      description:
        "Propose a NEW file. The user reviews it and decides whether to create it; nothing is " +
        "written until they approve. Fails if the file already exists: use propose_edit for that.",
      inputSchema: z.object({
        path: pathSchema,
        content: z.string().describe("The complete content of the new file."),
        summary: summarySchema,
      }),
      execute: async ({ path, content, summary }): Promise<ProposalToolOutput> => {
        const check = validatePath(path);
        if (!check.ok) return { status: "rejected", error: check.error };
        const size = checkContentSize(content);
        if (!size.ok) return { status: "rejected", error: size.error };

        const existing = (await store.listFiles()).map((f) => f.path);
        const conflict = findPathConflict(path, existing);
        if (conflict) {
          return {
            status: "rejected",
            error: `${conflict} To change an existing file, call read_file and then propose_edit.`,
          };
        }
        const proposal: FileProposal = {
          id: newId(),
          kind: "create",
          path,
          summary,
          baseFingerprint: null,
          newContent: content,
        };
        return { status: "proposed", proposal };
      },
      toModelOutput: ({ output }) => ({ type: "text", value: proposalForModel(output) }),
    }),

    propose_edit: tool({
      description:
        "Propose a change to an EXISTING file you have already read with read_file in this run. " +
        "Prefer `edits`: each oldText must be copied exactly from the file and appear exactly once. " +
        "Use `newContent` only to replace the whole file. The user reviews a diff and approves or rejects it.",
      inputSchema: z.object({
        path: pathSchema,
        summary: summarySchema,
        edits: z
          .array(
            z.object({
              oldText: z.string().min(1).describe("Exact existing text, including indentation."),
              newText: z.string().describe("Replacement text. Empty string deletes oldText."),
            }),
          )
          .max(50)
          .optional()
          .describe("Search-and-replace edits applied in order."),
        newContent: z
          .string()
          .optional()
          .describe("The complete new file content. Use instead of edits for a full rewrite."),
      }),
      execute: async ({ path, summary, edits, newContent }): Promise<ProposalToolOutput> => {
        const check = validatePath(path);
        if (!check.ok) return { status: "rejected", error: check.error };

        const hasEdits = Array.isArray(edits) && edits.length > 0;
        const hasContent = typeof newContent === "string";
        if (hasEdits === hasContent) {
          return { status: "rejected", error: "Give either `edits` or `newContent`, not both and not neither." };
        }

        const current = await store.readFile(path);
        if (current === null) {
          return { status: "rejected", error: `“${path}” does not exist. Use create_file for a new file.` };
        }

        // The read-before-edit rule: the model must have seen this exact version.
        const guard = tracker.checkCanEdit(path, current);
        if (guard) return { status: "rejected", error: guard };

        let next: string;
        if (hasEdits) {
          const applied = applyEdits(current, edits!);
          if (!applied.ok) return { status: "rejected", error: applied.error };
          next = applied.content;
        } else {
          next = newContent!;
        }
        if (next === current) {
          return { status: "rejected", error: "The proposed content is identical to the current file." };
        }
        const size = checkContentSize(next);
        if (!size.ok) return { status: "rejected", error: size.error };

        const proposal: FileProposal = {
          id: newId(),
          kind: "edit",
          path,
          summary,
          baseFingerprint: contentFingerprint(current),
          newContent: next,
        };
        return { status: "proposed", proposal };
      },
      toModelOutput: ({ output }) => ({ type: "text", value: proposalForModel(output) }),
    }),
  };
}

export type WorkspaceTools = ReturnType<typeof createWorkspaceTools>;

/** Names of tools whose output is a FileProposal. */
export const PROPOSAL_TOOL_NAMES = ["create_file", "propose_edit"] as const;
