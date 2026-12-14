import { describe, expect, it } from "vitest";

import { searchFiles } from "../search";

const files = [
  { path: "src/app.ts", content: "const Hello = 1;\nconsole.log(hello);\r\nnothing" },
  { path: "src/hello.css", content: "body {}" },
  { path: "docs/readme.md", content: "Say hello" },
];

describe("searchFiles", () => {
  it("is case-insensitive by default and reports 1-based lines", () => {
    const result = searchFiles(files, "hello");
    expect(result.matches).toEqual([
      { path: "docs/readme.md", line: 1, text: "Say hello" },
      { path: "src/app.ts", line: 1, text: "const Hello = 1;" },
      { path: "src/app.ts", line: 2, text: "console.log(hello);" },
      { path: "src/hello.css", line: 0, text: "(file name matches)" },
    ]);
    expect(result.truncated).toBe(false);
  });

  it("respects caseSensitive and folder prefix", () => {
    expect(searchFiles(files, "Hello", { caseSensitive: true }).matches).toHaveLength(1);
    expect(searchFiles(files, "hello", { pathPrefix: "docs/" }).matches).toHaveLength(1);
  });

  it("treats the query literally (no regex)", () => {
    expect(searchFiles([{ path: "a", content: "a.b axb" }], "a.b").matches).toHaveLength(1);
    expect(searchFiles([{ path: "a", content: "(((" }], "((").matches).toHaveLength(1);
  });

  it("caps results", () => {
    const many = [{ path: "x", content: Array(100).fill("hit").join("\n") }];
    const result = searchFiles(many, "hit", { maxResults: 10 });
    expect(result.matches).toHaveLength(10);
    expect(result.truncated).toBe(true);
  });

  it("returns nothing for an empty query", () => {
    expect(searchFiles(files, "").matches).toEqual([]);
  });
});
