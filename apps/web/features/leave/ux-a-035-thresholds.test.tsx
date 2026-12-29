// UX-A-035 and UX-A-033 (D-78 (2) and (8)): leave policy keeps the dashboard's two thresholds,
// the share of a branch on leave in one day that warns HR and the stretch that counts as long
// leave, saved on their own with the stored weekly offs unchanged. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { LeavePolicy } from "./leave-policy";

describe("the dashboard thresholds", () => {
  it("shows the stored values and saves a change on its own", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/leave/settings" && c.method === "PUT") return [200, { weeklyOffDays: [6, 7], crowdWarnPercent: 20, longLeaveDays: 30, version: '"2"' }];
      if (c.url === "/leave/settings") return [200, { weeklyOffDays: [6, 7], crowdWarnPercent: 25, longLeaveDays: 30, version: '"1"' }];
      if (c.url === "/leave-types") return [200, { data: [] }];
      if (c.url === "/leave/requests") return [200, { data: [], page: { limit: 25, nextCursor: null } }];
      return [404];
    });
    const user = userEvent.setup();
    render(<LeavePolicy api={api} canManage />);
    const card = await screen.findByRole("region", { name: "Dashboard warnings" });
    const share = await within(card).findByLabelText("Warn when this share of a branch is on leave on one day (%)");
    const long = within(card).getByLabelText("Long leave is a stretch of at least (days)");
    expect((share as HTMLInputElement).value).toBe("25");
    expect((long as HTMLInputElement).value).toBe("30");
    const save = within(card).getByRole("button", { name: "Save warnings" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    await user.clear(share);
    await user.type(share, "0");
    await user.click(save);
    expect(within(card).getByText("Give a share of 1 to 100 percent.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    await user.clear(share);
    await user.type(share, "20");
    await user.click(save);
    expect(await screen.findByRole("status", { name: "Dashboard warnings saved" })).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT" && c.url === "/leave/settings")!;
    expect(put.body).toEqual({ weeklyOffDays: [6, 7], crowdWarnPercent: 20, longLeaveDays: 30 });
    expect(put.headers.get("If-Match")).toBe('"1"');
  });

  it("is read only without leave management", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/leave/settings") return [200, { weeklyOffDays: [6, 7], crowdWarnPercent: 25, longLeaveDays: 30, version: '"1"' }];
      if (c.url === "/leave-types") return [200, { data: [] }];
      if (c.url === "/leave/requests") return [200, { data: [], page: { limit: 25, nextCursor: null } }];
      return [404];
    });
    render(<LeavePolicy api={api} canManage={false} />);
    const card = await screen.findByRole("region", { name: "Dashboard warnings" });
    expect(((await within(card).findByLabelText(/^Warn when/)) as HTMLInputElement).disabled).toBe(true);
    expect(within(card).queryByRole("button", { name: "Save warnings" })).toBeNull();
  });
});
