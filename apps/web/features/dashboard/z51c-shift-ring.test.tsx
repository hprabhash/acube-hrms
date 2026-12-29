// Z-51c (IMP-348; KL-97; Main.dc.html `.datt`): the Today card's ring of time worked against the
// day's shift, the day's timeline and "Shift ends". The shift is the day's scheduled shift from
// /me/attendance/days; without one the card keeps its facts and draws neither. Fictional data.
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { Dashboard } from "./dashboard";
import { shiftView } from "./dashboard-logic";

const TZ = "Asia/Kolkata";
const shift = { id: "s1", name: "General", startTime: "09:30", endTime: "18:30" };
// 09:12 IST is 03:42Z; 13:36 IST is 08:06Z.
const inAt = { direction: "in" as const, punchedAt: "2026-12-12T03:42:00Z" };

describe("shiftView", () => {
  it("measures the time worked against the shift and says when it ends", () => {
    const v = shiftView(shift, [inAt], new Date("2026-12-12T08:06:00Z"), TZ, true);
    expect(v.shiftMinutes).toBe(540);
    expect(v.percent).toBe(49); // 4h 24m of 9h
    expect(v.shiftWords).toBe("9h");
    expect(v.ends).toBe("18:30 · 4h 54m left");
    expect(v.line).not.toBeNull();
    // 09:00 to 19:00, a tick every 3 hours at its own place (19:00 is not a tick).
    expect(v.line!.ticks).toEqual([
      { label: "09:00", at: 0 },
      { label: "12:00", at: 30 },
      { label: "15:00", at: 60 },
      { label: "18:00", at: 90 },
    ]);
    expect(v.line!.label).toBe("Shift 09:30 to 18:30. Worked from 09:12 to now.");
    expect(v.line!.now).not.toBeNull();
  });

  it("caps the ring at the full shift, says when the shift has ended, and ends the work at the check-out", () => {
    const out = { direction: "out" as const, punchedAt: "2026-12-12T13:30:00Z" }; // 19:00 IST
    const v = shiftView(shift, [inAt, out], new Date("2026-12-12T14:00:00Z"), TZ, false);
    expect(v.percent).toBe(100);
    expect(v.ends).toBe("18:30 · ended");
    expect(v.line!.label).toBe("Shift 09:30 to 18:30. Worked from 09:12 to 19:00.");
    expect(v.line!.now).toBeNull();
  });

  it("draws no timeline for a shift that crosses midnight, and words part hours", () => {
    const night = { id: "s2", name: "Night", startTime: "22:00", endTime: "06:30" };
    const v = shiftView(night, [], new Date("2026-12-12T17:00:00Z"), TZ, false);
    expect(v.shiftMinutes).toBe(510);
    expect(v.shiftWords).toBe("8h 30m");
    expect(v.percent).toBe(0);
    expect(v.line).toBeNull();
  });
});

describe("the Today card with the day's shift", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T08:06:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  const props = { today: "2026-12-12", timeZone: TZ, greeting: "Good afternoon", firstName: "Asha", fullName: "Asha A", organization: "Acubetech", hasEmployee: true };
  const route = (withShift: boolean, punched = true) =>
    routedApi((c) => {
      if (c.url === "/me/attendance/today") return [200, { date: "2026-12-12", checkedIn: punched, locationRequested: false, punches: punched ? [{ id: "p1", source: "web", ...inAt }] : [] }];
      if (c.url === "/me/attendance/days")
        return [200, { month: "2026-12", lateDays: 0, data: [{ date: "2026-12-12", kind: "working", shift: withShift ? shift : null }] }];
      return [404, { status: 404, title: "Not found" }];
    });

  it("draws the ring, the timeline and when the shift ends", async () => {
    const { api, calls } = route(true);
    const { container } = render(<Dashboard api={api} {...props} />);
    const today = screen.getByRole("region", { name: "Today" });
    expect(await within(today).findByRole("img", { name: "4h 24m worked of a 9h shift" })).toBeTruthy();
    expect(within(today).getByText("of 9h shift")).toBeTruthy();
    expect(within(today).getByRole("img", { name: "Shift 09:30 to 18:30. Worked from 09:12 to now." })).toBeTruthy();
    expect(within(today).getByText("Shift ends")).toBeTruthy();
    expect(within(today).getByText("18:30 · 4h 54m left")).toBeTruthy();
    expect(calls.find((c) => c.url === "/me/attendance/days")?.search).toContain("month=2026-12");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("before the first check-in, says when the shift ends, or that none is scheduled (IMP-418)", async () => {
    const { unmount } = render(<Dashboard api={route(true, false).api} {...props} />);
    expect((await screen.findByText("Shift ends")).nextSibling?.textContent).toBe("18:30 · 4h 54m left");
    unmount();
    render(<Dashboard api={route(false, false).api} {...props} />);
    expect((await screen.findByText("Shift")).nextSibling?.textContent).toBe("None scheduled today");
  });

  it("keeps the facts without a ring when the day has no shift", async () => {
    const { api } = route(false);
    render(<Dashboard api={api} {...props} />);
    const today = screen.getByRole("region", { name: "Today" });
    expect(await within(today).findByText("Worked so far")).toBeTruthy();
    expect(within(today).queryByRole("img", { name: /worked of a/ })).toBeNull();
    expect(within(today).queryByText("Shift ends")).toBeNull();
  });
});
