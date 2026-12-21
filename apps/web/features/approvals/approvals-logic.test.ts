// IMP-159: the words and checks of the approval settings, delegations and the inbox's marks. The
// server decides every value; these only say them and catch a form's mistakes before sending.
import { describe, expect, it } from "vitest";
import {
  daysWords,
  delegationError,
  delegationProblem,
  delegationStatusLabel,
  inboxBadges,
  settingsError,
} from "./approvals-logic";

describe("daysWords", () => {
  it("says a day count, or Off for 0", () => {
    expect(daysWords(2)).toBe("After 2 working days");
    expect(daysWords(1)).toBe("After 1 working day");
    expect(daysWords(0)).toBe("Off");
  });
});

describe("settingsError", () => {
  it("accepts the owner's defaults and turning either off", () => {
    expect(settingsError({ reminderWorkingDays: "2", escalationWorkingDays: "5" })).toEqual({});
    expect(settingsError({ reminderWorkingDays: "0", escalationWorkingDays: "5" })).toEqual({});
    expect(settingsError({ reminderWorkingDays: "3", escalationWorkingDays: "0" })).toEqual({});
  });
  it("refuses whole days out of range and an escalation not after the reminder", () => {
    expect(settingsError({ reminderWorkingDays: "31", escalationWorkingDays: "40" })).toEqual({
      reminderWorkingDays: "Give 0 to 30 working days.",
    });
    expect(settingsError({ reminderWorkingDays: "1.5", escalationWorkingDays: "61" })).toEqual({
      reminderWorkingDays: "Give 0 to 30 working days.",
      escalationWorkingDays: "Give 0 to 60 working days.",
    });
    expect(settingsError({ reminderWorkingDays: "3", escalationWorkingDays: "3" })).toEqual({
      escalationWorkingDays: "Escalate after the reminder: give more working days than the reminder's.",
    });
  });
});

describe("delegationError", () => {
  const today = "2026-12-16";
  it("asks for each part", () => {
    expect(delegationError({ toUserId: "", startDate: "", endDate: "", reason: " " }, today)).toEqual({
      toUserId: "Choose who decides for you.",
      startDate: "Pick a start date.",
      endDate: "Pick an end date.",
      reason: "Give a reason, in 3 to 500 characters.",
    });
  });
  it("refuses a back-dated start and an end before the start", () => {
    expect(delegationError({ toUserId: "u2", startDate: "2026-12-15", endDate: "2026-12-14", reason: "Annual leave" }, today)).toEqual({
      startDate: "Start today or later.",
      endDate: "End on or after the start date.",
    });
    expect(delegationError({ toUserId: "u2", startDate: today, endDate: today, reason: "Annual leave" }, today)).toEqual({});
  });
});

describe("delegationStatusLabel", () => {
  it("says where a delegation stands", () => {
    expect(delegationStatusLabel("scheduled")).toBe("Scheduled");
    expect(delegationStatusLabel("active")).toBe("Active now");
    expect(delegationStatusLabel("ended")).toBe("Ended");
    expect(delegationStatusLabel("cancelled")).toBe("Cancelled");
  });
});

describe("delegationProblem", () => {
  it("explains the API's refusals", () => {
    expect(delegationProblem({ kind: "conflict", code: "overlapping_delegation" })).toBe(
      "You already delegate for some of these days. Cancel that delegation or pick other dates.",
    );
    expect(delegationProblem({ kind: "conflict", code: "delegation_off" })).toBe("Your company has turned delegation off.");
    expect(delegationProblem({ kind: "conflict", code: "not_cancellable" })).toBe(
      "This delegation has started, so it can no longer be cancelled.",
    );
    expect(delegationProblem({ kind: "error" })).toBeNull();
  });
});

describe("inboxBadges", () => {
  const base = { actingAs: "approver" as const, overdue: false, delegatedBy: null };
  it("marks an overdue step, one escalated to the caller and one held by delegation", () => {
    expect(inboxBadges(base)).toEqual([]);
    expect(inboxBadges({ ...base, overdue: true })).toEqual(["Overdue"]);
    expect(inboxBadges({ ...base, actingAs: "escalated", overdue: true })).toEqual(["Escalated to you", "Overdue"]);
    expect(inboxBadges({ ...base, actingAs: "delegate", delegatedBy: { id: "u2", displayName: "Priya Nair" } })).toEqual([
      "For Priya Nair",
    ]);
    expect(inboxBadges({})).toEqual([]);
  });

  // Z-31a (D-21): HR's second step says who approved the first.
  it("marks a second step with the first step's approver", () => {
    const first = { stepNumber: 1, status: "approved", decidedBy: { id: "u1", displayName: "Mohan Manager" } };
    const second = { stepNumber: 2, status: "pending", decidedBy: null };
    expect(inboxBadges({ ...base, steps: [first, second] })).toEqual(["Second step: Mohan Manager approved"]);
    expect(inboxBadges({ ...base, steps: [{ ...first, status: "pending", decidedBy: null }] })).toEqual([]);
  });
});
