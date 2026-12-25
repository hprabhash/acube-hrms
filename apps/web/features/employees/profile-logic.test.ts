// Profile figures (UX-B-014, UX-B-019): tenure, the work anniversary, the month's day counts and
// the team list. Pure arithmetic over what the API returns; no rule is decided here.
import { describe, expect, it } from "vitest";
import { anniversary, dayAndMonth, joinedOn, monthSummary, teamOf, tenure, tenureWords } from "./profile-logic";

describe("tenure", () => {
  it("counts whole calendar months from joining", () => {
    expect(tenure("2021-07-12", "2026-12-01")).toBe(64);
    expect(tenure("2021-07-12", "2026-12-12")).toBe(65);
    expect(tenure("2026-11-30", "2026-12-25")).toBe(0);
  });

  it("is null before the joining date, or without one", () => {
    expect(tenure("2027-01-04", "2026-12-25")).toBeNull();
    expect(tenure(undefined, "2026-12-25")).toBeNull();
  });

  it("reads as the design's short words", () => {
    expect(tenureWords(64)).toBe("5y 4m");
    expect(tenureWords(11)).toBe("11 mo");
    expect(tenureWords(0)).toBe("0 mo");
    expect(tenureWords(24)).toBe("2y 0m");
  });
});

describe("anniversary", () => {
  it("gives the next anniversary's day and the years it completes", () => {
    expect(anniversary("2021-07-12", "2026-12-25")).toEqual({ day: "12 July", years: 6, year: 2027 });
    expect(anniversary("2021-07-12", "2026-07-12")).toEqual({ day: "12 July", years: 5, year: 2026 });
  });

  it("is null without a joining date", () => {
    expect(anniversary(undefined, "2026-12-25")).toBeNull();
  });

  it("writes a date as its day and month", () => {
    expect(dayAndMonth("1995-03-14")).toBe("14 March");
  });
});

describe("monthSummary", () => {
  const day = (date: string, kind: string, extra: object = {}) => ({ date, kind, workedMinutes: 0, workFromHome: false, ...extra });

  it("counts the month's days by what they were, and adds the worked minutes", () => {
    const s = monthSummary([
      day("2026-12-01", "worked", { workedMinutes: 480 }),
      day("2026-12-02", "worked", { workedMinutes: 450, workFromHome: true }),
      day("2026-12-03", "leave"),
      day("2026-12-04", "holiday"),
      day("2026-12-05", "weekly_off"),
      day("2026-12-06", "no_record"),
      day("2026-12-07", "upcoming"),
    ]);
    expect(s).toEqual({ worked: 1, workFromHome: 1, leave: 1, holiday: 1, minutes: 930 });
  });
});

describe("teamOf", () => {
  const person = (id: string, name: string, status = "active", title: string | null = "Engineer") => ({
    id,
    displayName: name,
    status,
    position: title ? { designation: { id: "g", name: title } } : null,
  });

  it("lists the department's people without the person and those who left, the manager first", () => {
    const rows = [person("a", "Asha"), person("me", "Divya"), person("k", "Karthik", "active", "Manager"), person("x", "Xavier", "exited"), person("b", "Bala", "probation", null)];
    expect(teamOf(rows, "me", { id: "k", displayName: "Karthik" })).toEqual([
      { id: "k", name: "Karthik", title: "Manager", manager: true },
      { id: "a", name: "Asha", title: "Engineer", manager: false },
      { id: "b", name: "Bala", title: null, manager: false },
    ]);
  });

  it("keeps a manager from another department at the top, without a title", () => {
    expect(teamOf([person("a", "Asha")], "me", { id: "k", displayName: "Karthik" })).toEqual([
      { id: "k", name: "Karthik", title: null, manager: true },
      { id: "a", name: "Asha", title: "Engineer", manager: false },
    ]);
  });
});

describe("joinedOn", () => {
  it("reads the joining date only where the API gave one", () => {
    expect(joinedOn({ id: "e1", joiningDate: "2021-07-12" })).toBe("2021-07-12");
    expect(joinedOn({ id: "e1" })).toBeUndefined();
    expect(joinedOn({ id: "e1", joiningDate: null })).toBeUndefined();
    expect(joinedOn(null)).toBeUndefined();
  });
});
