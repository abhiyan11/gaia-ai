/**
 * Turns the flat list of file paths stored in `project_files` into a
 * folder tree for the explorer. The database stores files only; folders
 * exist because some file path contains them. (An empty folder is kept
 * alive by a ".gitkeep" file, the same trick git uses.)
 */

export interface FileNode {
  kind: "file";
  name: string;
  path: string;
}

export interface FolderNode {
  kind: "folder";
  name: string;
  /** "" for the project root. */
  path: string;
  children: TreeNode[];
}

export type TreeNode = FileNode | FolderNode;

/** Build a sorted tree: folders first, then files, each alphabetical. */
export function buildTree(paths: readonly string[]): FolderNode {
  const root: FolderNode = { kind: "folder", name: "", path: "", children: [] };
  // Fast lookup of folders already created, by path.
  const folders = new Map<string, FolderNode>([["", root]]);

  for (const path of paths) {
    const segments = path.split("/");
    let parent = root;
    for (let i = 0; i < segments.length - 1; i++) {
      const folderPath = segments.slice(0, i + 1).join("/");
      let folder = folders.get(folderPath);
      if (!folder) {
        folder = { kind: "folder", name: segments[i], path: folderPath, children: [] };
        folders.set(folderPath, folder);
        parent.children.push(folder);
      }
      parent = folder;
    }
    parent.children.push({ kind: "file", name: segments[segments.length - 1], path });
  }

  sortFolder(root);
  return root;
}

function sortFolder(folder: FolderNode): void {
  folder.children.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  });
  for (const child of folder.children) {
    if (child.kind === "folder") sortFolder(child);
  }
}

/** Every folder path implied by a list of file paths (without the root ""). */
export function folderPaths(paths: readonly string[]): Set<string> {
  const result = new Set<string>();
  for (const path of paths) {
    const segments = path.split("/");
    for (let i = 1; i < segments.length; i++) {
      result.add(segments.slice(0, i).join("/"));
    }
  }
  return result;
}

/**
 * Would creating `path` clash with something that already exists?
 * A file can't share its path with a folder, and vice versa.
 */
export function findPathConflict(
  path: string,
  existingFiles: readonly string[],
): string | null {
  if (existingFiles.includes(path)) return `“${path}” already exists.`;
  if (folderPaths(existingFiles).has(path)) return `“${path}” is already a folder.`;
  // A parent of the new path must not be an existing file.
  const segments = path.split("/");
  for (let i = 1; i < segments.length; i++) {
    const parent = segments.slice(0, i).join("/");
    if (existingFiles.includes(parent)) return `“${parent}” is a file, so it can't contain other files.`;
  }
  return null;
}
