// IMP-429: what the check of every screen found (2026-12-29), each where the shared part or the
// screen that had it is drawn.
import { render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EmptyState, SelectField, TextField } from "@/components/app/kit";
import { routedApi } from "@/lib/fake-api";
import { SettingsWrap } from "@/features/notifications/settings-sections";
import { HelpdeskQueue } from "@/features/helpdesk/helpdesk-queue";
import { ticket, IRFAN } from "@/features/helpdesk/helpdesk-test-data";
import { GratuityPanel } from "@/features/payroll/gratuity";
import { UpcomingHolidays } from "./upcoming-holidays";

describe("IMP-429, every screen", () => {
  it("an empty list inside a titled card is not a second card", () => {
    render(<EmptyState inCard title="No devices">Text</EmptyState>);
    const box = screen.getByText("No devices").closest("[data-empty-state]")!;
    expect(box.className).not.toMatch(/shadow|rounded/);
    expect(box.className).toContain("border-t");
  });

  it("fields side by side keep their labels on one line when only one has a hint", () => {
    render(
      <>
        <TextField label="Time" hint="24-hour" />
        <SelectField label="Day" options={[]} />
      </>,
    );
    for (const l of ["Time", "Day"]) expect(screen.getByLabelText(l).parentElement!.className).toContain("content-start");
  });

  it("the settings menu shows each description whole", () => {
    render(<SettingsWrap current="security">x</SettingsWrap>);
    const text = screen.getByText(/Passwords, sign-in lockout/);
    expect(text.className).not.toContain("truncate");
    expect(text.closest("section")!.parentElement!.className).toContain("grid-cols-[minmax(0,1fr)]");
  });

  it("someone without access to holidays sees no holiday card, not a refusal", async () => {
    const { api, calls } = routedApi(() => [403, { code: "forbidden" }]);
    const { container } = render(<UpcomingHolidays api={api} today="2026-12-29" />);
    await waitFor(() => expect(calls.length).toBe(2));
    await waitFor(() => expect(container.textContent).toBe(""));
  });

  it("the queue leaves room for the longest status beside Open", async () => {
    const { api } = routedApi((c) =>
      c.url.endsWith("/settings")
        ? [403, {}]
        : [200, { queues: ["payroll"], kpis: { openInQueue: 1, unassigned: 0, closeToSla: 0, resolvedThisWeek: 0, averageFirstReplyMinutes: 60 }, data: [ticket({ id: "a", status: "waiting", assignee: IRFAN })] }],
    );
    render(<HelpdeskQueue api={api} timeZone="Asia/Kolkata" queues={["payroll"]} />);
    const status = await screen.findByRole("columnheader", { name: "Status" });
    expect(status.className).toContain("w-[190px]");
    expect(within(screen.getByRole("table")).getByText(IRFAN.name).className).not.toContain("truncate");
  });

  it("gratuity before it is payable reads as nothing payable yet, not as a fall to 0.00L", () => {
    render(
      <GratuityPanel
        state={{
          kind: "ok",
          data: {
            asOf: "2026-12-29", joiningDate: "2026-01-05", eligibleFrom: "2031-01-05", eligible: false, serviceYears: 0, serviceMonths: 11, yearsCounted: 1,
            wages: "37500.00", accrued: "21635.00", payable: "0.00", perYear: "21635.00",
            projection: [{ years: 2, payable: "0.00" }, { years: 6, payable: "129808.00" }],
            rule: { minYears: 5, source: "Provisional default (BR-GRT-001)" },
          } as never,
        }}
      />,
    );
    const list = screen.getByRole("list", { name: "Gratuity if you stay" });
    expect(within(list).queryByText("₹0.00L")).toBeNull();
    expect(within(list).getByText("₹0")).toBeTruthy();
    expect(screen.getByText(/Nothing is payable before 5 years of service/)).toBeTruthy();
    expect(screen.queryByText(/BR-GRT/)).toBeNull();
  });
});
