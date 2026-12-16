import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";

import { APICallError } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("node:dns/promises", () => ({ lookup: net.lookup, default: { lookup: net.lookup } }));
vi.mock("node:https", () => ({ request: net.request, default: { request: net.request } }));

import type { GaiaSupabaseClient } from "@/lib/supabase/server";

import { saveCustomApi } from "../custom-apis";
import { classifyError } from "../errors";
import { runWithFallback, type AttemptResult } from "../fallback";
import { ProviderHealth } from "../health";
import { buildAttemptPlan } from "../plan";
import { isRouteId } from "../routes";
import { createSafeFetch } from "../safe-fetch";
import { aggregateUsage } from "../usage-stats";

const ID = "11111111-2222-4333-8444-555555555555";
const route = `custom:${ID}` as const;

/** Pretend server: answers each request with one status and body. */
function answer(status: number, body: string, headers: Record<string, string> = {}) {
  net.request.mockImplementation((_options: unknown, onResponse: (res: unknown) => void) => {
    const req = Object.assign(new EventEmitter(), {
      destroyed: false,
      destroy() {
        req.destroyed = true;
      },
      end() {
        const res = Object.assign(new EventEmitter(), { statusCode: status, headers, resume() {} });
        onResponse(res);
        setTimeout(() => {
          res.emit("data", Buffer.from(body));
          res.emit("end");
        });
      },
    });
    return req;
  });
}

beforeEach(() => {
  net.lookup.mockReset();
  net.request.mockReset();
});

describe("safe fetch", () => {
  const safeFetch = createSafeFetch({ maxResponseBytes: 100 });

  it("refuses a public name that resolves to a private address, without connecting", async () => {
    net.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }, { address: "169.254.169.254", family: 4 }]);
    await expect(safeFetch("https://evil.example.com/v1")).rejects.toThrow(/private network/);
    expect(net.request).not.toHaveBeenCalled();
  });

  it("connects to the checked address even if DNS changes afterwards", async () => {
    net.lookup.mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }]).mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);
    answer(200, "ok");
    expect(await (await safeFetch("https://api.example.com/v1")).text()).toBe("ok");
    const options = net.request.mock.calls[0][0];
    const one = vi.fn();
    options.lookup("api.example.com", {}, one);
    expect(one).toHaveBeenCalledWith(null, "93.184.216.34", 4);
    const all = vi.fn();
    options.lookup("api.example.com", { all: true }, all);
    expect(all).toHaveBeenCalledWith(null, [{ address: "93.184.216.34", family: 4 }]);
    expect(options.servername).toBe("api.example.com");
    expect(net.lookup).toHaveBeenCalledTimes(1);
  });

  it("does not follow redirects", async () => {
    net.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    answer(302, "", { location: "https://127.0.0.1/" });
    expect((await safeFetch("https://api.example.com/v1")).status).toBe(302);
    expect(net.request).toHaveBeenCalledTimes(1);
  });

  it("stops reading past the size limit", async () => {
    net.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    answer(200, "x".repeat(101));
    await expect((await safeFetch("https://api.example.com/v1")).text()).rejects.toThrow(/more data/);
  });
});

describe("saving a custom API", () => {
  const existing = { base_url: "https://api.example.com/v1", key_hint: "1234" };
  const update = vi.fn();
  function fakeDb() {
    const query: Record<string, unknown> = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: existing, error: null }),
      update: (values: unknown) => {
        update(values);
        return query;
      },
      then: (resolve: (v: unknown) => void) => resolve({ data: [{ id: ID }], error: null }),
    };
    return { from: () => query } as unknown as GaiaSupabaseClient;
  }
  const input = { id: ID, name: "Mine", modelId: "m" };

  beforeEach(() => {
    update.mockReset();
    vi.stubEnv("GAIA_KEYS_SECRET", randomBytes(32).toString("base64"));
  });

  it("refuses to send a saved key to a new address", async () => {
    await expect(saveCustomApi(fakeDb(), "u", { ...input, baseUrl: "https://other.example.com/v1" })).rejects.toThrow(/enter the API key again/);
    expect(update).not.toHaveBeenCalled();
  });
  it("accepts a new address with a new key, and stores it encrypted", async () => {
    await saveCustomApi(fakeDb(), "u", { ...input, baseUrl: "https://other.example.com/v1", apiKey: "my-plain-key-9876" });
    expect(update.mock.calls[0][0].key_hint).toBe("9876");
    expect(JSON.stringify(update.mock.calls[0][0])).not.toContain("my-plain-key");
  });
  it("keeps the saved key while the address is the same", async () => {
    await saveCustomApi(fakeDb(), "u", { ...input, baseUrl: "https://api.example.com/v1/chat/completions" });
    expect(update.mock.calls[0][0]).not.toHaveProperty("ciphertext");
  });
});

describe("custom APIs in the fallback order", () => {
  const hasKey = { nvidia: true, groq: true, gemini: false, openrouter: false, [route]: true };
  const preferences = [{ providerId: route, priority: 1, isEnabled: true, preferredModel: "my-model" }];

  it("uses the user's order, with the saved model and name", () => {
    const plan = buildAttemptPlan({ routing: { mode: "auto" }, preferences, hasKey, labels: { [route]: "Mine" } });
    expect(plan.attempts).toContainEqual({ providerId: route, modelId: "my-model", label: "Mine" });
  });
  it("is left out of background jobs", () => {
    const plan = buildAttemptPlan({ routing: { mode: "auto" }, preferences, hasKey, purpose: "cheap" });
    expect(plan.attempts.map((a) => a.providerId)).toEqual(["groq", "nvidia"]);
  });
  it("only accepts well-formed route ids", () => {
    expect(isRouteId(route)).toBe(true);
    expect(isRouteId("groq")).toBe(true);
    expect(isRouteId("custom:1,id.neq.0")).toBe(false);
  });
  it("gets its own line in usage stats", () => {
    const row = { provider_id: "custom", custom_provider_id: ID, model: "m", status: "success" as const, prompt_tokens: 1, completion_tokens: 2, latency_ms: 5, http_status: null, error_message: null, created_at: "2026-12-15" };
    expect(aggregateUsage([row]).byProvider.find((p) => p.providerId === route)?.successes).toBe(1);
  });
});

describe("failures", () => {
  const http = (statusCode: number, message: string) => new APICallError({ message, url: "u", requestBodyValues: {}, statusCode });
  const failed: AttemptResult = { ok: false, aborted: false, refused: false, timedOut: false, text: "", unfinishedStepText: "", responseMessages: [], producedOutput: false };

  it("removes a custom key the API repeats in its error", () => {
    expect(classifyError(http(401, "bad key hunter2-odd-format"), { secrets: ["hunter2-odd-format"] }).detail).not.toContain("hunter2");
  });
  it("moves past any number of retired models in Auto", async () => {
    const out = await runWithFallback({
      plan: [
        { providerId: "nvidia", modelId: "a" },
        { providerId: "groq", modelId: "b" },
        { providerId: "gemini", modelId: "c" },
      ],
      health: new ProviderHealth(),
      sleep: async () => {},
      run: async (a) =>
        a.providerId === "nvidia"
          ? { ...failed, error: http(404, "not found") }
          : a.providerId === "groq"
            ? { ...failed, error: http(400, "The model `b` has been decommissioned") }
            : { ...failed, ok: true, text: "hi" },
    });
    expect(out.finishedBy?.providerId).toBe("gemini");
    expect(out.failures[0].failure.userMessage).toMatch(/Model for Auto/);
  });
});
