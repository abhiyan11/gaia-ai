import { describe, expect, it } from "vitest";

import { buildAttemptPlan } from "../plan";

const allKeys = { nvidia: true, groq: true, gemini: true, openrouter: true };

describe("buildAttemptPlan", () => {
  it("uses the default order NVIDIA → Groq → Gemini → OpenRouter", () => {
    const plan = buildAttemptPlan({ routing: { mode: "auto" }, preferences: [], hasKey: allKeys });
    expect(plan.attempts.map((a) => a.providerId)).toEqual(["nvidia", "groq", "gemini", "openrouter"]);
  });
  it("follows the user's order and skips disabled or keyless providers", () => {
    const plan = buildAttemptPlan({
      routing: { mode: "auto" },
      preferences: [
        { providerId: "gemini", priority: 1, isEnabled: true, preferredModel: null },
        { providerId: "nvidia", priority: 2, isEnabled: false, preferredModel: null },
      ],
      hasKey: { ...allKeys, groq: false },
    });
    expect(plan.attempts[0].providerId).toBe("gemini");
    expect(plan.attempts.map((a) => a.providerId)).not.toContain("nvidia");
    expect(plan.attempts.map((a) => a.providerId)).not.toContain("groq");
    expect(plan.skipped).toEqual(expect.arrayContaining([
      { providerId: "nvidia", reason: "disabled" },
      { providerId: "groq", reason: "no_key" },
    ]));
  });
  it("moves resting providers to the end", () => {
    const plan = buildAttemptPlan({ routing: { mode: "auto" }, preferences: [], hasKey: allKeys, isCoolingDown: (p) => p === "nvidia" });
    expect(plan.attempts.at(-1)?.providerId).toBe("nvidia");
    expect(plan.deferred).toEqual(["nvidia"]);
  });
  it("manual mode plans exactly one attempt", () => {
    const plan = buildAttemptPlan({ routing: { mode: "manual", providerId: "groq", modelId: "m" }, preferences: [], hasKey: allKeys });
    expect(plan.attempts).toEqual([{ providerId: "groq", modelId: "m" }]);
  });
});
