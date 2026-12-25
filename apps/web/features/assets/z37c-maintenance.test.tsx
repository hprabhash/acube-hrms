// Z-37c (owner decision D-27 (7), (8); KL-95): a device's maintenance log, its refresh date and the
// warranty and refresh due report, against the fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AssetDueReport, dueReason } from "./due-report";
import { AssetInventory, AssetPage } from "./inventory";

const hq = { id: "b1", name: "Head office" };
const laptop = {
  id: "a1",
  tag: "LAP-0101",
  category: "laptop",
  name: "Lenovo ThinkPad T14",
  serialNumber: null,
  purchaseDate: "2024-01-10",
  purchaseValue: null,
  vendor: null,
  warrantyEnd: "2027-01-09",
  refreshOn: "2028-01-10",
  status: "in_stock",
  notes: null,
  holder: null,
  branch: hq,
  updatedAt: "2026-12-01T08:00:00Z",
};
const repair = {
  id: "m1",
  performedOn: "2026-11-02",
  kind: "repair",
  description: "Keyboard replaced",
  vendor: "Lenovo service centre",
  cost: "2450.00",
};
const branches = { data: [{ ...hq, code: "HQ" }] };
const page = (data: unknown[]) => ({ data, page: { limit: 25, nextCursor: null } });

describe("dueReason", () => {
  it("names what is due first, and whether it is past", () => {
    expect(dueReason({ warrantyEnd: "2027-01-09", refreshOn: "2028-01-10" }, "2026-12-12")).toEqual({ what: "Warranty ends", on: "2027-01-09", past: false });
    expect(dueReason({ warrantyEnd: null, refreshOn: "2026-12-01" }, "2026-12-12")).toEqual({ what: "Refresh due", on: "2026-12-01", past: true });
    expect(dueReason({ warrantyEnd: "2026-12-12", refreshOn: "2026-12-12" }, "2026-12-12")).toEqual({ what: "Warranty ends", on: "2026-12-12", past: false });
    expect(dueReason({ warrantyEnd: null, refreshOn: null }, "2026-12-12")).toBeNull();
  });
});

describe("The maintenance log (D-27 (7))", () => {
  it("shows the log and the refresh date, and logs maintenance", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/assets/a1" && c.method === "GET") return [200, { ...laptop, custody: [], maintenance: [repair] }];
      if (c.url === "/branches") return [200, branches];
      if (c.url === "/assets/a1/maintenance")
        return [200, { ...laptop, custody: [], maintenance: [{ ...repair, id: "m2", performedOn: "2026-12-12", kind: "service", description: "Fan cleaned", vendor: null, cost: null }, repair] }];
      return [500];
    });
    const { container } = render(<AssetPage api={api} assetId="a1" canManage today="2026-12-12" />);
    const log = await screen.findByRole("table", { name: "Maintenance log" });
    expect(log.textContent).toContain("Keyboard replaced");
    expect(log.textContent).toContain("Repair");
    expect(log.textContent).toContain("₹2,450");
    expect(screen.getByText("10 Jan 2028")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Log maintenance" }));
    const dialog = await screen.findByRole("dialog", { name: "Log maintenance on LAP-0101" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Log it" }));
    expect(within(dialog).getByText("Say what was done.")).toBeTruthy();
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Kind/), "service");
    await userEvent.type(within(dialog).getByLabelText(/^What was done/), "Fan cleaned");
    await userEvent.type(within(dialog).getByLabelText(/^Cost/), "12.345");
    await userEvent.click(within(dialog).getByRole("button", { name: "Log it" }));
    expect(within(dialog).getByText("Rupees, like 2450 or 2450.50.")).toBeTruthy();
    await userEvent.clear(within(dialog).getByLabelText(/^Cost/));
    await userEvent.click(within(dialog).getByRole("button", { name: "Log it" }));
    expect((await screen.findByRole("status", { name: "Maintenance logged" })).textContent).toContain("Logged the service on LAP-0101.");
    expect(calls.find((c) => c.url === "/assets/a1/maintenance")?.body).toEqual({
      performedOn: "2026-12-12",
      kind: "service",
      description: "Fan cleaned",
      vendor: null,
      cost: null,
    });
  }, 15_000); // many steps; under a full run it outlasts the 5-second default

  it("offers no logging without assets.manage, and says when the log is empty", async () => {
    const { api } = routedApi((c) =>
      c.url === "/assets/a1" ? [200, { ...laptop, custody: [], maintenance: [] }] : c.url === "/branches" ? [200, branches] : [500],
    );
    render(<AssetPage api={api} assetId="a1" canManage={false} today="2026-12-12" />);
    expect(await screen.findByText("No maintenance logged")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Log maintenance" })).toBeNull();
  });

  it("sets a refresh date when adding a device, never before the purchase", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/assets" && c.method === "GET") return [200, page([])];
      if (c.url === "/branches") return [200, branches];
      if (c.url === "/assets" && c.method === "POST") return [201, { ...laptop, custody: [], maintenance: [] }];
      return [500];
    });
    render(<AssetInventory api={api} canManage today="2026-12-12" />);
    await userEvent.click(await screen.findByRole("button", { name: "Add device" }));
    const dialog = await screen.findByRole("dialog", { name: "Add device" });
    await userEvent.type(within(dialog).getByLabelText(/^Tag/), "LAP-0101");
    await userEvent.type(within(dialog).getByLabelText(/^Name/), "Lenovo ThinkPad T14");
    await userEvent.type(within(dialog).getByLabelText(/^Purchase date/), "2024-01-10");
    await userEvent.type(within(dialog).getByLabelText(/^Refresh due/), "2023-01-10");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add device" }));
    expect(within(dialog).getByText("The refresh date is on or after the purchase date.")).toBeTruthy();
    await userEvent.clear(within(dialog).getByLabelText(/^Refresh due/));
    await userEvent.type(within(dialog).getByLabelText(/^Refresh due/), "2028-01-10");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add device" }));
    await screen.findByRole("table", { name: "Devices" }).catch(() => undefined);
    expect(calls.find((c) => c.url === "/assets" && c.method === "POST")?.body).toMatchObject({ refreshOn: "2028-01-10" });
  });
});

describe("The due report (D-27 (8))", () => {
  it("lists devices due, overdue first, and asks again for another window", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/asset-due-dates"
        ? [200, { data: [{ ...laptop, id: "a2", tag: "LAP-0102", warrantyEnd: "2026-12-01", refreshOn: null, holder: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" } }, laptop], withinDays: c.search.includes("withinDays=365") ? 365 : 90 }]
        : c.url === "/branches"
          ? [200, branches]
          : [500],
    );
    const { container } = render(<AssetDueReport api={api} today="2026-12-12" />);
    const table = await screen.findByRole("table", { name: "Devices due" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]?.textContent).toContain("LAP-0102");
    expect(rows[1]?.textContent).toContain("Warranty ended");
    expect(rows[1]?.textContent).toContain("Asha A");
    expect(rows[2]?.textContent).toContain("Warranty ends");
    expect(rows[2]?.textContent).toContain("9 Jan 2027");
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.selectOptions(screen.getByLabelText(/^Due within/), "365");
    await screen.findByRole("table", { name: "Devices due" });
    expect(calls.some((c) => c.url === "/asset-due-dates" && c.search.includes("withinDays=365"))).toBe(true);
  });

  it("says when nothing is due", async () => {
    const { api } = routedApi((c) =>
      c.url === "/asset-due-dates" ? [200, { data: [], withinDays: 90 }] : c.url === "/branches" ? [200, branches] : [500],
    );
    render(<AssetDueReport api={api} today="2026-12-12" />);
    expect(await screen.findByText("Nothing due in the next 90 days")).toBeTruthy();
  });
});
