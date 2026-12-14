import { describe, expect, it } from "vitest";

import {
  baseName,
  checkContentSize,
  extensionOf,
  normalizePathInput,
  parentFolder,
  renamedPath,
  validatePath,
} from "../paths";

// The same regex the database CHECK constraint uses, so we can prove the
// TypeScript rules never accept a path the database would reject.
const DB_FORBIDDEN = /(^\/|\\|(^|\/)\.\.(\/|$)|\/\/|\/$)/;

describe("validatePath", () => {
  it.each(["README.md", "src/app/page.tsx", "a/b/c/d.e.f", ".env", "docs/.gitkeep", "my file.txt"])(
    "accepts %s",
    (path) => {
      expect(validatePath(path)).toEqual({ ok: true, path });
    },
  );

  it.each([
    ["", "empty"],
    ["/etc/passwd", "leading slash"],
    ["src\\index.ts", "backslash"],
    ["src/", "trailing slash"],
    ["src//index.ts", "empty segment"],
    ["../secret", "dotdot at start"],
    ["src/../../x", "dotdot in middle"],
    ["src/..", "dotdot at end"],
    ["./a", "dot segment"],
    [" a.ts", "leading space"],
    ["a\u0000b", "control character"],
    ["x".repeat(513), "too long"],
  ])("rejects %j (%s)", (path) => {
    const result = validatePath(path);
    expect(result.ok).toBe(false);
  });

  it("never accepts something the database CHECK would reject", () => {
    const samples = ["/a", "a\\b", "a/../b", "..", "a//b", "a/", "../", "a/.."];
    for (const sample of samples) {
      expect(DB_FORBIDDEN.test(sample)).toBe(true);
      expect(validatePath(sample).ok).toBe(false);
    }
  });

  it("allows names that merely contain dots", () => {
    expect(validatePath("a..b/c...d").ok).toBe(true);
    expect(DB_FORBIDDEN.test("a..b/c...d")).toBe(false);
  });
});

describe("path helpers", () => {
  it("normalizes typed input", () => {
    expect(normalizePathInput("  ./src\\\\components//Button.tsx/ ")).toBe("src/components/Button.tsx");
    expect(normalizePathInput("/README.md")).toBe("README.md");
  });

  it("splits paths", () => {
    expect(parentFolder("src/app/page.tsx")).toBe("src/app");
    expect(parentFolder("README.md")).toBe("");
    expect(baseName("src/app/page.tsx")).toBe("page.tsx");
    expect(extensionOf("src/App.TSX")).toBe("tsx");
    expect(extensionOf(".env")).toBe("");
    expect(extensionOf("Dockerfile")).toBe("");
  });

  it("renames files and folders", () => {
    expect(renamedPath("src/a.ts", "src/a.ts", "src/b.ts")).toBe("src/b.ts");
    expect(renamedPath("src/ui/x.ts", "src", "lib")).toBe("lib/ui/x.ts");
    expect(renamedPath("srcfoo/x.ts", "src", "lib")).toBeNull();
  });

  it("checks the 1 MiB limit in UTF-8 bytes", () => {
    expect(checkContentSize("a".repeat(1_048_576)).ok).toBe(true);
    expect(checkContentSize("a".repeat(1_048_577)).ok).toBe(false);
    // "é" is 2 bytes in UTF-8.
    expect(checkContentSize("é".repeat(524_289)).ok).toBe(false);
  });
});
