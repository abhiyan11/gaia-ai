/**
 * File path rules for the coding workspace.
 *
 * These mirror the CHECK constraint on `project_files.path` in
 * supabase/migrations/20261214000000_initial_schema.sql, so the app can
 * explain a bad path in plain English before the database rejects it:
 *
 *   char_length(path) between 1 and 512
 *   and path !~ '(^/|\\|(^|/)\.\.(/|$)|//|/$)'
 *
 * i.e. no leading slash, no backslash, no ".." segment, no empty segment
 * ("//"), no trailing slash. We add a few stricter rules of our own (no
 * "." segments, no control characters) because they only ever cause
 * confusion in a browser-based editor.
 *
 * This file is pure (no imports from the server or the browser), so it is
 * shared by Server Actions, AI tools and the file explorer, and unit-tested.
 */

/** Same limit as the database column. */
export const MAX_PATH_LENGTH = 512;

/** Same limit as the database: octet_length(content) <= 1 MiB. */
export const MAX_FILE_BYTES = 1_048_576;

export type PathCheck = { ok: true; path: string } | { ok: false; error: string };

/**
 * Validate a project-relative file path. Returns the path unchanged when it
 * is valid, or a beginner-friendly error. It does NOT rewrite bad input
 * (e.g. turning "\" into "/"): use normalizePathInput() for user typing.
 */
export function validatePath(path: string): PathCheck {
  if (typeof path !== "string" || path.length === 0) {
    return { ok: false, error: "The path is empty. Type a name like src/index.ts." };
  }
  // The database counts characters (char_length), not bytes.
  if ([...path].length > MAX_PATH_LENGTH) {
    return { ok: false, error: `The path is longer than ${MAX_PATH_LENGTH} characters.` };
  }
  if (path.startsWith("/")) {
    return { ok: false, error: "Paths are relative to the project: remove the leading “/”." };
  }
  if (path.includes("\\")) {
    return { ok: false, error: "Use “/” between folders, not “\\”." };
  }
  if (path.endsWith("/")) {
    return { ok: false, error: "The path ends with “/”. Add a file name after the folder." };
  }
  if (path.includes("//")) {
    return { ok: false, error: "The path has an empty folder name (“//”)." };
  }
  for (const segment of path.split("/")) {
    if (segment === "..") {
      return { ok: false, error: "“..” is not allowed: files must stay inside the project." };
    }
    if (segment === ".") {
      return { ok: false, error: "“.” is not allowed as a folder or file name." };
    }
    if (segment.trim() !== segment || segment.trim().length === 0) {
      return { ok: false, error: `“${segment}” starts or ends with a space.` };
    }
  }
  if (/[\u0000-\u001f\u007f]/.test(path)) {
    return { ok: false, error: "The path contains an invisible control character." };
  }
  return { ok: true, path };
}

/**
 * Clean up what a person typed into a "new file" box: trims spaces, turns
 * backslashes into slashes, drops a leading "./" or "/" and collapses
 * repeated slashes. The result still has to pass validatePath().
 */
export function normalizePathInput(input: string): string {
  return input
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/^(\.\/)+/, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
}

/** Join a folder ("" = project root) and a name. */
export function joinPath(folder: string, name: string): string {
  return folder ? `${folder}/${name}` : name;
}

/** "src/app/page.tsx" -> "src/app"; "README.md" -> "". */
export function parentFolder(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index);
}

/** "src/app/page.tsx" -> "page.tsx". */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** "page.tsx" -> "tsx"; "Dockerfile" -> ""; ".env" -> "". */
export function extensionOf(path: string): string {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/** Is `path` the folder `folder` itself or somewhere inside it? */
export function isInsideFolder(path: string, folder: string): boolean {
  if (folder === "") return true;
  return path === folder || path.startsWith(`${folder}/`);
}

/**
 * Rewrite `path` when the folder (or file) `from` is renamed to `to`.
 * Returns null when `path` is not affected.
 */
export function renamedPath(path: string, from: string, to: string): string | null {
  if (path === from) return to;
  if (path.startsWith(`${from}/`)) return to + path.slice(from.length);
  return null;
}

/** Size of a string in UTF-8 bytes, the way Postgres octet_length counts. */
export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Check content against the 1 MiB database limit. */
export function checkContentSize(content: string): { ok: true } | { ok: false; error: string } {
  const bytes = utf8ByteLength(content);
  if (bytes > MAX_FILE_BYTES) {
    const mib = (bytes / MAX_FILE_BYTES).toFixed(2);
    return { ok: false, error: `The file is ${mib} MiB; the limit is 1 MiB per file.` };
  }
  return { ok: true };
}

/** Placeholder file that keeps an otherwise empty folder in the database. */
export const FOLDER_KEEP_FILE = ".gitkeep";
