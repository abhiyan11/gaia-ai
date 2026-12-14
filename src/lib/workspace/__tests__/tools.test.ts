import { describe, expect, it } from "vitest";

import { createWorkspaceTools, type WorkspaceFileStore } from "../agent/tools";
import { contentFingerprint } from "../hash";
import type { ProposalToolOutput } from "../proposals";
import type { SearchResult } from "../search";

/** In-memory file store standing in for Supabase. */
function memoryStore(initial: Record<string, string>): WorkspaceFileStore & { files: Map<string, string> } {
  const files = new Map(Object.entries(initial));
  return {
    files,
    async listFiles() {
      return [...files].map(([path, content]) => ({ path, sizeBytes: content.length, updatedAt: "" }));
    },
    async readFile(path) {
      return files.get(path) ?? null;
    },
    async readFilesForSearch() {
      return [...files].map(([path, content]) => ({ path, content }));
    },
  };
}

// Tools are called the way the AI SDK calls them: execute(input, options).
const options = { toolCallId: "call-1", messages: [], context: undefined } as never;

function setup(initial: Record<string, string>) {
  const store = memoryStore(initial);
  let n = 0;
  const tools = createWorkspaceTools({ store, newId: () => `p${++n}` });
  return {
    store,
    list: (input: { folder?: string }) =>
      tools.list_files.execute!(input, options) as Promise<{ count: number; files: { path: string; sizeBytes: number }[] }>,
    read: (input: { path: string; startLine?: number; endLine?: number }) => tools.read_file.execute!(input, options),
    search: (input: { query: string }) => tools.search_files.execute!(input, options) as Promise<SearchResult>,
    create: (input: { path: string; content: string; summary: string }) =>
      tools.create_file.execute!(input, options) as Promise<ProposalToolOutput>,
    edit: (input: {
      path: string;
      summary: string;
      edits?: { oldText: string; newText: string }[];
      newContent?: string;
    }) => tools.propose_edit.execute!(input, options) as Promise<ProposalToolOutput>,
  };
}

describe("workspace agent tools", () => {
  it("lists files, optionally inside a folder", async () => {
    const t = setup({ "b.ts": "b", "src/a.ts": "a" });
    expect(await t.list({})).toEqual({
      count: 2,
      files: [
        { path: "b.ts", sizeBytes: 1 },
        { path: "src/a.ts", sizeBytes: 1 },
      ],
    });
    expect((await t.list({ folder: "src/" })).count).toBe(1);
  });

  it("reads files and line ranges, and reports missing files", async () => {
    const t = setup({ "a.ts": "1\n2\n3" });
    expect(await t.read({ path: "a.ts", startLine: 2, endLine: 3 })).toMatchObject({ ok: true, content: "2\n3", totalLines: 3 });
    expect(await t.read({ path: "nope.ts" })).toMatchObject({ ok: false });
    expect(await t.read({ path: "../x" })).toMatchObject({ ok: false });
  });

  it("searches", async () => {
    const t = setup({ "a.ts": "const needle = 1;" });
    expect((await t.search({ query: "needle" })).matches).toHaveLength(1);
  });

  it("proposes new files without writing them", async () => {
    const t = setup({ "a.ts": "a" });
    const out = await t.create({ path: "b.ts", content: "b", summary: "add b" });
    expect(out).toEqual({
      status: "proposed",
      proposal: { id: "p1", kind: "create", path: "b.ts", summary: "add b", baseFingerprint: null, newContent: "b" },
    });
    expect(t.store.files.has("b.ts")).toBe(false);
  });

  it("refuses to create over an existing file or with a bad path", async () => {
    const t = setup({ "a.ts": "a" });
    expect(await t.create({ path: "a.ts", content: "x", summary: "s" })).toMatchObject({ status: "rejected" });
    expect(await t.create({ path: "/abs.ts", content: "x", summary: "s" })).toMatchObject({ status: "rejected" });
  });

  it("rejects propose_edit when the file was not read in this run", async () => {
    const t = setup({ "a.ts": "let x = 1;" });
    const out = await t.edit({ path: "a.ts", summary: "s", edits: [{ oldText: "1", newText: "2" }] });
    expect(out.status).toBe("rejected");
    expect(out.status === "rejected" && out.error).toMatch(/not read/);
  });

  it("proposes an edit after reading, without writing it", async () => {
    const t = setup({ "a.ts": "let x = 1;" });
    await t.read({ path: "a.ts" });
    const out = await t.edit({ path: "a.ts", summary: "bump", edits: [{ oldText: "1", newText: "2" }] });
    expect(out).toEqual({
      status: "proposed",
      proposal: {
        id: "p1",
        kind: "edit",
        path: "a.ts",
        summary: "bump",
        baseFingerprint: contentFingerprint("let x = 1;"),
        newContent: "let x = 2;",
      },
    });
    expect(t.store.files.get("a.ts")).toBe("let x = 1;");
  });

  it("rejects an edit when the file changed after it was read", async () => {
    const t = setup({ "a.ts": "v1" });
    await t.read({ path: "a.ts" });
    t.store.files.set("a.ts", "v2");
    const out = await t.edit({ path: "a.ts", summary: "s", newContent: "v3" });
    expect(out.status === "rejected" && out.error).toMatch(/changed after you read/);
  });

  it("requires exactly one of edits or newContent", async () => {
    const t = setup({ "a.ts": "a" });
    await t.read({ path: "a.ts" });
    expect(await t.edit({ path: "a.ts", summary: "s" })).toMatchObject({ status: "rejected" });
    expect(
      await t.edit({ path: "a.ts", summary: "s", newContent: "b", edits: [{ oldText: "a", newText: "b" }] }),
    ).toMatchObject({ status: "rejected" });
  });

  it("passes edit errors back to the model", async () => {
    const t = setup({ "a.ts": "aa" });
    await t.read({ path: "a.ts" });
    const out = await t.edit({ path: "a.ts", summary: "s", edits: [{ oldText: "a", newText: "b" }] });
    expect(out.status === "rejected" && out.error).toMatch(/appears 2 times/);
  });

  it("refuses edits to missing files and no-op rewrites", async () => {
    const t = setup({ "a.ts": "same" });
    expect(await t.edit({ path: "nope.ts", summary: "s", newContent: "x" })).toMatchObject({ status: "rejected" });
    await t.read({ path: "a.ts" });
    expect(await t.edit({ path: "a.ts", summary: "s", newContent: "same" })).toMatchObject({ status: "rejected" });
  });
});
