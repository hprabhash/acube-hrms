// UX audit 05, rows UX-E-100, 101, 105 and 107 (AssetInventory.dc.html .hk-stats L1037, .ac-tabs
// L1038, .tseg L1059, .tfoot L1333): the inventory's KPI strip, the tab count pills, the counts on
// the status segment and "Showing n of M", all from GET /asset-summary. The summary is its own
// read: the list never waits for it, and no figure is shown that it did not send or that does not
// match the filters on screen. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AssetInventory, AssetTabs, CountedAssetTabs } from "./inventory";

const asha = { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" };
const laptop = {
  id: "a1",
  tag: "LAP-0101",
  category: "laptop",
  name: "Lenovo ThinkPad T14",
  serialNumber: "PF4A1B2C",
  purchaseDate: "2025-06-10",
  purchaseValue: "98500.00",
  vendor: "Redington",
  warrantyEnd: "2028-06-09",
  refreshOn: "2029-06-01",
  status: "assigned",
  notes: null,
  branch: null,
  holder: asha,
  updatedAt: "2026-12-01T08:00:00Z",
};
const phone = { ...laptop, id: "a2", tag: "PHN-0301", category: "phone", name: "Samsung Galaxy A54", status: "in_stock", holder: null, refreshOn: null };
const page = (data: unknown[], nextCursor: string | null = null) => ({ data, page: { limit: 25, nextCursor } });
// UX-E-109 (D-79): the counts by category, and in stock by category.
const cats = (laptop: number, monitor: number, other: number) => ({ laptop, desktop: 0, monitor, phone: 0, tablet: 0, accessory: 0, other });
const SUMMARY = { total: 412, byStatus: { in_stock: 23, assigned: 377, in_repair: 6, retired: 6 }, withinDays: 90, warrantyEndingSoon: 14, warrantyEnded: 2, licences: 9,
  byCategory: cats(300, 100, 12), inStockByCategory: cats(10, 13, 0) };
const CBE = { total: 40, byStatus: { in_stock: 5, assigned: 33, in_repair: 1, retired: 1 }, withinDays: 90, warrantyEndingSoon: 3, warrantyEnded: 0, licences: 2,
  byCategory: cats(30, 10, 0), inStockByCategory: cats(1, 4, 0) };
const BRANCHES = { data: [{ id: "b1", code: "CBE", name: "Coimbatore" }] };

/** The inventory over a fake API: the list answers by its filters, the summary as `summary` says. */
function inventory(summary: (c: Call) => Reply | Promise<Reply>, list: (c: Call) => Reply = (c) => [200, c.search.includes("status=in_stock") ? page([phone], "n2") : page([laptop, phone], "n1")]) {
  const fake = routedApi((c) => (c.url === "/assets" ? list(c) : c.url === "/asset-summary" ? summary(c) : c.url === "/branches" ? [200, BRANCHES] : [500]));
  return { ...fake, ...render(<AssetInventory api={fake.api} canManage today="2026-12-12" />) };
}
const statusNames = () => within(screen.getByRole("group", { name: "Status" })).getAllByRole("button").map((b) => b.textContent);
const kpis = () => screen.getByRole("region", { name: "Inventory at a glance" });
const tiles = () => Array.from(kpis().children).map((tile) => tile.textContent);

describe("AssetInventory figures from the asset summary (UX-E-100, 101, 105, 107)", () => {
  it("draws the KPI strip, the tab pills, the status counts and Showing n of M", async () => {
    const { calls, container } = inventory(() => [200, SUMMARY]);
    await screen.findByRole("table", { name: "Devices" });
    await waitFor(() => expect(kpis().textContent).toContain("412"));
    expect(calls.find((c) => c.url === "/asset-summary")?.search).toBe("?withinDays=90");
    expect(tiles()).toEqual(["Devices412377 assigned to people", "In stock2310 laptops ready", "In repair6Not available to hand over", "Warranty ending · 90 days142 already ended"]);
    const tabs = screen.getByRole("navigation", { name: "Asset sections" });
    expect(within(tabs).getByRole("link", { name: "Devices 412" }).getAttribute("aria-current")).toBe("page");
    expect(within(tabs).getByRole("link", { name: "Software licences 9" }).getAttribute("href")).toBe("/assets/licences");
    expect(statusNames()).toEqual(["All 412", "Assigned 377", "In stock 23", "In repair 6", "Retired 6"]);
    expect(screen.getByRole("button", { name: "In repair 6" })).toBeTruthy();
    expect(screen.getByText("Showing 2 of 412")).toBeTruthy();
    // The list pages by cursor: Show more stays, and there are no page buttons.
    expect(screen.getByRole("button", { name: "Show more" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /page/i })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the list first: the tiles and pills hold their shape until the summary answers", async () => {
    let answer: (r: Reply) => void = () => {};
    const waiting = new Promise<Reply>((resolve) => (answer = resolve));
    inventory(() => waiting);
    await screen.findByRole("table", { name: "Devices" });
    // The four tiles are there with their labels, and no figure yet.
    expect(tiles()).toHaveLength(4);
    expect(kpis().textContent).toContain("Warranty ending · 90 days");
    expect(kpis().textContent).not.toMatch(/\d{3}/);
    expect(kpis().querySelectorAll("[data-pending]")).toHaveLength(4);
    const tabs = screen.getByRole("navigation", { name: "Asset sections" });
    expect(within(tabs).getByRole("link", { name: "Devices" })).toBeTruthy();
    expect(tabs.querySelectorAll("[data-pending]")).toHaveLength(2);
    expect(statusNames()).toEqual(["All", "Assigned", "In stock", "In repair", "Retired"]);
    expect(screen.getByText("Showing 2")).toBeTruthy();
    answer([200, SUMMARY]);
    expect(await screen.findByText("Showing 2 of 412")).toBeTruthy();
    expect(document.querySelectorAll("[data-pending]")).toHaveLength(0);
  });

  it("stays usable when the summary fails, and shows no figure", async () => {
    inventory(() => [500]);
    const table = await screen.findByRole("table", { name: "Devices" });
    await waitFor(() => expect(kpis().textContent).toContain("Not available"));
    expect(tiles()).toEqual(["Devices—Not available", "In stock—Not available", "In repair—Not available", "Warranty ending · 90 days—Not available"]);
    const tabs = screen.getByRole("navigation", { name: "Asset sections" });
    expect(within(tabs).getByRole("link", { name: "Devices" })).toBeTruthy();
    expect(within(tabs).getByRole("link", { name: "Software licences" })).toBeTruthy();
    expect(statusNames()).toEqual(["All", "Assigned", "In stock", "In repair", "Retired"]);
    expect(screen.getByText("Showing 2")).toBeTruthy();
    expect(within(table).getByRole("link", { name: "Lenovo ThinkPad T14" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "In stock" }));
    await waitFor(() => expect(screen.getByText("Showing 1")).toBeTruthy());
  });

  it("gives the status's own count as M, and no M once a search or type the summary cannot answer is on", async () => {
    const user = userEvent.setup();
    const { calls } = inventory(() => [200, SUMMARY]);
    await screen.findByText("Showing 2 of 412");
    await user.click(screen.getByRole("button", { name: "In stock 23" }));
    expect(await screen.findByText("Showing 1 of 23")).toBeTruthy();
    expect(calls.some((c) => c.url === "/assets" && c.search.includes("status=in_stock"))).toBe(true);
    // A type filter: the summary has no count by type, so no M and no counts on the segment.
    await user.selectOptions(screen.getByRole("combobox", { name: "Type" }), "phone");
    await waitFor(() => expect(calls.some((c) => c.url === "/assets" && c.search.includes("category=phone"))).toBe(true));
    await waitFor(() => expect(screen.getByText("Showing 1")).toBeTruthy());
    expect(screen.queryByText(/^Showing \d+ of/)).toBeNull();
    expect(statusNames()).toEqual(["All", "Assigned", "In stock", "In repair", "Retired"]);
    // The header's figures are the whole inventory's and stay.
    expect(kpis().textContent).toContain("412");
    await user.selectOptions(screen.getByRole("combobox", { name: "Type" }), "");
    expect(await screen.findByText("Showing 1 of 23")).toBeTruthy();
    // A search does the same.
    await user.type(screen.getByRole("searchbox", { name: "Search devices" }), "PHN");
    await waitFor(() => expect(calls.some((c) => c.url === "/assets" && c.search.includes("q=PHN"))).toBe(true));
    await waitFor(() => expect(screen.queryByText(/^Showing \d+ of/)).toBeNull());
    expect(statusNames()).toEqual(["All", "Assigned", "In stock", "In repair", "Retired"]);
    // Only one summary was read: no filter here changes what it answers.
    expect(calls.filter((c) => c.url === "/asset-summary")).toHaveLength(1);
  });

  it("asks the summary for the branch on screen, and shows no M until that answer is in", async () => {
    const user = userEvent.setup();
    let answer: (r: Reply) => void = () => {};
    const waiting = new Promise<Reply>((resolve) => (answer = resolve));
    const { calls } = inventory((c) => (c.search.includes("branchId=b1") ? waiting : [200, SUMMARY]));
    await screen.findByText("Showing 2 of 412");
    await user.selectOptions(await screen.findByRole("combobox", { name: "Branch" }), "b1");
    await waitFor(() => expect(calls.some((c) => c.url === "/assets" && c.search.includes("branchId=b1"))).toBe(true));
    await waitFor(() => expect(calls.some((c) => c.url === "/asset-summary" && c.search.includes("branchId=b1") && c.search.includes("withinDays=90"))).toBe(true));
    // The whole inventory's 412 is not this branch's total.
    await waitFor(() => expect(screen.getByText("Showing 2")).toBeTruthy());
    expect(statusNames()).toEqual(["All", "Assigned", "In stock", "In repair", "Retired"]);
    answer([200, CBE]);
    expect(await screen.findByText("Showing 2 of 40")).toBeTruthy();
    expect(statusNames()).toEqual(["All 40", "Assigned 33", "In stock 5", "In repair 1", "Retired 1"]);
    // The header and the tabs keep the whole inventory's figures.
    expect(kpis().textContent).toContain("412");
    expect(within(screen.getByRole("navigation", { name: "Asset sections" })).getByRole("link", { name: "Software licences 9" })).toBeTruthy();
    // Back to all branches: the whole inventory's count again, not the branch's.
    await user.selectOptions(screen.getByRole("combobox", { name: "Branch" }), "");
    expect(await screen.findByText("Showing 2 of 412")).toBeTruthy();
  });

  it("takes an answer that is not a summary as no figures, and keeps the list", async () => {
    inventory(() => [200, { data: [], page: { limit: 25, nextCursor: null } }]);
    await screen.findByRole("table", { name: "Devices" });
    await waitFor(() => expect(tiles()[0]).toBe("Devices—Not available"));
    expect(statusNames()).toEqual(["All", "Assigned", "In stock", "In repair", "Retired"]);
    expect(screen.getByText("Showing 2")).toBeTruthy();
  });

  it("drops M when it disagrees with the rows on screen", async () => {
    // Every device is loaded (no next page) and there are two, but the summary says one.
    inventory(() => [200, { ...SUMMARY, total: 1 }], () => [200, page([laptop, phone])]);
    await screen.findByRole("table", { name: "Devices" });
    await waitFor(() => expect(kpis().textContent).toContain("377"));
    expect(screen.getByText("Showing 2")).toBeTruthy();
    expect(screen.queryByText(/^Showing \d+ of/)).toBeNull();
  });
});

describe("AssetTabs (UX-E-101)", () => {
  it("draws no pill without counts, as before", () => {
    render(<AssetTabs current="licences" />);
    const tabs = screen.getByRole("navigation", { name: "Asset sections" });
    expect(within(tabs).getByRole("link", { name: "Devices" }).getAttribute("href")).toBe("/assets");
    expect(within(tabs).getByRole("link", { name: "Software licences" }).getAttribute("aria-current")).toBe("page");
    expect(tabs.querySelectorAll("[data-pending]")).toHaveLength(0);
  });

  it("reads the counts for a page that has only the tabs (Software licences)", async () => {
    const { api, calls } = routedApi((c) => (c.url === "/asset-summary" ? [200, SUMMARY] : [500]));
    render(<CountedAssetTabs api={api} current="licences" />);
    const tabs = screen.getByRole("navigation", { name: "Asset sections" });
    expect(await within(tabs).findByRole("link", { name: "Software licences 9" })).toBeTruthy();
    expect(within(tabs).getByRole("link", { name: "Devices 412" }).getAttribute("href")).toBe("/assets");
    expect(calls).toHaveLength(1);
  });
});
