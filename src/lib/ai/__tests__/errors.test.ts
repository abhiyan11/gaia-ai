import { APICallError } from "ai";
import { describe, expect, it } from "vitest";

import { classifyError } from "../errors";

function apiError(statusCode: number, headers: Record<string, string> = {}, message = "err") {
  return new APICallError({ message, url: "https://x", requestBodyValues: {}, statusCode, responseHeaders: headers });
}

describe("classifyError", () => {
  it("treats 429 as rate limited and reads Retry-After", () => {
    const c = classifyError(apiError(429, { "retry-after": "30" }));
    expect(c.kind).toBe("rate_limited");
    expect(c.fallback).toBe(true);
    expect(c.cooldownMs).toBe(30_000);
  });
  it("treats 401 as an auth error without retrying", () => {
    const c = classifyError(apiError(401));
    expect(c.kind).toBe("auth_error");
    expect(c.retrySameProvider).toBe(false);
    expect(c.fallback).toBe(true);
  });
  it("retries 5xx on the same provider", () => {
    const c = classifyError(apiError(503));
    expect(c.kind).toBe("provider_error");
    expect(c.retrySameProvider).toBe(true);
  });
  it("marks our own timer as a timeout", () => {
    expect(classifyError(new Error("x"), { timedOut: true }).kind).toBe("timeout");
  });
  it("marks other 4xx as invalid request", () => {
    expect(classifyError(apiError(400)).kind).toBe("invalid_request");
  });
  it("treats AbortError as aborted", () => {
    const e = new Error("stop");
    e.name = "AbortError";
    expect(classifyError(e).kind).toBe("aborted");
  });
});
