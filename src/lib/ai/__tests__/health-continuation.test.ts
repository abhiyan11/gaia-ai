import { describe, expect, it } from "vitest";

import { dedupeContinuation } from "../continuation";
import { classifyError } from "../errors";
import { backoffDelay, ProviderHealth } from "../health";

describe("ProviderHealth", () => {
  it("cools down after failure and recovers with time and success", () => {
    let now = 0;
    const h = new ProviderHealth(() => now);
    h.recordFailure("groq", classifyError(new Error("network error: ECONNRESET")));
    expect(h.isCoolingDown("groq")).toBe(true);
    now += 10 * 60_000;
    expect(h.isCoolingDown("groq")).toBe(false);
    h.recordSuccess("groq");
    expect(h.remainingCooldown("groq")).toBe(0);
  });
  it("backoff grows with attempts", () => {
    expect(backoffDelay(1, () => 0)).toBeGreaterThan(backoffDelay(0, () => 0));
  });
});

describe("dedupeContinuation", () => {
  it("drops text repeated from the earlier provider", () => {
    expect(dedupeContinuation("The quick brown fox jumps", "brown fox jumps over the lazy dog")).toBe(" over the lazy dog");
  });
  it("drops a full restart of the answer", () => {
    const prev = "The quick brown fox jumps";
    expect(dedupeContinuation(prev, prev + " over the dog")).toBe(" over the dog");
  });
  it("keeps genuinely new text", () => {
    expect(dedupeContinuation("Hello there.", " Next sentence here.")).toBe(" Next sentence here.");
  });
});
