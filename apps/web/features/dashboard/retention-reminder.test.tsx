// Z-42 (owner decision D-19): the dashboard reminds the settings holder while no retention period is
// set, and says nothing once one is, or to anyone else. Fictional data only.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { RetentionReminder } from "./retention-reminder";

const settings = (months: number | null) => ({
  categories: [
    { key: "attendance", kind: "setting", title: "Attendance", covers: "x", countsFrom: "x", legalBasis: "x", source: "x", months, recommendedMonths: null, customised: false },
    { key: "payroll", kind: "kept", title: "Payroll", covers: "x", countsFrom: null, legalBasis: "x", source: "x", months: null, recommendedMonths: null, customised: false },
  ],
});

describe("RetentionReminder (Z-42)", () => {
  it("reminds while no period is set", async () => {
    const f = routedApi((c) => (c.url === "/retention-settings" ? [200, settings(null)] : [500]));
    render(<RetentionReminder api={f.api} show />);
    expect(await screen.findByText("No data retention period is set")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Review data retention" }).getAttribute("href")).toBe("/admin/settings/retention");
  });

  it("says nothing once a period is set, or to someone who does not hold the settings", async () => {
    const f = routedApi((c) => (c.url === "/retention-settings" ? [200, settings(36)] : [500]));
    const { container } = render(<RetentionReminder api={f.api} show />);
    await new Promise((r) => setTimeout(r, 50));
    expect(container.textContent).toBe("");
    const g = routedApi(() => [500]);
    const other = render(<RetentionReminder api={g.api} show={false} />);
    expect(other.container.textContent).toBe("");
    expect(g.calls.length).toBe(0);
  });
});
