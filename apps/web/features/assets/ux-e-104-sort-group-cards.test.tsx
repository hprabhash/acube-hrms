// UX-E-104 and UX-E-109 (owner decision D-79): the inventory's Sort (the API's order, every page in
// it), Group (the rows on screen, in the field's order) and Table / Card view kept in the browser;
// the device page's "IT assets" figures and the directory's category chips counted. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AssetInventory, AssetPage } from "./inventory";

const asha = { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" };
const asset = (id: string, tag: string, category: string, status: string, over: Record<string, unknown> = {}) => ({
  id, tag, category, name: `Device ${tag}`, serialNumber: null, purchaseDate: "2025-06-10", purchaseValue: null, vendor: null, warrantyEnd: "2028-06-09",
  refreshOn: null, status, notes: null, branch: null, holder: status === "assigned" ? asha : null, updatedAt: "2026-12-01T08:00:00Z", ...over,
});
const ROWS = [asset("a1", "LAP-1", "laptop", "assigned"), asset("a2", "MON-1", "monitor", "in_stock"), asset("a3", "LAP-2", "laptop", "in_stock")];
const cats = (laptop: number, monitor: number) => ({ laptop, desktop: 0, monitor, phone: 0, tablet: 0, accessory: 0, other: 0 });
const SUMMARY = { total: 50, byStatus: { in_stock: 12, assigned: 30, in_repair: 3, retired: 5 }, withinDays: 90, warrantyEndingSoon: 0, warrantyEnded: 0, licences: 0,
  byCategory: cats(35, 15), inStockByCategory: cats(8, 4) };

afterEach(() => window.localStorage.clear());

function inventory() {
  const fake = routedApi((c) => {
    if (c.url === "/assets") return [200, { data: ROWS, page: { limit: 25, nextCursor: null } }];
    if (c.url === "/asset-summary") return [200, SUMMARY];
    if (c.url === "/branches") return [200, { data: [] }];
    return [500];
  });
  return { ...fake, ...render(<AssetInventory api={fake.api} canManage={false} today="2026-12-27" />) };
}

describe("AssetInventory sort, group and cards (UX-E-104)", () => {
  it("asks the API for the order chosen", async () => {
    const { calls } = inventory();
    const user = userEvent.setup();
    await screen.findByRole("table", { name: "Devices" });
    await user.click(screen.getByRole("button", { name: "Sort: Tag, ascending" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Purchase date" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/assets" && c.search.includes("sort=purchaseDate"))).toBe(true));
    await user.click(screen.getByRole("button", { name: "Sort: Purchase date, ascending" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Descending" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/assets" && c.search.includes("sort=purchaseDate") && c.search.includes("dir=desc"))).toBe(true));
  });

  it("groups the rows on screen by type, each group headed with its count", async () => {
    const user = userEvent.setup();
    const { container } = inventory();
    const table = await screen.findByRole("table", { name: "Devices" });
    await user.selectOptions(screen.getByLabelText("Group"), "category");
    const heads = within(table).getAllByRole("rowheader").map((h) => h.textContent);
    expect(heads).toEqual(["Laptop · 2", "Monitor · 1"]);
    const rows = within(table).getAllByRole("row").map((r) => r.textContent ?? "");
    expect(rows.findIndex((r) => r.includes("LAP-2"))).toBeLessThan(rows.findIndex((r) => r.includes("Monitor · 1")));
    expect(await axeViolations(container)).toEqual([]);
  });

  it("draws the same devices as cards, and keeps the choice", async () => {
    const user = userEvent.setup();
    const { container, unmount } = inventory();
    await screen.findByRole("table", { name: "Devices" });
    await user.click(screen.getByRole("button", { name: "Card view" }));
    const cards = within(screen.getByRole("list", { name: "Devices" })).getAllByRole("listitem");
    expect(cards.map((c) => c.querySelector("a")?.textContent)).toEqual(["Device LAP-1", "Device MON-1", "Device LAP-2"]);
    expect(cards[0]!.textContent).toContain("Asha A");
    expect(screen.getByRole("button", { name: "Card view" }).getAttribute("aria-pressed")).toBe("true");
    expect(await axeViolations(container)).toEqual([]);
    unmount();
    inventory();
    expect(await screen.findByRole("list", { name: "Devices" })).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Devices" })).toBeNull();
  });
});

describe("AssetPage IT assets figures (UX-E-109)", () => {
  it("draws the fleet's figures and counts the directory's chips", async () => {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
    const fake = routedApi((c) => {
      if (c.url === "/asset-summary") return [200, SUMMARY];
      if (c.url === "/assets") return [200, { data: ROWS, page: { limit: 25, nextCursor: null } }];
      if (c.url === "/assets/a1") return [200, { ...ROWS[0], custody: [], maintenance: [], holderExit: null }];
      return [500];
    });
    render(<AssetPage api={fake.api} assetId="a1" canManage={false} today="2026-12-27" />);
    const kpis = await screen.findByRole("region", { name: "The fleet at a glance" });
    await waitFor(() =>
      expect(Array.from(kpis.children).map((t) => t.textContent)).toEqual([
        "Tagged assets505 retired",
        "Assigned3067% of the fleet in use",
        "In stock128 laptops ready",
        "Under repair3Not available to hand over",
      ]),
    );
    const chips = screen.getByRole("group", { name: "Category" });
    await waitFor(() => expect(within(chips).getByRole("button", { name: "Laptop 35" })).toBeTruthy());
    expect(within(chips).getByRole("button", { name: "All 50" })).toBeTruthy();
  });
});
