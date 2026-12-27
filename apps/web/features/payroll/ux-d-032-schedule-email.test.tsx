// UX-D-032 (PayrollReports.dc.html L2348: the header's "Schedule email", lucide mail; owner decision
// D-81 (2)): the report on screen emailed to the person who schedules it, weekly on a weekday or
// monthly on a day, as a sign-in link, never the figures; changed or stopped by them. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ScheduleEmailButton } from "./report-schedule";

type S = { report: string; frequency: string; weekday: number | null; monthDay: number | null; nextRunOn: string; lastSentOn: string | null };
function page(first: S[], over?: (c: Call) => Reply | undefined, emailReady = true) {
  let data = first;
  const fake = routedApi((c) => {
    const o = over?.(c);
    if (o) return o;
    if (c.url === "/payroll/report-schedules" && c.method === "GET") return [200, { data, emailReady }];
    if (c.url === "/payroll/report-schedules/register" && c.method === "PUT") {
      const b = c.body as { frequency: string; weekday?: number; monthDay?: number };
      const s = { report: "register", frequency: b.frequency, weekday: b.weekday ?? null, monthDay: b.monthDay ?? null, nextRunOn: "2027-01-04", lastSentOn: null };
      data = [s];
      return [200, s];
    }
    if (c.url === "/payroll/report-schedules/register" && c.method === "DELETE") {
      data = [];
      return [204];
    }
    return [404];
  });
  const view = render(<ScheduleEmailButton api={fake.api} report="register" reportLabel="Salary register" />);
  return { ...fake, ...view };
}

describe("Schedule email (UX-D-032)", () => {
  it("schedules the report on screen weekly, a link only, and says when the first goes", async () => {
    const user = userEvent.setup();
    const { calls, container } = page([]);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Schedule email" }));
    const dialog = await screen.findByRole("dialog", { name: "Schedule email: Salary register" });
    expect(within(dialog).getByText(/a link to sign in and open this report\. It holds no figures/)).toBeTruthy();
    await user.click(within(dialog).getByRole("radio", { name: "Weekly" }));
    await user.selectOptions(within(dialog).getByLabelText("Day of the week"), "1");
    await user.click(within(dialog).getByRole("button", { name: "Save schedule" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ frequency: "weekly", weekday: 1 });
    expect(await screen.findByText("Email scheduled")).toBeTruthy();
    expect(screen.getByText(/The first goes on 4 Jan 2027/)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the schedule set, changes it to monthly and stops it", async () => {
    const user = userEvent.setup();
    const { calls } = page([{ report: "register", frequency: "weekly", weekday: 1, monthDay: null, nextRunOn: "2027-01-04", lastSentOn: "2026-12-28" }]);
    await user.click(screen.getByRole("button", { name: "Schedule email" }));
    const dialog = await screen.findByRole("dialog", { name: "Schedule email: Salary register" });
    expect(await within(dialog).findByText("Emailed every Monday. Next on 4 Jan 2027.")).toBeTruthy();
    await user.click(within(dialog).getByRole("radio", { name: "Monthly" }));
    await user.selectOptions(within(dialog).getByLabelText("Day of the month"), "2");
    await user.click(within(dialog).getByRole("button", { name: "Save schedule" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ frequency: "monthly", monthDay: 2 }));
    await user.click(screen.getByRole("button", { name: "Schedule email" }));
    const again = await screen.findByRole("dialog", { name: "Schedule email: Salary register" });
    await user.click(await within(again).findByRole("button", { name: "Stop emails" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
    expect(await screen.findByText("Emails stopped")).toBeTruthy();
  });

  it("says when the company does not send email yet", async () => {
    const user = userEvent.setup();
    page([], undefined, false);
    await user.click(screen.getByRole("button", { name: "Schedule email" }));
    expect(await screen.findByText(/Your company does not send email yet/)).toBeTruthy();
  });

  it("says why a schedule was refused, and keeps the dialog open", async () => {
    const user = userEvent.setup();
    page([], (c) => (c.method === "PUT" ? [403, { status: 403, code: "forbidden" }] : undefined));
    await user.click(screen.getByRole("button", { name: "Schedule email" }));
    const dialog = await screen.findByRole("dialog", { name: "Schedule email: Salary register" });
    await user.selectOptions(within(dialog).getByLabelText("Day of the month"), "5");
    await user.click(within(dialog).getByRole("button", { name: "Save schedule" }));
    expect(await within(dialog).findByText("Only people who read this report for every branch can schedule it.")).toBeTruthy();
  });
});
