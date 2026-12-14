import { describe, expect, it } from "vitest";

import { buildTree, findPathConflict, folderPaths } from "../tree";

describe("buildTree", () => {
  it("builds nested folders, folders first, sorted naturally", () => {
    const tree = buildTree(["src/b.ts", "README.md", "src/a/x.ts", "file10.txt", "file2.txt"]);
    expect(tree.children.map((n) => `${n.kind}:${n.name}`)).toEqual([
      "folder:src",
      "file:file2.txt",
      "file:file10.txt",
      "file:README.md",
    ]);
    const src = tree.children[0];
    expect(src.kind === "folder" && src.children.map((n) => n.path)).toEqual(["src/a", "src/b.ts"]);
  });

  it("returns an empty root for no files", () => {
    expect(buildTree([])).toEqual({ kind: "folder", name: "", path: "", children: [] });
  });
});

describe("conflicts", () => {
  const files = ["src/a.ts", "README.md"];

  it("lists implied folders", () => {
    expect([...folderPaths(["a/b/c.ts", "a/d.ts"])].sort()).toEqual(["a", "a/b"]);
  });

  it("finds clashes", () => {
    expect(findPathConflict("src/a.ts", files)).toMatch(/already exists/);
    expect(findPathConflict("src", files)).toMatch(/already a folder/);
    expect(findPathConflict("README.md/x.ts", files)).toMatch(/is a file/);
    expect(findPathConflict("src/b.ts", files)).toBeNull();
  });
});
