// UX audit 05, rows UX-E-100 to UX-E-122 (Assets.dc.html, MyAssets.dc.html): the inventory's header
// card with its tabs and actions and one toolbar row, a device's icon actions, "Send for repair",
// the custody card and history list, and My assets' header KPIs, quick tiles, icon row actions,
// counted segment, search and the segmented stage bar; the request queue's type tile and icons.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AssetRequests } from "./asset-requests";
import { AssetInventory, AssetPage } from "./inventory";
import { MyAssets } from "./my-assets";
import { KIND_WORDS } from "./assets-client";

const asha = { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" };
const arjun = { id: "e2", employeeCode: "ATS-000003", displayName: "Arjun S" };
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
const request = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  employee: asha,
  kind: "repair",
  asset: { id: "a1", tag: "LAP-0101", name: "Lenovo ThinkPad T14" },
  details: "The battery drains in two hours",
  urgency: "high",
  status: "approved",
  resolutionNote: null,
  createdAt: "2026-12-10T09:00:00Z",
  updatedAt: "2026-12-10T09:00:00Z",
  ...over,
});

describe("AssetInventory header and toolbar (UX-E-100, 101, 103, 104, 105, 107)", () => {
  it("draws the header card with the Devices and Software licences tabs, the design's actions and one toolbar row", async () => {
    const { api } = routedApi((c) => (c.url === "/assets" ? [200, page([laptop, phone], "n1")] : [500]));
    const { container } = render(<AssetInventory api={api} canManage today="2026-12-12" />);
    expect(screen.getByRole("heading", { level: 1, name: "Asset inventory" })).toBeTruthy();
    const tabs = screen.getByRole("navigation", { name: "Asset sections" });
    expect(within(tabs).getByRole("link", { name: "Devices" }).getAttribute("aria-current")).toBe("page");
    expect(within(tabs).getByRole("link", { name: "Software licences" }).getAttribute("href")).toBe("/assets/licences");
    expect(screen.getByRole("link", { name: "Import CSV" }).getAttribute("href")).toBe("/assets/import");
    expect(screen.getByRole("button", { name: "Add asset" })).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "Search devices" })).toBeTruthy();
    await screen.findByRole("table", { name: "Devices" });
    expect(screen.getByText("Showing 2")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show more" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("opens Add asset as the export's right drawer, Type as chips, required fields marked (UX-E-108)", async () => {
    const user = userEvent.setup();
    const { api, calls } = routedApi((c) => (c.url === "/assets" && c.method === "GET" ? [200, page([laptop])] : c.method === "POST" ? [201, { ...phone, custody: [], maintenance: [] }] : [500]));
    render(<AssetInventory api={api} canManage today="2026-12-12" />);
    await screen.findByRole("table", { name: "Devices" });
    await user.click(screen.getByRole("button", { name: "Add asset" }));
    const drawer = await screen.findByRole("dialog", { name: "Add asset" });
    expect(drawer.getAttribute("data-slot")).toBe("sheet-content");
    const type = within(drawer).getByRole("radiogroup", { name: "Type" });
    expect(within(type).getByRole("radio", { name: "Laptop" })).toHaveProperty("checked", true);
    await user.click(within(type).getByRole("radio", { name: "Phone" }));
    expect(within(drawer).getByLabelText(/^Tag/).hasAttribute("required")).toBe(true);
    expect(within(drawer).getByLabelText("Serial number").hasAttribute("required")).toBe(false);
    await user.type(within(drawer).getByLabelText(/^Tag/), "PHN-0302");
    await user.type(within(drawer).getByLabelText(/^Name/), "Pixel 8");
    await user.click(within(drawer).getByRole("button", { name: "Add asset" }));
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({ tag: "PHN-0302", category: "phone" });
  });

  it("offers no Import CSV or Add asset to a viewer", async () => {
    const { api } = routedApi((c) => (c.url === "/assets" ? [200, page([laptop])] : [500]));
    render(<AssetInventory api={api} canManage={false} today="2026-12-12" />);
    await screen.findByRole("table", { name: "Devices" });
    expect(screen.queryByRole("link", { name: "Import CSV" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add asset" })).toBeNull();
  });
});

describe("AssetPage actions and custody (UX-E-110, 111, 112)", () => {
  const custody = [
    { id: "c2", employee: asha, assignedOn: "2026-01-05", conditionOut: "new", acknowledgedAt: null, returnedOn: null, conditionIn: null, returnNote: null, dueOn: null },
    { id: "c1", employee: arjun, assignedOn: "2025-07-01", conditionOut: "good", acknowledgedAt: "2025-07-01T05:00:00Z", returnedOn: "2025-12-20", conditionIn: "fair", returnNote: "Scratched lid", dueOn: null },
  ];

  it("shows the current custody card and the history as a list", async () => {
    const { api } = routedApi((c) => (c.url === "/assets/a1" ? [200, { ...laptop, custody, maintenance: [] }] : [500]));
    render(<AssetPage api={api} assetId="a1" canManage today="2026-12-12" />);
    const current = await screen.findByRole("region", { name: "Current custody" });
    expect(current.textContent).toContain("Asha A");
    expect(current.textContent).toContain("Since 5 Jan 2026");
    const history = screen.getByRole("list", { name: "Handovers" });
    expect(within(history).getAllByRole("listitem")).toHaveLength(2);
    expect(history.textContent).toContain("Scratched lid");
    expect(history.textContent).toContain("Still held");
  });

  it("sends an in-stock device for repair, keeping its other fields", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/assets/a2" && c.method === "GET"
        ? [200, { ...phone, custody: [], maintenance: [] }]
        : c.url === "/assets/a2" && c.method === "PUT"
          ? [200, { ...phone, status: "in_repair", custody: [], maintenance: [] }]
          : [500],
    );
    render(<AssetPage api={api} assetId="a2" canManage today="2026-12-12" />);
    await userEvent.click(await screen.findByRole("button", { name: "Send for repair" }));
    expect((await screen.findByRole("status", { name: "Sent for repair" })).textContent).toContain("PHN-0301 is now in repair.");
    expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({ tag: "PHN-0301", name: "Samsung Galaxy A54", category: "phone", status: "in_repair", purchaseValue: "98500.00" });
  });

  it("offers Send for repair only for an in-stock device", async () => {
    const { api } = routedApi((c) => (c.url === "/assets/a1" ? [200, { ...laptop, custody, maintenance: [] }] : [500]));
    render(<AssetPage api={api} assetId="a1" canManage today="2026-12-12" />);
    await screen.findByRole("list", { name: "Handovers" });
    expect(screen.queryByRole("button", { name: "Send for repair" })).toBeNull();
  });

  // UX-E-110 (D-78 (5)): Initiate recovery opens the holder's open exit, where HR enters the value
  // and a note; the API names the exit only to those who manage it, so it shows even without
  // assets.manage, and says "Recovery requested" once one is in force.
  it("links to the holder's exit to initiate recovery, only when the API names the exit", async () => {
    const page = (holderExit: unknown) => {
      const { api } = routedApi((c) => (c.url === "/assets/a1" ? [200, { ...laptop, custody, maintenance: [], holderExit }] : [500]));
      return render(<AssetPage api={api} assetId="a1" canManage={false} today="2026-12-12" />);
    };
    const one = page({ id: "x1", recovery: false });
    const link = await screen.findByRole("link", { name: "Initiate recovery" });
    expect(link.getAttribute("href")).toBe("/hr/exits?exit=x1");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    one.unmount();
    const two = page({ id: "x1", recovery: true });
    expect(await screen.findByRole("link", { name: "Recovery requested" })).toBeTruthy();
    two.unmount();
    page(null);
    await screen.findByRole("list", { name: "Handovers" });
    expect(screen.queryByRole("link", { name: /recovery/i })).toBeNull();
  });
});

describe("MyAssets header, tiles and requests (UX-E-113 to 117)", () => {
  function api(requests = [request(), request({ id: "r9", kind: "new_item", asset: null, status: "closed", details: "A USB-C hub" })]) {
    return routedApi((c) =>
      c.url === "/me/assets"
        ? [200, { data: [{ custodyId: "c1", asset: laptop, assignedOn: "2026-01-05", conditionOut: "new", acknowledgedAt: null, dueOn: null }] }]
        : c.url === "/me/asset-requests"
          ? [200, page(requests)]
          : [500],
    );
  }

  it("draws the header card with four KPIs and the two actions, and the quick tiles", async () => {
    const { api: a } = api();
    const { container } = render(<MyAssets api={a} today="2026-12-12" />);
    expect(screen.getByRole("heading", { level: 1, name: "My assets" })).toBeTruthy();
    const kpis = await screen.findByRole("region", { name: "Your assets at a glance" });
    await within(kpis).findByText("Assigned to you");
    expect(kpis.textContent).toContain("Open requests");
    expect(kpis.textContent).toContain("Next warranty end");
    expect(kpis.textContent).toContain("9 Jun 2028");
    expect(kpis.textContent).toContain("Laptop refresh");
    expect(kpis.textContent).toContain("1 Jun 2029");
    const tiles = screen.getByRole("region", { name: "Need something?" });
    expect(within(tiles).getAllByRole("button")).toHaveLength(4);
    await screen.findByRole("table", { name: "My requests" });
    expect(await axeViolations(container)).toEqual([]);
  });

  it("opens Ask IT from the header and the tiles with the kind chosen", async () => {
    const { api: a } = api();
    render(<MyAssets api={a} today="2026-12-12" />);
    await screen.findByRole("list", { name: "Your devices" });
    await userEvent.click(screen.getByRole("button", { name: "Report an issue" }));
    let dialog = await screen.findByRole("dialog", { name: "Ask IT" });
    // UX-E-118: the export's right drawer "Report an issue", with the kind and urgency as chips.
    expect(dialog.getAttribute("data-slot")).toBe("sheet-content");
    expect(within(dialog).getByRole("radiogroup", { name: "Urgency" })).toBeTruthy();
    expect(within(within(dialog).getByRole("radiogroup", { name: "What do you need?" })).getByRole("radio", { name: KIND_WORDS.repair })).toHaveProperty("checked", true);
    expect(within(dialog).getByLabelText(/Details/).tagName).toBe("TEXTAREA");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "Request accessory" }));
    dialog = await screen.findByRole("dialog", { name: "Ask IT" });
    expect(within(within(dialog).getByRole("radiogroup", { name: "What do you need?" })).getByRole("radio", { name: KIND_WORDS.new_item })).toHaveProperty("checked", true);
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await userEvent.click(within(screen.getByRole("region", { name: "Need something?" })).getByRole("button", { name: /Return a device/ }));
    dialog = await screen.findByRole("dialog", { name: "Ask IT" });
    expect(within(within(dialog).getByRole("radiogroup", { name: "What do you need?" })).getByRole("radio", { name: KIND_WORDS.return })).toHaveProperty("checked", true);
  });

  it("puts Repair and Replace icon buttons on each device row", async () => {
    const { api: a } = api();
    render(<MyAssets api={a} today="2026-12-12" />);
    const devices = await screen.findByRole("list", { name: "Your devices" });
    expect(within(devices).getByRole("button", { name: "Report a problem with LAP-0101" })).toBeTruthy();
    await userEvent.click(within(devices).getByRole("button", { name: "Ask for a replacement of LAP-0101" }));
    const dialog = await screen.findByRole("dialog", { name: "Ask IT" });
    expect(within(within(dialog).getByRole("radiogroup", { name: "What do you need?" })).getByRole("radio", { name: KIND_WORDS.replacement })).toHaveProperty("checked", true);
  });

  it("counts the segments, searches the requests and shows when each was raised", async () => {
    const { api: a } = api();
    render(<MyAssets api={a} today="2026-12-12" />);
    const table = await screen.findByRole("table", { name: "My requests" });
    expect(screen.getByRole("button", { name: "Open 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Closed 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "All 2" })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: "Raised" })).toBeTruthy();
    expect(table.textContent).toContain("10 Dec 2026");
    await userEvent.click(screen.getByRole("button", { name: "All 2" }));
    await userEvent.type(screen.getByRole("searchbox", { name: "Search requests" }), "hub");
    const rows = within(screen.getByRole("table", { name: "My requests" })).getAllByRole("row");
    expect(rows).toHaveLength(2);
    expect(rows[1]?.textContent).toContain("A USB-C hub");
  });

  it("draws the stage as a five-segment bar with its label and the next step", async () => {
    const { api: a } = api();
    render(<MyAssets api={a} today="2026-12-12" />);
    const table = await screen.findByRole("table", { name: "My requests" });
    const stages = within(table).getByRole("list", { name: "Stages" });
    expect(within(stages).getAllByRole("listitem")).toHaveLength(5);
    expect(stages.textContent).toContain("Approved (reached)");
    expect(table.textContent).toContain("Next: With vendor");
  });
});

describe("AssetRequests rows (UX-E-119, 120)", () => {
  it("draws the header card and a type tile and icons on the stage buttons", async () => {
    const { api } = routedApi((c) => (c.url === "/asset-requests" ? [200, page([request({ employee: arjun, status: "submitted" })])] : [500]));
    render(<AssetRequests api={api} canManage myEmployeeId="e1" />);
    expect(screen.getByRole("heading", { level: 1, name: "Asset requests" })).toBeTruthy();
    const table = await screen.findByRole("table", { name: "Requests to IT" });
    const approve = within(table).getByRole("button", { name: "Approve: Arjun S's repair request" });
    expect(approve.querySelector("svg")).toBeTruthy();
    expect(within(table).getByRole("button", { name: "Reject: Arjun S's repair request" }).querySelector("svg")).toBeTruthy();
  });
});
