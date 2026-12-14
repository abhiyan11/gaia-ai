import { APICallError } from "ai";
import { describe, expect, it } from "vitest";

import { runWithFallback, type AttemptResult } from "../fallback";
import { ProviderHealth } from "../health";
import type { PlannedAttempt } from "../plan";

const plan: PlannedAttempt[] = [
  { providerId: "nvidia", modelId: "a" },
  { providerId: "groq", modelId: "b" },
];
const base: AttemptResult = { ok: false, aborted: false, refused: false, timedOut: false, text: "", unfinishedStepText: "", responseMessages: [], producedOutput: false };
const http = (statusCode: number) => new APICallError({ message: "e", url: "u", requestBodyValues: {}, statusCode });
const noSleep = async () => {};

describe("runWithFallback", () => {
  it("falls back on rate limit and puts the provider to rest", async () => {
    const health = new ProviderHealth(() => 1000);
    const calls: string[] = [];
    const out = await runWithFallback({
      plan, health, sleep: noSleep,
      run: async (a) => {
        calls.push(a.providerId);
        return a.providerId === "nvidia" ? { ...base, error: http(429) } : { ...base, ok: true, text: "hi" };
      },
    });
    expect(out.status).toBe("complete");
    expect(out.finishedBy?.providerId).toBe("groq");
    expect(calls).toEqual(["nvidia", "groq"]);
    expect(health.isCoolingDown("nvidia")).toBe(true);
  });

  it("retries a 5xx once on the same provider before switching", async () => {
    const calls: string[] = [];
    const waits: number[] = [];
    await runWithFallback({
      plan, health: new ProviderHealth(), sleep: noSleep, random: () => 0,
      callbacks: { onRetryWait: (_a, ms) => waits.push(ms) },
      run: async (a) => {
        calls.push(a.providerId);
        return a.providerId === "nvidia" ? { ...base, error: http(503) } : { ...base, ok: true };
      },
    });
    expect(calls).toEqual(["nvidia", "nvidia", "groq"]);
    expect(waits.length).toBe(1);
  });

  it("continues mid-stream on the next provider with the earlier text", async () => {
    const contexts: string[] = [];
    const switches: unknown[] = [];
    const out = await runWithFallback({
      plan, health: new ProviderHealth(), sleep: noSleep,
      callbacks: { onSwitch: (n) => switches.push(n) },
      run: async (a, ctx) => {
        contexts.push(ctx.partialText);
        return a.providerId === "nvidia"
          ? { ...base, error: http(500), text: "Hello wor", unfinishedStepText: "Hello wor", producedOutput: true }
          : { ...base, ok: true, text: "ld!" };
      },
    });
    expect(contexts).toEqual(["", "Hello wor"]);
    expect(out.text).toBe("Hello world!");
    expect(switches).toHaveLength(1);
  });

  it("reports failure when every provider fails", async () => {
    const out = await runWithFallback({
      plan, health: new ProviderHealth(), sleep: noSleep,
      run: async () => ({ ...base, error: http(401) }),
    });
    expect(out.status).toBe("failed");
    expect(out.failures.map((f) => f.failure.kind)).toEqual(["auth_error", "auth_error"]);
  });

  it("stops without fallback when the user aborts", async () => {
    const out = await runWithFallback({
      plan, health: new ProviderHealth(), sleep: noSleep,
      run: async () => ({ ...base, aborted: true, text: "part" }),
    });
    expect(out.status).toBe("stopped");
  });
});
