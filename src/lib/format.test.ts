import { describe, expect, it } from "vitest";

import { formatRelative } from "./format";

const now = new Date("2026-12-14T12:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

describe("formatRelative", () => {
  it("says just now for very recent times", () => {
    expect(formatRelative(ago(10_000), now)).toBe("just now");
  });
  it("uses minutes, hours and days", () => {
    expect(formatRelative(ago(5 * 60_000), now)).toBe("5 minutes ago");
    expect(formatRelative(ago(3 * 3_600_000), now)).toBe("3 hours ago");
    expect(formatRelative(ago(24 * 3_600_000), now)).toBe("yesterday");
  });
  it("falls back to a date after a week", () => {
    expect(formatRelative("2026-11-02T12:00:00Z", now)).toBe("Nov 2");
    expect(formatRelative("2025-11-02T12:00:00Z", now)).toBe("Nov 2, 2025");
  });
  it("returns an empty string for invalid input", () => {
    expect(formatRelative("not a date", now)).toBe("");
  });
});
