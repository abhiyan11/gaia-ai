"use server";

import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import {
  createFile,
  deletePaths,
  listFiles,
  openProject,
  readFile,
  renamePath,
  saveFile,
  WorkspaceError,
  type FileListing,
  type FileWithContent,
} from "./files.server";
import { contentFingerprint } from "./hash";
import { checkContentSize, FOLDER_KEEP_FILE, isInsideFolder, joinPath, validatePath } from "./paths";
import type { FileProposal } from "./proposals";
import { findPathConflict } from "./tree";

/**
 * Server Actions for the coding workspace. The browser calls these like
 * functions; each one runs on the server, checks who is signed in and that
 * they own the project (openProject), validates input, then touches the
 * database as that user.
 *
 * They return { ok, error } instead of throwing, because Next.js hides
 * thrown error messages in production and the user needs to know what went
 * wrong ("that file already exists"). Redirects (e.g. to /login) are
 * re-thrown so they still work.
 */

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof WorkspaceError) return { ok: false, error: error.message };
    console.error("[workspace] unexpected error", error);
    return { ok: false, error: "Something went wrong on the server. Please try again." };
  }
}

// Server Actions are public endpoints: anyone can call them with any
// arguments, so every argument is checked at runtime, not just typed.
const proposalSchema = z.object({
  id: z.string().min(1).max(100),
  kind: z.enum(["create", "edit"]),
  path: z.string(),
  summary: z.string().max(1000),
  baseFingerprint: z.string().max(100).nullable(),
  newContent: z.string(),
});

function assertString(value: unknown, name: string): asserts value is string {
  if (typeof value !== "string") throw new WorkspaceError(`Invalid ${name}.`, "invalid");
}

function assertValidPath(path: string): void {
  assertString(path, "path");
  const check = validatePath(path);
  if (!check.ok) throw new WorkspaceError(check.error, "invalid");
}

function assertSize(content: string): void {
  assertString(content, "file content");
  const size = checkContentSize(content);
  if (!size.ok) throw new WorkspaceError(size.error, "invalid");
}

export async function listFilesAction(projectId: string): Promise<ActionResult<FileListing[]>> {
  return run(async () => listFiles(await openProject(projectId)));
}

/** Read one file. `data` is null when the file doesn't exist (any more). */
export async function readFileAction(projectId: string, path: string): Promise<ActionResult<FileWithContent | null>> {
  return run(async () => {
    assertValidPath(path);
    return readFile(await openProject(projectId), path);
  });
}

export async function createFileAction(
  projectId: string,
  path: string,
  content = "",
): Promise<ActionResult<FileWithContent>> {
  return run(async () => {
    assertValidPath(path);
    assertSize(content);
    const ctx = await openProject(projectId);
    const conflict = findPathConflict(path, (await listFiles(ctx)).map((f) => f.path));
    if (conflict) throw new WorkspaceError(conflict, "conflict");
    return createFile(ctx, path, content);
  });
}

/** A folder is stored as a hidden ".gitkeep" file inside it. */
export async function createFolderAction(projectId: string, folder: string): Promise<ActionResult<FileWithContent>> {
  return run(async () => {
    assertValidPath(folder);
    const ctx = await openProject(projectId);
    const existing = (await listFiles(ctx)).map((f) => f.path);
    const conflict = findPathConflict(folder, existing);
    if (conflict) throw new WorkspaceError(conflict, "conflict");
    const keep = joinPath(folder, FOLDER_KEEP_FILE);
    assertValidPath(keep);
    return createFile(ctx, keep, "");
  });
}

export async function saveFileAction(
  projectId: string,
  path: string,
  content: string,
  expectedUpdatedAt: string | null,
): Promise<ActionResult<FileWithContent>> {
  return run(async () => {
    assertValidPath(path);
    assertSize(content);
    if (expectedUpdatedAt !== null) assertString(expectedUpdatedAt, "timestamp");
    return saveFile(await openProject(projectId), path, content, expectedUpdatedAt);
  });
}

export async function renamePathAction(projectId: string, from: string, to: string): Promise<ActionResult<number>> {
  return run(async () => {
    assertValidPath(from);
    assertValidPath(to);
    if (from === to) return 0;
    return renamePath(await openProject(projectId), from, to);
  });
}

/**
 * Delete a file or a folder. `confirmedPaths` is the exact list the user
 * saw in the confirmation dialog; if the project now holds a different set
 * under that path (something was added meanwhile), nothing is deleted.
 */
export async function deletePathAction(
  projectId: string,
  target: string,
  confirmedPaths: string[],
): Promise<ActionResult<number>> {
  return run(async () => {
    assertValidPath(target);
    if (!Array.isArray(confirmedPaths) || confirmedPaths.some((p) => typeof p !== "string")) {
      throw new WorkspaceError("Invalid list of files to delete.", "invalid");
    }
    const ctx = await openProject(projectId);
    const current = (await listFiles(ctx)).map((f) => f.path).filter((p) => isInsideFolder(p, target));
    const confirmed = new Set(confirmedPaths);
    if (current.length === 0) throw new WorkspaceError(`${target} was not found.`, "not_found");
    if (current.length !== confirmed.size || current.some((p) => !confirmed.has(p))) {
      throw new WorkspaceError(
        `The files inside ${target} changed since you confirmed. Nothing was deleted; please try again.`,
        "conflict",
      );
    }
    return deletePaths(ctx, current);
  });
}

/**
 * Apply an AI proposal the user approved. For an edit, the file must still
 * be exactly what the AI read (same fingerprint); otherwise the user is told
 * to ask the AI again, so an approval never lands on top of newer work.
 */
export async function applyProposalAction(
  projectId: string,
  proposal: FileProposal,
): Promise<ActionResult<FileWithContent>> {
  return run(async () => {
    const parsed = proposalSchema.safeParse(proposal);
    if (!parsed.success) throw new WorkspaceError("This proposal is not in the expected format.", "invalid");
    proposal = parsed.data;
    assertValidPath(proposal.path);
    assertSize(proposal.newContent);
    const ctx = await openProject(projectId);

    if (proposal.kind === "create") {
      const conflict = findPathConflict(proposal.path, (await listFiles(ctx)).map((f) => f.path));
      if (conflict) throw new WorkspaceError(`${conflict} Reject this proposal and ask the AI to edit it instead.`, "conflict");
      return createFile(ctx, proposal.path, proposal.newContent);
    }

    const current = await readFile(ctx, proposal.path);
    if (!current) throw new WorkspaceError(`${proposal.path} no longer exists.`, "not_found");
    if (contentFingerprint(current.content) !== proposal.baseFingerprint) {
      throw new WorkspaceError(
        `${proposal.path} changed after the AI read it, so this proposal is out of date. Reject it and ask again.`,
        "conflict",
      );
    }
    // Conditional on updated_at too, closing the gap between read and write.
    return saveFile(ctx, proposal.path, proposal.newContent, current.updatedAt);
  });
}
