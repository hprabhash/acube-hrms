// UX-E-119 and UX-E-114 (MyAssets.dc.html admin kpis L2627 and "Resolution time" L1389; D-78 (9),
// D-80 (12)): IT's request queue counts the loaners out, with those overdue, in the design's
// "Loaners out" tile; its insight row gains the resolution time card, from the requests closed in
// the last 90 days against the company's SLAs; IT hands a loaner over from the request's sheet; and
// the SLAs are set with the accessory settings. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AccessorySettingsForm } from "./accessories";
import { AssetRequests } from "./asset-requests";

const asha = { id: "e2", employeeCode: "ATS-000002", displayName: "Asha A" };
const request = (over: Record<string, unknown> = {}) => ({
  id: "r1", employee: asha, kind: "repair", asset: { id: "a1", tag: "LAP-0101", name: "Lenovo ThinkPad T14", category: "laptop" },
  details: "The fan is loud", urgency: "normal", status: "approved", resolutionNote: null, createdAt: "2026-12-08T04:00:00Z",
  updatedAt: "2026-12-08T04:00:00Z", closedAt: null, dueOn: "2026-12-11", loanerWanted: true, loaner: null, ...over,
});
const weeks = ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"].map((from) => ({ from, count: 1 }));
const insights = (over: Record<string, unknown> = {}) => ({
  weeks, quarterFrom: "2026-10-01", quarterKinds: { new_item: 1, repair: 1, replacement: 0, return: 0 },
  loanersOut: 3, loanersOverdue: 1, resolution: { from: "2026-10-02", closed: 12, averageDays: 2.4, withinSlaPercent: 83 }, ...over,
});
const counts = { submitted: 1, approved: 1, rejected: 0, with_vendor: 0, ready: 2, closed: 0, cancelled: 0 };
const spare = { id: "a9", tag: "LAP-0150", category: "laptop", name: "Dell Latitude 5440", status: "in_stock", holder: null, branch: null };

function queue(ins: unknown, onLoaner: () => [number, unknown] = () => [200, request()]) {
  return routedApi((c) =>
    c.url === "/asset-requests" && c.method === "GET"
      ? [200, { data: [request()], page: { limit: 25, nextCursor: null }, statusCounts: counts, kindCounts: { new_item: 0, repair: 1, replacement: 0, return: 0 }, sla: { repairDays: 3, replacementDays: 5 }, ...(ins ? { insights: ins } : {}) }]
      : c.url === "/assets"
        ? [200, { data: [spare], page: { limit: 25, nextCursor: null } }]
        : c.url === "/asset-requests/r1/loaner"
          ? onLoaner()
          : [500],
  );
}

describe("IT's request queue (UX-E-119)", () => {
  it("counts the loaners out and draws the resolution time against the SLAs", async () => {
    const { api } = queue(insights());
    const { container } = render(<AssetRequests api={api} canManage myEmployeeId="e1" />);
    const kpis = await screen.findByRole("region", { name: "Requests at a glance" });
    await within(kpis).findByText("Loaners out");
    expect(kpis.textContent).toContain("1 overdue");
    expect(within(kpis).queryByText("Ready for pickup")).toBeNull();
    const card = screen.getByRole("region", { name: "Resolution time" });
    expect(within(card).getByText("83% within SLA")).toBeTruthy();
    expect(within(card).getByText("2.4 days on average")).toBeTruthy();
    expect(within(card).getByText("12 requests closed since 2 Oct 2026.")).toBeTruthy();
    expect(within(card).getByText("SLA: 3 working days for repairs, 5 for replacements and new items.")).toBeTruthy();
    expect(within(card).getByRole("progressbar", { name: "Closed within SLA" }).getAttribute("aria-valuenow")).toBe("83");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when nothing has closed in the last 90 days", async () => {
    const { api } = queue(insights({ loanersOverdue: 0, resolution: { from: "2026-10-02", closed: 0, averageDays: null, withinSlaPercent: null } }));
    render(<AssetRequests api={api} canManage myEmployeeId="e1" />);
    const card = await screen.findByRole("region", { name: "Resolution time" });
    expect(within(card).getByText("No requests closed since 2 Oct 2026.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Requests at a glance" }).textContent).toContain("None overdue");
  });

  it("keeps Ready for pickup when the API sends no figures", async () => {
    const { api } = queue(null);
    render(<AssetRequests api={api} canManage myEmployeeId="e1" />);
    const kpis = await screen.findByRole("region", { name: "Requests at a glance" });
    await within(kpis).findByText("Ready for pickup");
    expect(screen.queryByRole("region", { name: "Resolution time" })).toBeNull();
  });

  it("hands a loaner over from the request's sheet", async () => {
    const user = userEvent.setup();
    const { api, calls } = queue(insights(), () => [
      200,
      request({ loaner: { asset: { id: "a9", tag: "LAP-0150", name: "Dell Latitude 5440", category: "laptop" }, returnBy: "2026-12-31", returnedOn: null, overdue: false } }),
    ]);
    render(<AssetRequests api={api} canManage myEmployeeId="e1" />);
    await user.click((await screen.findAllByRole("button", { name: "Details of Asha A's repair request" }))[0]!);
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: "Hand over a loaner" }));
    const dialog = await screen.findByRole("dialog", { name: "Hand over a loaner to Asha A" });
    await user.selectOptions(await within(dialog).findByLabelText(/^Loaner/), "a9");
    await user.type(within(dialog).getByLabelText(/^Return by/), "2026-12-31");
    expect(await axeViolations(dialog)).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Hand over" }));
    expect((await screen.findByRole("status", { name: "Loaner handed over" })).textContent).toContain("Dell Latitude 5440 (LAP-0150) is with Asha A until 31 Dec 2026.");
    expect(calls.find((c) => c.url === "/asset-requests/r1/loaner")?.body).toEqual({ assetId: "a9", returnBy: "2026-12-31" });
    expect(new URLSearchParams(calls.find((c) => c.url === "/assets")?.search).get("status")).toBe("in_stock");
  });

  it("says when the device is no longer in stock", async () => {
    const user = userEvent.setup();
    const { api } = queue(insights(), () => [409, { type: "about:blank", title: "Conflict", status: 409, code: "not_in_stock" }]);
    render(<AssetRequests api={api} canManage myEmployeeId="e1" />);
    await user.click((await screen.findAllByRole("button", { name: "Details of Asha A's repair request" }))[0]!);
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Hand over a loaner" }));
    const dialog = await screen.findByRole("dialog", { name: "Hand over a loaner to Asha A" });
    await user.selectOptions(await within(dialog).findByLabelText(/^Loaner/), "a9");
    await user.type(within(dialog).getByLabelText(/^Return by/), "2026-12-31");
    await user.click(within(dialog).getByRole("button", { name: "Hand over" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("That device is no longer in stock. Choose another.");
  });
});

describe("the request SLAs in accessory settings (UX-E-114)", () => {
  it("edits the working days and sends them with the save", async () => {
    const settings = { lowStockLevel: 2, licenceWarningDays: 30, repairSlaDays: 3, replacementSlaDays: 5, categories: [], source: "Owner decision 2026-12-27 (D-78 (9))", version: '"1"' };
    const { api, calls } = routedApi((c) =>
      c.url === "/accessory-settings" && c.method === "PUT"
        ? [200, { ...settings, repairSlaDays: 2 }]
        : c.url === "/accessory-settings"
          ? [200, settings]
          : c.url === "/policy-settings"
            ? [200, { data: [{ area: "assets", label: "Accessories", lock: null }] }]
            : [500],
    );
    const user = userEvent.setup();
    render(<AccessorySettingsForm api={api} canManage />);
    const repair = await screen.findByLabelText(/^Close a repair within \(working days\)/);
    expect((repair as HTMLInputElement).value).toBe("3");
    expect((screen.getByLabelText(/^Close a replacement or new item within \(working days\)/) as HTMLInputElement).value).toBe("5");
    await user.clear(repair);
    await user.type(repair, "0");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Give 1 to 60 working days.")).toBeTruthy();
    await user.clear(repair);
    await user.type(repair, "2");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("status", { name: "Settings saved" });
    expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({ repairSlaDays: 2, replacementSlaDays: 5 });
  });
});
