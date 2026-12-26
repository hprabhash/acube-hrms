// Z-42 (owner decision D-19): the dashboard reminds the settings holder while no retention period is
// set, and says nothing once one is, or to anyone else. Fictional data only.
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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

  it("says when its answer is in, so the dashboard can show it with the rows below the hero (NFR-04a, CLS)", async () => {
    // It appeared above the hero once its answer came back and moved the whole dashboard down.
    const settled = vi.fn();
    const f = routedApi((c) => (c.url === "/retention-settings" ? [200, settings(null)] : [500]));
    render(<RetentionReminder api={f.api} show onSettled={settled} />);
    expect(settled).not.toHaveBeenCalled();
    expect(await screen.findByText("No data retention period is set")).toBeTruthy();
    expect(settled).toHaveBeenCalled();
    // A failed answer settles too, and someone without the settings is settled at once.
    const failed = vi.fn();
    render(<RetentionReminder api={routedApi(() => [500]).api} show onSettled={failed} />);
    await waitFor(() => expect(failed).toHaveBeenCalled());
    const none = vi.fn();
    render(<RetentionReminder api={routedApi(() => [500]).api} show={false} onSettled={none} />);
    await waitFor(() => expect(none).toHaveBeenCalled());
  });
});
