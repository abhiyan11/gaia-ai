import { describe, expect, it } from "vitest";

import { isProposalToolOutput, upsertProposal, type FileProposal } from "../proposals";

const p = (id: string, path: string): FileProposal => ({
  id,
  kind: "edit",
  path,
  summary: "s",
  baseFingerprint: "f",
  newContent: "c",
});

describe("proposals", () => {
  it("replaces an older proposal for the same path", () => {
    const list = upsertProposal(upsertProposal([], p("1", "a.ts")), p("2", "a.ts"));
    expect(list.map((x) => x.id)).toEqual(["2"]);
  });

  it("ignores a proposal it already has", () => {
    const list = upsertProposal([p("1", "a.ts")], p("1", "a.ts"));
    expect(list).toHaveLength(1);
  });

  it("recognises valid tool outputs only", () => {
    expect(isProposalToolOutput({ status: "proposed", proposal: p("1", "a") })).toBe(true);
    expect(isProposalToolOutput({ status: "rejected", error: "no" })).toBe(true);
    expect(isProposalToolOutput({ status: "proposed", proposal: { id: 1 } })).toBe(false);
    expect(isProposalToolOutput(null)).toBe(false);
  });
});
