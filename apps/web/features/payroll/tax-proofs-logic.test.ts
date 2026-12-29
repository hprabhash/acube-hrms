// Words and rules of the tax proof screens (TAX-002; IMP-138 on IMP-137's API;
// DESIGN_SPEC_TAX_PROOFS.md). Pure functions over the API's answers.
import { describe, expect, it } from "vitest";
import type { Schemas } from "@acube/api-client";
import {
  proofsToDo,
  proofWords,
  deadlineWords,
  eventWords,
  inSegment,
  itemState,
  matches,
  progress,
  proofRefusal,
  SECTION_WORDS,
  statusWords,
  submitRefusal,
  verifyCap,
  wholeRupees,
} from "./tax-proofs-logic";

type Item = Schemas["MyTaxProofItem"];
type Proof = Schemas["TaxProof"];

const proof = (over: Partial<Proof> = {}): Proof => ({
  id: "p1",
  employee: { id: "e1", code: "ATS-000001", name: "Asha A" },
  taxYear: 2026,
  section: "c80",
  item: "ppf",
  declared: "150000.00",
  claimed: "150000.00",
  verified: null,
  status: "submitted",
  reason: null,
  round: 1,
  version: 1,
  submittedAt: "2026-12-10T05:30:00Z",
  reviewedAt: null,
  files: [],
  ...over,
});
const item = (section: Item["section"], declared: string, p: Proof | null = null): Item => ({ section, item: section === "c80" ? "ppf" : null, declared, proof: p });

describe("itemState and progress", () => {
  it("names each item's state from its declared amount and proof", () => {
    expect(itemState(item("d80g", "0.00"))).toBe("not_declared");
    expect(itemState(item("hra", "216000.00"))).toBe("not_submitted");
    expect(itemState(item("c80", "150000.00", proof({ status: "needs_info" })))).toBe("needs_info");
  });

  it("counts declared items whose proof is under review or verified as done (the ring, L2639)", () => {
    const items = [
      item("c80", "150000.00", proof()),
      item("hra", "216000.00", proof({ section: "hra", status: "needs_info" })),
      item("home_loan", "200000.00", proof({ section: "home_loan", status: "verified", verified: "180000.00" })),
      item("d80e", "30000.00"),
      item("d80g", "0.00"),
    ];
    expect(progress(items)).toEqual({ done: 2, req: 4, pct: 50 });
    expect(progress([item("c80", "0.00")])).toEqual({ done: 0, req: 0, pct: 100 });
  });
});

describe("proofsToDo", () => {
  // D-70 (UX-D-014): the Proofs tab's chip, the declared items still waiting on the employee: no
  // proof yet, payroll asked for more, or rejected. None once the year is closed or off the old regime.
  const items = [
    item("c80", "150000.00", proof()),
    item("hra", "216000.00", proof({ section: "hra", status: "needs_info" })),
    item("home_loan", "200000.00", proof({ section: "home_loan", status: "rejected" })),
    item("d80d_self", "25000.00", proof({ section: "d80d_self", status: "verified", verified: "25000.00" })),
    item("d80e", "30000.00"),
    item("d80g", "0.00"),
  ];
  it("counts the items the employee has to act on", () => {
    expect(proofsToDo({ regime: "old", yearClosed: false, items })).toBe(3);
  });
  it("is none off the old regime or once the year is closed", () => {
    expect(proofsToDo({ regime: "new", yearClosed: false, items })).toBe(0);
    expect(proofsToDo({ regime: null, yearClosed: false, items })).toBe(0);
    expect(proofsToDo({ regime: "old", yearClosed: true, items })).toBe(0);
  });
});

describe("statusWords", () => {
  it("gives the design's words and tones (STT L2245, L2643)", () => {
    expect(statusWords("submitted")).toEqual(["Under review", "info"]);
    expect(statusWords("verified")).toEqual(["Verified", "success"]);
    expect(statusWords("needs_info")).toEqual(["Needs info", "warning"]);
    expect(statusWords("rejected")).toEqual(["Rejected", "error"]);
    expect(statusWords("not_submitted")).toEqual(["Not submitted", "warning"]);
    expect(statusWords("not_declared")).toEqual(["Not declared", "neutral"]);
  });
  it("labels every section; each reaches TDS (Z-21, KL-104 resolved)", () => {
    expect(SECTION_WORDS.c80.label).toBe("80C (all except PF)");
    expect(SECTION_WORDS.hra.label).toBe("House rent (HRA)");
    expect(SECTION_WORDS.home_loan.label).toBe("Home loan interest");
    expect(SECTION_WORDS.d80e.label).toBe("80E");
    expect(SECTION_WORDS.d80d_self.label).toBe("80D self and family");
    expect(SECTION_WORDS.d80d_parents.label).toBe("80D parents");
    expect(SECTION_WORDS.nps.label).toBe("NPS 80CCD(1B)");
    expect(Object.values(SECTION_WORDS).some((w) => "tds" in w)).toBe(false);
  });
  it("names an 80C proof by its item and the earlier employer's tax (Z-21f)", () => {
    expect(proofWords("c80", "ppf").label).toBe("80C · Public Provident Fund (PPF)");
    expect(proofWords("c80", "all").label).toBe("80C · all items as one");
    expect(proofWords("c80", null).label).toBe("80C (all except PF)");
    expect(proofWords("hra", null)).toEqual(SECTION_WORDS.hra);
    expect(proofWords("previous", null).label).toBe("Previous employer's tax (Form 122)");
  });
});

describe("deadlineWords", () => {
  it("counts the days left to the proofs-due date", () => {
    expect(deadlineWords("2027-02-15", false, "2026-12-15")).toEqual({ text: "Proofs due 15 Feb 2027 · 62 days left", tone: "warning" });
    expect(deadlineWords("2026-12-16", false, "2026-12-15").text).toBe("Proofs due 16 Dec 2026 · 1 day left");
    expect(deadlineWords("2026-12-15", false, "2026-12-15").text).toBe("Proofs due today, 15 Dec 2026");
  });
  it("says when the date has passed or is not set", () => {
    expect(deadlineWords("2026-12-01", true, "2026-12-15")).toEqual({ text: "Proofs were due 1 Dec 2026", tone: "error" });
    expect(deadlineWords(null, false, "2026-12-15")).toEqual({ text: "Payroll hasn't set a proof deadline yet", tone: "muted" });
  });
});

describe("amounts", () => {
  it("reads whole rupees above nil only", () => {
    expect(wholeRupees("125000")).toBe("125000.00");
    expect(wholeRupees(" 7 ")).toBe("7.00");
    expect(wholeRupees("0")).toBeNull();
    expect(wholeRupees("")).toBeNull();
    expect(wholeRupees("12.5")).toBeNull();
    expect(wholeRupees("-4")).toBeNull();
    expect(wholeRupees("12345678901")).toBeNull();
  });
  it("caps a verification at the lower of the proof and the declared amount", () => {
    expect(verifyCap({ claimed: "128000.00", declared: "150000.00" })).toBe("128000.00");
    expect(verifyCap({ claimed: "320000.00", declared: "300000.00" })).toBe("300000.00");
  });
});

describe("the queue", () => {
  const row: Schemas["TaxProofQueueItem"] = {
    id: "p1",
    employee: { id: "e1", code: "ATS-000042", name: "Farhan Ahmed" },
    item: null,
    branch: "Coimbatore",
    section: "hra",
    declared: "216000.00",
    claimed: "180000.00",
    verified: null,
    status: "needs_info",
    submittedAt: "2026-12-10T05:30:00Z",
    reviewedAt: null,
    files: 2,
  };
  it("puts under review and needs info in To review, verified and rejected in Done", () => {
    expect(inSegment("submitted", "review")).toBe(true);
    expect(inSegment("needs_info", "review")).toBe(true);
    expect(inSegment("verified", "done")).toBe(true);
    expect(inSegment("rejected", "done")).toBe(true);
    expect(inSegment("verified", "review")).toBe(false);
    expect(inSegment("submitted", "all")).toBe(true);
  });
  it("searches the name, code, section and branch", () => {
    expect(matches(row, "farhan")).toBe(true);
    expect(matches(row, "000042")).toBe(true);
    expect(matches(row, "house rent")).toBe(true);
    expect(matches(row, "coimbatore")).toBe(true);
    expect(matches(row, "pune")).toBe(false);
    expect(matches(row, "  ")).toBe(true);
  });
});

describe("refusals", () => {
  it("says why a decision was refused", () => {
    expect(proofRefusal({ kind: "conflict", code: "state" })).toBe("This proof has changed since you opened it. Refresh to see where it stands.");
    expect(proofRefusal({ kind: "conflict", code: "year_closed" })).toBe("The tax year's March payroll is approved; its proofs no longer change.");
    expect(proofRefusal({ kind: "conflict", code: "not_declared" })).toBe("The section is no longer declared under the old regime; reject the proof instead.");
    expect(proofRefusal({ kind: "forbidden" })).toBe("You can't decide your own proof, or you don't have permission to decide proofs.");
    expect(proofRefusal({ kind: "invalid", fields: { reason: "required" } })).toBe("Give a reason, in 3 to 500 characters.");
    expect(proofRefusal({ kind: "invalid", fields: { verified: "above_limit" } })).toBe("Verify at most the lower of the proof and the declared amount.");
    expect(proofRefusal({ kind: "invalid", fields: { verified: "required" } })).toBe("Enter an amount above nil, or reject the proof.");
    expect(proofRefusal({ kind: "not_found" })).toBe("This proof no longer exists. Refresh the page.");
  });
  it("says why a submission was refused", () => {
    expect(submitRefusal({ kind: "conflict", code: "not_declared" })).toBe("Declare this section under the old regime and submit your declaration first.");
    expect(submitRefusal({ kind: "conflict", code: "verified" })).toBe("This proof is verified. Ask payroll to undo the verification to submit it again.");
    expect(submitRefusal({ kind: "conflict", code: "year_closed" })).toBe("The tax year's March payroll is approved; its proofs no longer change.");
    expect(submitRefusal({ kind: "conflict", code: "no_employee_record" })).toMatch(/employee record/);
    expect(submitRefusal({ kind: "invalid", fields: { claimed: "required" } })).toBe("Enter the amount your documents support, in whole rupees above nil.");
    expect(submitRefusal({ kind: "invalid", fields: { fileIds: "count" } })).toBe("Add one to five files.");
    expect(submitRefusal({ kind: "invalid", fields: { fileIds: "file" } })).toBe("Upload the files again: a file belongs to one proof.");
  });
});

describe("eventWords", () => {
  const ev = (over: Partial<Schemas["TaxProofEvent"]>): Schemas["TaxProofEvent"] => ({
    action: "submitted",
    status: "submitted",
    claimed: "150000.00",
    verified: null,
    reason: null,
    round: 1,
    at: "2026-12-10T05:30:00Z",
    ...over,
  });
  it("tells the history in words", () => {
    expect(eventWords(ev({}))).toBe("Submitted ₹1,50,000 · round 1");
    expect(eventWords(ev({ action: "resubmitted", round: 2, claimed: "140000.00" }))).toBe("Submitted again ₹1,40,000 · round 2");
    expect(eventWords(ev({ action: "verified", status: "verified", verified: "120000.00" }))).toBe("Verified at ₹1,20,000");
    expect(eventWords(ev({ action: "needs_info", status: "needs_info" }))).toBe("Asked for more information");
    expect(eventWords(ev({ action: "rejected", status: "rejected" }))).toBe("Rejected");
    expect(eventWords(ev({ action: "undone" }))).toBe("Decision undone; back under review");
  });
});
