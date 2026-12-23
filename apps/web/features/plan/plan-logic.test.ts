// Z-50b (owner decision D-33; IMP-360): the admins' banners for the company's trial and seats.
import { describe, expect, it } from "vitest";
import { planNotices, type Plan } from "./plan-logic";

const plan = (over: Partial<Plan>): Plan => ({ state: "none", trialEndsOn: null, graceEndsOn: null, seatLimit: null, seatsUsed: 10, ...over });

describe("planNotices", () => {
  it("says nothing without a trial or a limit, and nothing early in a trial", () => {
    expect(planNotices(plan({}), "2026-12-23")).toEqual([]);
    expect(planNotices(plan({ state: "trial", trialEndsOn: "2027-01-20", graceEndsOn: "2027-02-03" }), "2026-12-23")).toEqual([]);
  });

  it("reminds in the last seven days of the trial", () => {
    const [n] = planNotices(plan({ state: "trial", trialEndsOn: "2026-12-30", graceEndsOn: "2027-01-13" }), "2026-12-23");
    expect(n).toEqual({ tone: "info", title: "Your trial ends on 30 Dec 2026", detail: "Ask your ACUBE contact to extend it or move to a paid plan. Nothing changes until then." });
  });

  it("warns through the grace, and says when changes stop", () => {
    const [n] = planNotices(plan({ state: "grace", trialEndsOn: "2026-12-20", graceEndsOn: "2027-01-03" }), "2026-12-23");
    expect(n?.tone).toBe("warning");
    expect(n?.title).toBe("Your trial ended on 20 Dec 2026");
    expect(n?.detail).toBe("From 4 Jan 2027 the company becomes read-only: people can sign in, view and download, but nothing new can be added. Ask your ACUBE contact to extend the trial.");
  });

  it("says when the company is read-only", () => {
    const [n] = planNotices(plan({ state: "read_only", trialEndsOn: "2026-11-01", graceEndsOn: "2026-11-15" }), "2026-12-23");
    expect(n).toEqual({
      tone: "error",
      title: "Your company is read-only",
      detail: "The trial ended on 1 Nov 2026. People can sign in, view and download; nothing else can change until your ACUBE contact extends the trial.",
    });
  });

  it("warns at 90% of the seats, and at the limit", () => {
    expect(planNotices(plan({ seatLimit: 50, seatsUsed: 44 }), "2026-12-23")).toEqual([]);
    expect(planNotices(plan({ seatLimit: 50, seatsUsed: 45 }), "2026-12-23")).toEqual([
      { tone: "warning", title: "45 of 50 seats used", detail: "At the limit no one new can be added. Ask your ACUBE contact to raise it." },
    ]);
    expect(planNotices(plan({ seatLimit: 50, seatsUsed: 50 }), "2026-12-23")[0]?.title).toBe("All 50 seats used");
  });

  it("gives both, the trial first", () => {
    const n = planNotices(plan({ state: "grace", trialEndsOn: "2026-12-20", graceEndsOn: "2027-01-03", seatLimit: 10, seatsUsed: 10 }), "2026-12-23");
    expect(n.map((x) => x.tone)).toEqual(["warning", "warning"]);
  });
});
