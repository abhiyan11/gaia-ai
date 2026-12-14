import { describe, expect, it } from "vitest";

import { assembleInstructions, BASE_INSTRUCTIONS } from "../assemble";
import { estimateTokens, selectRecentMessages, toChatHistory, trimToTokens } from "../budget";

describe("context budgeting", () => {
  it("estimates and trims by tokens", () => {
    expect(estimateTokens("abcd".repeat(10))).toBe(10);
    expect(estimateTokens(trimToTokens("x".repeat(1000), 10))).toBeLessThanOrEqual(12);
  });
  it("keeps the newest messages within budget", () => {
    const history = Array.from({ length: 20 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: `m${i} `.repeat(50) }));
    const sel = selectRecentMessages(history, 200);
    expect(sel.messages.at(-1)).toEqual(history.at(-1));
    expect(sel.dropped).toBeGreaterThan(0);
    expect(sel.messages[0].role).toBe("user");
  });
  it("always keeps the newest message even when too big", () => {
    const sel = selectRecentMessages([{ role: "user", content: "x".repeat(10_000) }], 50);
    expect(sel.messages).toHaveLength(1);
  });
  it("merges an interrupted reply with its continuation and drops errors", () => {
    const h = toChatHistory([
      { id: "1", role: "user", content: "q", status: "complete" },
      { id: "2", role: "assistant", content: "Hel", status: "interrupted" },
      { id: "3", role: "assistant", content: "lo", status: "complete" },
      { id: "4", role: "assistant", content: "", status: "error" },
    ]);
    expect(h).toEqual([{ role: "user", content: "q" }, { role: "assistant", content: "Hello" }]);
  });
  it("assembles instructions within the total budget", () => {
    const text = assembleInstructions({ projectName: "P", projectInstructions: "rule ".repeat(5000), memories: [{ kind: "decision", content: "use zod" }] });
    expect(text.startsWith(BASE_INSTRUCTIONS.slice(0, 20))).toBe(true);
    expect(text).toContain("use zod");
    expect(estimateTokens(text)).toBeLessThan(3000);
  });
});
