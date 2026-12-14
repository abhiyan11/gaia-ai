import { describe, expect, it } from "vitest";

import { applyEdits, countOccurrences } from "../edits";

describe("applyEdits", () => {
  const file = "function a() {\n  return 1;\n}\n\nfunction b() {\n  return 2;\n}\n";

  it("applies edits in order", () => {
    const result = applyEdits(file, [
      { oldText: "return 1;", newText: "return 10;" },
      { oldText: "return 10;", newText: "return 100;" },
    ]);
    expect(result).toEqual({ ok: true, content: file.replace("return 1;", "return 100;") });
  });

  it("rejects text that is missing", () => {
    const result = applyEdits(file, [{ oldText: "return 3;", newText: "x" }]);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/not found/);
  });

  it("rejects ambiguous text", () => {
    const result = applyEdits(file, [{ oldText: "  return", newText: "  yield" }]);
    expect(!result.ok && result.error).toMatch(/appears 2 times/);
  });

  it("rejects empty and no-op edits", () => {
    expect(applyEdits(file, []).ok).toBe(false);
    expect(applyEdits(file, [{ oldText: "", newText: "x" }]).ok).toBe(false);
    expect(applyEdits(file, [{ oldText: "a()", newText: "a()" }]).ok).toBe(false);
  });

  it("does not interpret $ patterns in the replacement", () => {
    const result = applyEdits("price", [{ oldText: "price", newText: "$& $1 $$" }]);
    expect(result).toEqual({ ok: true, content: "$& $1 $$" });
  });

  it("matches LF quotes against CRLF files and keeps CRLF", () => {
    const crlf = "a\r\nb\r\nc\r\n";
    const result = applyEdits(crlf, [{ oldText: "a\nb", newText: "a\nB\nb" }]);
    expect(result).toEqual({ ok: true, content: "a\r\nB\r\nb\r\nc\r\n" });
  });

  it("is all-or-nothing", () => {
    const result = applyEdits(file, [
      { oldText: "return 1;", newText: "return 10;" },
      { oldText: "missing", newText: "x" },
    ]);
    expect(result.ok).toBe(false);
  });
});

describe("countOccurrences", () => {
  it("counts non-overlapping matches", () => {
    expect(countOccurrences("aaaa", "aa")).toBe(2);
    expect(countOccurrences("abc", "")).toBe(0);
  });
});
