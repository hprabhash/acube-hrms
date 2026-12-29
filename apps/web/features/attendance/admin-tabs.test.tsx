// D-70 (UX-C-031; AttendanceAdmin.dc.html L1040): the HR attendance tabs, with the count of pending
// corrections on Corrections once the first page of the pending list says how many there are.
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { routedApi } from "@/lib/fake-api";
import { AttendanceAdminTabs } from "./admin-tabs";

const TABS = [
  { id: "corrections", label: "Corrections", icon: "clock" as const, href: "/hr/attendance?tab=corrections" },
  { id: "shifts", label: "Shifts & rules", icon: "gear" as const, href: "/hr/attendance?tab=shifts" },
];

describe("AttendanceAdminTabs", () => {
  it("shows the pending corrections' count on Corrections, asking for the pending list's first page", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/attendance/corrections" ? [200, { data: [], page: { limit: 1, nextCursor: null }, total: 4 }] : [500]));
    render(<AttendanceAdminTabs api={api} current="corrections" tabs={TABS} />);
    const nav = screen.getByRole("navigation", { name: "Attendance sections" });
    expect(await within(nav).findByText("4")).toBeTruthy();
    expect(within(nav).getByRole("link", { name: /Corrections/ }).textContent).toContain("4");
    const q = new URLSearchParams(calls[0]!.search);
    expect(q.get("status")).toBe("pending");
    expect(q.get("limit")).toBe("1");
  });

  it("shows no chip when nothing is pending or the count cannot be read", async () => {
    const { api } = routedApi(() => [200, { data: [], page: { limit: 1, nextCursor: null }, total: 0 }]);
    const { unmount } = render(<AttendanceAdminTabs api={api} current="corrections" tabs={TABS} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole("link", { name: /Corrections/ }).textContent).toBe("Corrections");
    unmount();
    const failing = routedApi(() => [500]);
    render(<AttendanceAdminTabs api={failing.api} current="corrections" tabs={TABS} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByRole("link", { name: /Corrections/ }).textContent).toBe("Corrections");
  });
});
