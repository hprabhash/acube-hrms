// IMP-420 (live design session, 2026-12-29): the month on My attendance says what today is, marks it,
// writes a pending correction without a stray comma, and shows each figure's note in full.
// Fictional data.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AttendanceDay } from "./attendance-client";
import { DayPanel, MonthCalendar, MonthStats, dayWords } from "./month-view";

const day = (date: string, over: Partial<AttendanceDay> = {}): AttendanceDay =>
  ({ date, kind: "upcoming", punches: [], workedMinutes: 0, firstIn: null, lastOut: null, holiday: null, leave: null, shift: null, marks: [], flag: null, correction: null, ...over }) as unknown as AttendanceDay;
const TODAY = "2026-12-29";
const calendar = (days: AttendanceDay[]) =>
  render(<MonthCalendar month="2026-12" days={days} selected={null} today={TODAY} timeZone="Asia/Kolkata" onSelect={() => {}} onMonth={() => {}} />);

describe("the attendance month (IMP-420)", () => {
  it("does not call today upcoming before the first check-in", () => {
    expect(dayWords(day(TODAY), TODAY)).toBe("Not checked in yet");
    expect(dayWords(day("2026-12-30"), TODAY)).toBe("Upcoming");
    calendar([day(TODAY), day("2026-12-30")]);
    const today = screen.getByRole("button", { name: /^Tuesday, 29 December, Today/ });
    expect(today.getAttribute("aria-current")).toBe("date");
    expect(screen.getByRole("button", { name: /30 December/ }).getAttribute("aria-current")).toBeNull();
    render(<DayPanel day={day(TODAY)} today={TODAY} timeZone="Asia/Kolkata" />);
    expect(screen.getByText("No check-ins yet.")).toBeTruthy();
  });

  it("keeps the comma before a pending correction for screen readers only", () => {
    calendar([day("2026-12-24", { kind: "no_record", correction: "pending" })]);
    const words = within(screen.getByRole("button", { name: /24 December, No record\s*,\s*correction pending/ })).getByText(/^correction pending$/i);
    expect(words.textContent).not.toContain(",");
  });

  it("shows leave and work from home with different marks, not two blues alone", () => {
    calendar([day("2026-12-01", { kind: "leave", leave: "Casual leave" })]);
    const mark = (name: string) => within(screen.getByRole("list", { name: "Key" })).getByText(name).querySelector("span")!.className;
    expect(mark("Leave")).toContain("rounded-[2px]");
    expect(mark("WFH")).toContain("rounded-full");
  });

  it("never cuts a figure's note short", () => {
    render(<MonthStats days={[]} />);
    for (const li of within(screen.getByRole("list", { name: "This month" })).getAllByRole("listitem")) expect(li.querySelector(".truncate")).toBeNull();
  });
});
