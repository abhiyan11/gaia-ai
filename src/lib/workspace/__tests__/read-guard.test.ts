import { describe, expect, it } from "vitest";

import { ReadTracker } from "../read-guard";

describe("ReadTracker", () => {
  it("blocks edits to files that were not read", () => {
    const tracker = new ReadTracker();
    expect(tracker.checkCanEdit("a.ts", "x")).toMatch(/not read/);
  });

  it("allows edits to the version that was read", () => {
    const tracker = new ReadTracker();
    tracker.recordRead("a.ts", "x");
    expect(tracker.checkCanEdit("a.ts", "x")).toBeNull();
    expect(tracker.hasRead("a.ts")).toBe(true);
  });

  it("blocks edits when the file changed after reading", () => {
    const tracker = new ReadTracker();
    tracker.recordRead("a.ts", "old");
    expect(tracker.checkCanEdit("a.ts", "new")).toMatch(/changed after you read/);
  });

  it("tracks each path separately", () => {
    const tracker = new ReadTracker();
    tracker.recordRead("a.ts", "x");
    expect(tracker.checkCanEdit("b.ts", "x")).toMatch(/not read/);
    expect(tracker.readPaths()).toEqual(["a.ts"]);
  });
});
