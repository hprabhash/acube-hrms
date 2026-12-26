// UX audit 05, rows UX-E-109, UX-E-116, UX-E-120 and UX-E-122 (MyAssets.dc.html, Assets.dc.html): my
// requests' Filter, Sort, table foot and the Details sheet with Withdraw; IT's request sheet with
// its Overview and Activity tabs and the stage actions; the asset directory beside a device.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AssetRequests } from "./asset-requests";
import { AssetPage } from "./inventory";
import { MyAssets } from "./my-assets";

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
  status: "submitted",
  resolutionNote: null,
  createdAt: "2026-12-10T09:00:00Z",
  updatedAt: "2026-12-10T09:00:00Z",
  ...over,
});
const MINE = [
  request(),
  request({ id: "r2", kind: "new_item", asset: null, status: "closed", details: "A USB-C hub", urgency: "low", createdAt: "2026-11-02T09:00:00Z", updatedAt: "2026-11-09T09:00:00Z", resolutionNote: "Collected at the IT desk" }),
  request({ id: "r3", kind: "replacement", status: "rejected", details: "A lighter laptop", urgency: "normal", createdAt: "2026-12-01T09:00:00Z", updatedAt: "2026-12-03T09:00:00Z", resolutionNote: "Not due for a refresh yet" }),
];

function mine(requests: unknown[] = MINE, cancel: () => [number, unknown] = () => [200, request({ status: "cancelled" })]) {
  return routedApi((c) =>
    c.url === "/me/assets"
      ? [200, { data: [] }]
      : c.url === "/me/asset-requests"
        ? [200, page(requests)]
        : c.url === "/me/asset-requests/r1/cancel"
          ? cancel()
          : [500],
  );
}
const firstCells = (name: string) =>
  within(screen.getByRole("table", { name }))
    .getAllByRole("row")
    .slice(1)
    .map((r) => within(r).getAllByRole("cell")[0]?.textContent ?? "");

describe("MyAssets request history (UX-E-116)", () => {
  it("filters by type and by status from the Filter menu, with counts and removable chips", async () => {
    const user = userEvent.setup();
    render(<MyAssets api={mine().api} today="2026-12-12" />);
    await screen.findByRole("table", { name: "My requests" });
    await user.click(screen.getByRole("button", { name: "All 3" }));
    screen.getByRole("button", { name: "Filter" }).focus();
    await user.keyboard("{Enter}");
    expect((await screen.findByRole("menuitem", { name: /Type/ })).querySelector("svg")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Status/ })).toBeTruthy();
    await user.keyboard("{ArrowRight}");
    const repair = await screen.findByRole("menuitemcheckbox", { name: /^Repair/ });
    expect(repair.textContent).toContain("1");
    await user.click(repair);
    await user.click(screen.getByRole("menuitemcheckbox", { name: /^Replacement/ }));
    await user.keyboard("{Escape}{Escape}");
    expect(firstCells("My requests")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Filter, 2 applied" })).toBeTruthy();
    const chips = screen.getByRole("list", { name: "Applied filters" });
    await user.click(within(chips).getByRole("button", { name: "Remove filter Type: Repair" }));
    expect(firstCells("My requests")).toHaveLength(1);
    expect(firstCells("My requests")[0]).toContain("A lighter laptop");
  });

  it("sorts by the day raised, newest first, and the other way round", async () => {
    const user = userEvent.setup();
    render(<MyAssets api={mine().api} today="2026-12-12" />);
    await screen.findByRole("table", { name: "My requests" });
    await user.click(screen.getByRole("button", { name: "All 3" }));
    expect(firstCells("My requests").map((t) => t.slice(0, 6))).toEqual(["Repair", "Replac", "New it"]);
    await user.click(screen.getByRole("button", { name: "Sort: Raised, descending" }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Ascending" }));
    await user.keyboard("{Escape}");
    expect(firstCells("My requests").map((t) => t.slice(0, 6))).toEqual(["New it", "Replac", "Repair"]);
    expect(screen.getByRole("button", { name: "Sort: Raised, ascending" })).toBeTruthy();
  });

  it("opens Details as a side sheet with Overview and Activity, and withdraws a submitted request from it", async () => {
    const user = userEvent.setup();
    const { api, calls } = mine();
    const { container } = render(<MyAssets api={api} today="2026-12-12" />);
    const table = await screen.findByRole("table", { name: "My requests" });
    // The row's action is Details; Withdraw lives in the sheet (MyAssets.dc.html L2653).
    expect(within(table).queryByRole("button", { name: /Cancel/ })).toBeNull();
    const opener = within(table).getByRole("button", { name: "Details of repair request, raised 10 Dec 2026" });
    await user.click(opener);
    const sheet = await screen.findByRole("dialog", { name: "Lenovo ThinkPad T14" });
    expect(sheet.textContent).toContain("Repair");
    expect(sheet.textContent).toContain("Raised 10 Dec 2026");
    const tabs = within(sheet).getByRole("tablist", { name: "Request" });
    expect(within(tabs).getByRole("tab", { name: "Overview" }).getAttribute("aria-selected")).toBe("true");
    const steps = within(sheet).getByRole("list", { name: "Progress" });
    expect(within(steps).getAllByRole("listitem")[0]?.textContent).toContain("Submitted, done");
    expect(within(steps).getAllByRole("listitem")[1]?.textContent).toContain("Approved, to do");
    const details = within(sheet).getByRole("region", { name: "Details" });
    expect(details.textContent).toContain("The battery drains in two hours");
    expect(details.textContent).toContain("LAP-0101");
    expect(details.textContent).toContain("High");
    expect(await axeViolations(container.ownerDocument.body)).toEqual([]);
    // The Activity tab, by keyboard.
    within(tabs).getByRole("tab", { name: "Overview" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(within(tabs).getByRole("tab", { name: /^Activity/ }).getAttribute("aria-selected")).toBe("true");
    const activity = within(sheet).getByRole("region", { name: "Activity" });
    expect(activity.textContent).toContain("Raised");
    expect(activity.textContent).toContain("10 Dec 2026");
    expect(activity.textContent).toContain("Last update");
    const withdraw = within(sheet).getByRole("button", { name: "Withdraw" });
    expect(withdraw.querySelector("svg")).toBeTruthy();
    await user.click(withdraw);
    expect((await screen.findByRole("status", { name: "Request withdrawn" })).textContent).toContain("Your repair request is cancelled.");
    expect(calls.some((c) => c.url === "/me/asset-requests/r1/cancel" && c.method === "POST")).toBe(true);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Lenovo ThinkPad T14" })).toBeNull());
  });

  it("offers Withdraw only while IT has not picked the request up, and shows IT's note", async () => {
    const user = userEvent.setup();
    render(<MyAssets api={mine().api} today="2026-12-12" />);
    await screen.findByRole("table", { name: "My requests" });
    await user.click(screen.getByRole("button", { name: "All 3" }));
    await user.click(screen.getByRole("button", { name: "Details of replacement request, raised 1 Dec 2026" }));
    const sheet = await screen.findByRole("dialog", { name: "Lenovo ThinkPad T14" });
    expect(within(sheet).queryByRole("button", { name: "Withdraw" })).toBeNull();
    expect(within(sheet).queryByRole("group", { name: "Actions" })).toBeNull();
    const note = within(sheet).getByRole("note");
    expect(note.textContent).toContain("Rejected");
    expect(note.textContent).toContain("Not due for a refresh yet");
    expect(within(within(sheet).getByRole("list", { name: "Progress" })).getAllByRole("listitem")[1]?.textContent).toContain("refused");
  });

  it("says in the sheet when IT has picked the request up since", async () => {
    const user = userEvent.setup();
    const { api } = mine(MINE, () => [409, { type: "about:blank", title: "Conflict", status: 409, code: "not_cancellable" }]);
    render(<MyAssets api={api} today="2026-12-12" />);
    await user.click(await screen.findByRole("button", { name: "Details of repair request, raised 10 Dec 2026" }));
    const sheet = await screen.findByRole("dialog", { name: "Lenovo ThinkPad T14" });
    await user.click(within(sheet).getByRole("button", { name: "Withdraw" }));
    expect((await screen.findByRole("alert", { name: "Couldn't withdraw the request" })).textContent).toContain("IT has already picked this request up");
  });

  it("draws the table foot and pages a long history", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 30 }, (_, i) => request({ id: `m${i}`, details: `Request number ${i}`, createdAt: `2026-11-${String(i + 1).padStart(2, "0")}T09:00:00Z` }));
    render(<MyAssets api={mine(many).api} today="2026-12-12" />);
    await screen.findByRole("table", { name: "My requests" });
    expect(screen.getByText("Showing 25 of 30")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Previous page" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("Showing 5 of 30")).toBeTruthy();
    expect(firstCells("My requests")).toHaveLength(5);
  });
});

describe("AssetRequests sheet (UX-E-120, UX-E-122)", () => {
  function it_(list: unknown[], advance: (body: { status: string }) => [number, unknown] = (b) => [200, request({ employee: arjun, status: b.status })]) {
    return routedApi((c) =>
      c.url === "/asset-requests" ? [200, page(list)] : c.url === "/asset-requests/r1/advance" ? advance(c.body as { status: string }) : [500],
    );
  }

  it("opens a request from its row as a sheet with Overview and Activity and the stage actions", async () => {
    const user = userEvent.setup();
    const { api, calls } = it_([request({ employee: arjun })]);
    const { container } = render(<AssetRequests api={api} canManage myEmployeeId="e1" />);
    const table = await screen.findByRole("table", { name: "Requests to IT" });
    await user.click(within(table).getByRole("button", { name: "Review Arjun S's repair request" }));
    const sheet = await screen.findByRole("dialog", { name: "Lenovo ThinkPad T14" });
    expect(sheet.textContent).toContain("Raised 10 Dec 2026");
    const tabs = within(sheet).getByRole("tablist", { name: "Request" });
    // UX-E-122: the kit's tab with a count chip.
    expect(within(tabs).getByRole("tab", { name: /^Activity\s*2$/ })).toBeTruthy();
    expect(within(sheet).getByRole("region", { name: "Details" }).textContent).toContain("Arjun S");
    expect(within(within(sheet).getByRole("list", { name: "Progress" })).getAllByRole("listitem")[0]?.textContent).toContain("By Arjun S");
    const actions = within(sheet).getByRole("group", { name: "Actions" });
    expect(within(actions).getByRole("button", { name: "Reject" }).querySelector("svg")).toBeTruthy();
    expect(await axeViolations(container.ownerDocument.body)).toEqual([]);
    await user.click(within(actions).getByRole("button", { name: "Approve" }));
    const dialog = await screen.findByRole("dialog", { name: /^Approve: repair for Arjun S/ });
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));
    expect((await screen.findByRole("status", { name: "Request updated" })).textContent).toContain("Arjun S's request is now: approved.");
    expect(calls.find((c) => c.url === "/asset-requests/r1/advance")?.body).toEqual({ status: "approved", note: null });
    // The sheet stays on the request, at its new stage, with the next stage's actions.
    const after = await screen.findByRole("dialog", { name: "Lenovo ThinkPad T14" });
    await waitFor(() => expect(within(after).getByRole("button", { name: "Send to vendor" })).toBeTruthy());
    expect(within(after).queryByRole("button", { name: "Approve" })).toBeNull();
    await user.click(within(within(after).getByRole("tablist", { name: "Request" })).getByRole("tab", { name: /^Activity/ }));
    expect(within(after).getByRole("region", { name: "Activity" }).textContent).toContain("Approved");
  });

  it("shows a viewer and one's own request as Details with no actions", async () => {
    const user = userEvent.setup();
    const { api, calls } = it_([request({ employee: arjun, status: "with_vendor", resolutionNote: "At the service centre" })]);
    render(<AssetRequests api={api} canManage={false} myEmployeeId={null} />);
    // UX-E-121: the stage is picked in the Filter menu, under Open / Closed / All.
    await screen.findByRole("table", { name: "Requests to IT" });
    screen.getByRole("button", { name: "Filter" }).focus();
    await user.keyboard("{Enter}");
    (await screen.findByRole("menuitem", { name: /Stage/ })).focus();
    await user.keyboard("{ArrowRight}");
    await user.click(await screen.findByRole("menuitemcheckbox", { name: "With vendor" }));
    await user.keyboard("{Escape}{Escape}");
    await waitFor(() => expect(calls.some((c) => c.search.includes("status=with_vendor"))).toBe(true));
    const table = await screen.findByRole("table", { name: "Requests to IT" });
    await user.click(within(table).getByRole("button", { name: "Details of Arjun S's repair request" }));
    const sheet = await screen.findByRole("dialog", { name: "Lenovo ThinkPad T14" });
    expect(within(sheet).queryByRole("group", { name: "Actions" })).toBeNull();
    await user.click(within(sheet).getByRole("tab", { name: /^Activity\s*3$/ }));
    expect(within(sheet).getByRole("region", { name: "Activity" }).textContent).toContain("At the service centre");
  });
  // D-75 (UX-E-119): Export, for holders of assets.requests.export only, beside Assign asset.
  it("shows Export only to a holder of the requests export", async () => {
    const { api } = it_([request({ employee: arjun })]);
    const { unmount } = render(<AssetRequests api={api} canManage myEmployeeId="e1" />);
    await screen.findByRole("table", { name: "Requests to IT" });
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
    unmount();
    render(<AssetRequests api={api} canManage={false} myEmployeeId={null} canExport />);
    await screen.findByRole("table", { name: "Requests to IT" });
    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Assign asset" })).toBeNull();
  });
});

describe("AssetPage directory (UX-E-109)", () => {
  const detail = (a: Record<string, unknown>) => ({ ...a, custody: [], maintenance: [] });
  function fake() {
    return routedApi((c) =>
      c.url === "/assets/a1"
        ? [200, detail(laptop)]
        : c.url === "/assets" && c.search.includes("cursor=n1")
          ? [200, page([{ ...phone, id: "a3", tag: "PHN-0302", name: "Pixel 8" }])]
          : c.url === "/assets"
            ? [200, page(c.search.includes("category=phone") ? [phone] : [laptop, phone], c.search.includes("category=") || c.search.includes("q=") ? null : "n1")]
            : [500],
    );
  }

  it("lists the asset directory beside the device, with the device marked", async () => {
    const { api } = fake();
    const { container } = render(<AssetPage api={api} assetId="a1" canManage today="2026-12-12" />);
    const dir = await screen.findByRole("region", { name: "Asset directory" });
    const list = await within(dir).findByRole("list", { name: "Devices" });
    const links = within(list).getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]?.getAttribute("href")).toBe("/assets/a1");
    expect(links[0]?.getAttribute("aria-current")).toBe("page");
    expect(links[0]?.textContent).toContain("LAP-0101");
    expect(links[0]?.textContent).toContain("Asha A");
    expect(links[1]?.getAttribute("aria-current")).toBeNull();
    expect(links[1]?.textContent).toContain("In stock");
    // The device's own page stays beside it.
    expect(await screen.findByRole("heading", { level: 2, name: "Lenovo ThinkPad T14" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("searches, filters by category and shows more from the paged list", async () => {
    const user = userEvent.setup();
    const { api, calls } = fake();
    render(<AssetPage api={api} assetId="a1" canManage today="2026-12-12" />);
    const dir = await screen.findByRole("region", { name: "Asset directory" });
    await within(dir).findByRole("list", { name: "Devices" });
    await user.click(within(dir).getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(within(within(dir).getByRole("list", { name: "Devices" })).getAllByRole("link")).toHaveLength(3));
    await user.click(within(within(dir).getByRole("group", { name: "Category" })).getByRole("button", { name: "Phone" }));
    await waitFor(() => expect(within(within(dir).getByRole("list", { name: "Devices" })).getAllByRole("link")).toHaveLength(1));
    expect(calls.some((c) => c.url === "/assets" && c.search.includes("category=phone"))).toBe(true);
    await user.type(within(dir).getByRole("searchbox", { name: "Search assets" }), "PHN");
    await waitFor(() => expect(calls.some((c) => c.url === "/assets" && c.search.includes("q=PHN"))).toBe(true));
  });
});
