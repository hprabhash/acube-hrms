// Assets (S13; AST-001 to AST-004): my devices and acknowledgement, asking IT, the inventory,
// a device's handovers with hand over and return, and IT's request stages, against the fake API.
// Z-37c (D-27 (7)) added the maintenance log to a device's page: its fixtures carry maintenance: [].
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AssetRequests } from "./asset-requests";
import { AssetInventory, AssetPage } from "./inventory";
import { MyAssets } from "./my-assets";
import { rupees, warranty } from "./assets-client";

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
  status: "assigned",
  notes: null,
  holder: asha,
  updatedAt: "2026-12-01T08:00:00Z",
};
const phone = {
  ...laptop,
  id: "a2",
  tag: "PHN-0301",
  category: "phone",
  name: "Samsung Galaxy A54",
  serialNumber: null,
  purchaseValue: null,
  warrantyEnd: "2026-03-04",
  status: "in_stock",
  holder: null,
};
const mine = (over: Record<string, unknown> = {}) => ({
  custodyId: "c1",
  asset: laptop,
  assignedOn: "2026-01-05",
  conditionOut: "new",
  acknowledgedAt: null,
  ...over,
});
const request = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  employee: arjun,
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
const page = (data: unknown[], nextCursor: string | null = null) => ({
  data,
  page: { limit: 25, nextCursor },
});
const conflict = (code: string) =>
  [
    409,
    { type: "/problems/conflict", title: "Conflict", status: 409, code },
  ] as [number, unknown];

describe("formatting", () => {
  it("writes rupees in Indian grouping and the warranty left", () => {
    expect(rupees("98500.00")).toBe("₹98,500");
    expect(rupees("125000.50")).toBe("₹1,25,000.50");
    expect(rupees(null)).toBe("—");
    expect(
      warranty(
        { purchaseDate: "2026-01-01", warrantyEnd: "2026-12-31" },
        "2026-12-12",
      ).words,
    ).toBe("Warranty until 31 Dec 2026");
    expect(
      warranty(
        { purchaseDate: "2025-01-01", warrantyEnd: "2026-01-01" },
        "2026-12-12",
      ),
    ).toEqual({ words: "Warranty ended 1 Jan 2026", left: 0 });
    expect(
      warranty({ purchaseDate: null, warrantyEnd: null }, "2026-12-12").words,
    ).toBe("No warranty");
  });
});

describe("MyAssets", () => {
  function api(
    over: (c: Call) => [number, unknown?] | null = () => null,
    held = [mine()],
    requests = [request({ employee: asha })],
  ) {
    return routedApi(
      (c) =>
        over(c) ??
        (c.url === "/me/assets"
          ? [200, { data: held }]
          : c.url === "/me/asset-requests"
            ? [200, page(requests)]
            : [500]),
    );
  }

  it("lists my devices with their warranty and my open requests, with no access problems", async () => {
    const { api: a } = api();
    const { container } = render(<MyAssets api={a} today="2026-12-12" />);
    const devices = await screen.findByRole("list", { name: "Your devices" });
    expect(devices.textContent).toContain("Lenovo ThinkPad T14");
    expect(devices.textContent).toContain("LAP-0101");
    expect(devices.textContent).toContain("Warranty until 9 Jun 2028");
    expect(
      within(devices).getByRole("button", {
        name: "Acknowledge Lenovo ThinkPad T14 (LAP-0101)",
      }),
    ).toBeTruthy();
    const table = await screen.findByRole("table", { name: "My requests" });
    expect(table.textContent).toContain("The battery drains");
    expect(within(table).getByRole("list", { name: "Stages" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("acknowledges a device and shows it acknowledged", async () => {
    let acked = false;
    const { api: a, calls } = api((c) => {
      if (c.url === "/me/asset-custody/c1/acknowledge") {
        acked = true;
        return [200, mine({ acknowledgedAt: "2026-12-12T04:00:00Z" })];
      }
      if (c.url === "/me/assets" && acked)
        return [
          200,
          { data: [mine({ acknowledgedAt: "2026-12-12T04:00:00Z" })] },
        ];
      return null;
    });
    render(<MyAssets api={a} today="2026-12-12" />);
    await userEvent.click(
      await screen.findByRole("button", { name: /^Acknowledge Lenovo/ }),
    );
    expect((await screen.findByRole("status", { name: "Device acknowledged" })).textContent).toContain(
      "you acknowledged Lenovo ThinkPad T14 (LAP-0101)",
    );
    expect(await screen.findByText("Acknowledged")).toBeTruthy();
    expect(
      calls.some(
        (c) =>
          c.method === "POST" && c.url === "/me/asset-custody/c1/acknowledge",
      ),
    ).toBe(true);
  });

  it("reports a problem with a held device, sending its id, and asks for details first", async () => {
    const { api: a, calls } = api((c) =>
      c.method === "POST" && c.url === "/me/asset-requests"
        ? [201, request({ employee: asha, status: "submitted" })]
        : null,
    );
    render(<MyAssets api={a} today="2026-12-12" />);
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Report a problem with LAP-0101",
      }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Ask IT" });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Send to IT" }),
    );
    expect(within(dialog).getByText("Say what you need.")).toBeTruthy();
    await userEvent.type(
      within(dialog).getByLabelText(/Details/),
      "Screen flickers",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Send to IT" }),
    );
    expect((await screen.findByRole("status", { name: "Request sent" })).textContent).toContain(
      "Sent to IT: repair for LAP-0101",
    );
    const sent = calls.find(
      (c) => c.method === "POST" && c.url === "/me/asset-requests",
    );
    expect(sent?.body).toEqual({
      kind: "repair",
      assetId: "a1",
      details: "Screen flickers",
      urgency: "normal",
      loanerWanted: false,
    });
    expect(sent?.headers.get("Idempotency-Key")).toBeTruthy();
  });

  it("asks for a new item without a device, and cancels a submitted request", async () => {
    const { api: a, calls } = api((c) => {
      if (c.method === "POST" && c.url === "/me/asset-requests")
        return [
          201,
          request({ employee: asha, kind: "new_item", asset: null }),
        ];
      if (c.url === "/me/asset-requests/r1/cancel")
        return [200, request({ employee: asha, status: "cancelled" })];
      return null;
    });
    render(<MyAssets api={a} today="2026-12-12" />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Request accessory" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Ask IT" });
    expect(within(dialog).queryByLabelText(/^Device/)).toBeNull();
    await userEvent.type(
      within(dialog).getByLabelText(/Details/),
      "A USB-C hub",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Send to IT" }),
    );
    expect(
      calls.find((c) => c.method === "POST" && c.url === "/me/asset-requests")
        ?.body,
    ).toMatchObject({ kind: "new_item", assetId: null });
    // UX-E-116: Withdraw is in the request's Details sheet (MyAssets.dc.html L2653).
    await userEvent.click(
      await screen.findByRole("button", { name: "Details of repair request, raised 10 Dec 2026" }),
    );
    await userEvent.click(
      within(await screen.findByRole("dialog", { name: "Lenovo ThinkPad T14" })).getByRole("button", { name: "Withdraw" }),
    );
    expect((await screen.findByRole("status", { name: "Request withdrawn" })).textContent).toContain(
      "Your repair request is cancelled.",
    );
  });

  it("says when IT has picked a request up and when the account has no employee record", async () => {
    const { api: a } = api((c) =>
      c.url === "/me/asset-requests/r1/cancel"
        ? conflict("not_cancellable")
        : null,
    );
    render(<MyAssets api={a} today="2026-12-12" />);
    await userEvent.click(
      await screen.findByRole("button", { name: "Details of repair request, raised 10 Dec 2026" }),
    );
    await userEvent.click(
      within(await screen.findByRole("dialog", { name: "Lenovo ThinkPad T14" })).getByRole("button", { name: "Withdraw" }),
    );
    expect((await screen.findByRole("alert", { name: "Couldn't withdraw the request" })).textContent).toContain(
      "IT has already picked this request up",
    );

    const { api: b } = routedApi((c) =>
      c.url.startsWith("/me/asset") ? conflict("no_employee_record") : [500],
    );
    render(<MyAssets api={b} today="2026-12-12" />);
    expect(
      (await screen.findAllByText(/not linked to an employee record/)).length,
    ).toBe(2);
  });

  it("shows an empty state when I hold nothing", async () => {
    const { api: a } = api(() => null, [], []);
    render(<MyAssets api={a} today="2026-12-12" />);
    expect(await screen.findByText("No devices")).toBeTruthy();
    expect(await screen.findByText("No requests")).toBeTruthy();
  });
});

describe("AssetInventory", () => {
  // UX-E-106 (AssetInventory.dc.html L2284): Asset, Assigned to, Branch, Warranty, Status and an Open
  // link; the holder with an avatar and "Custodian", a device in stock "IT store · Ready to assign".
  // Value is kept after Status (not in the design; the list is the only place it is read).
  it("draws the design's columns, the holder or the store, and an Open link", async () => {
    const { api } = routedApi((c) => (c.url === "/assets" ? [200, page([laptop, phone])] : [500]));
    render(<AssetInventory api={api} canManage today="2026-12-12" />);
    const table = await screen.findByRole("table", { name: "Devices" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Asset", "Assigned to", "Branch", "Warranty", "Status", "Value", "Open"]);
    const rows = within(table).getAllByRole("row");
    expect(rows[1]!.textContent).toMatch(/Asha A.*Custodian/);
    expect(rows[2]!.textContent).toMatch(/IT store.*Ready to assign/);
    expect(within(rows[1]!).getByRole("link", { name: "Open Lenovo ThinkPad T14" }).getAttribute("href")).toBe("/assets/a1");
  });

  it("lists devices, filters by status and searches after typing stops", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/assets"
        ? [200, page(c.search.includes("in_stock") ? [phone] : [laptop, phone])]
        : [500],
    );
    const { container } = render(
      <AssetInventory api={api} canManage today="2026-12-12" />,
    );
    const table = await screen.findByRole("table", { name: "Devices" });
    expect(
      within(table)
        .getByRole("link", { name: "Lenovo ThinkPad T14" })
        .getAttribute("href"),
    ).toBe("/assets/a1");
    expect(table.textContent).toContain("Asha A");
    expect(table.textContent).toContain("₹98,500");
    expect(table.textContent).toContain("Warranty ended 4 Mar 2026");
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "In stock" }));
    await screen.findByText("Samsung Galaxy A54");
    expect(calls.some((c) => c.search.includes("status=in_stock"))).toBe(true);
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search devices" }),
      "dell",
    );
    await new Promise((r) => setTimeout(r, 400));
    expect(calls.some((c) => c.search.includes("q=dell"))).toBe(true);
  });

  it("adds a device, checking the tag and the warranty first, and explains a taken tag", async () => {
    let tries = 0;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/assets" && c.method === "GET") return [200, page([])];
      if (c.url === "/assets" && c.method === "POST")
        return ++tries === 1
          ? conflict("tag_taken")
          : [201, { ...phone, custody: [], maintenance: [] }];
      return [500];
    });
    render(<AssetInventory api={api} canManage today="2026-12-12" />);
    expect(
      await screen.findByText("Add the first device to start the inventory."),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Add asset" }));
    const dialog = await screen.findByRole("dialog", { name: "Add asset" });
    await userEvent.type(within(dialog).getByLabelText(/^Tag/), "l");
    await userEvent.type(within(dialog).getByLabelText(/^Name/), "Galaxy");
    await userEvent.type(
      within(dialog).getByLabelText(/^Purchase date/),
      "2026-05-01",
    );
    await userEvent.type(
      within(dialog).getByLabelText(/^Warranty ends/),
      "2026-04-01",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Add asset" }),
    );
    expect(
      within(dialog).getByText(
        "Use letters, digits and hyphens, like LAP-0042.",
      ),
    ).toBeTruthy();
    expect(
      within(dialog).getByText(
        "The warranty ends on or after the purchase date.",
      ),
    ).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await userEvent.type(within(dialog).getByLabelText(/^Tag/), "ap-9");
    await userEvent.clear(within(dialog).getByLabelText(/^Warranty ends/));
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Add asset" }),
    );
    expect(
      await within(dialog).findByText("Another device already has this tag."),
    ).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({
      tag: "lap-9",
      category: "laptop",
      name: "Galaxy",
      purchaseDate: "2026-05-01",
      warrantyEnd: null,
    });
  });

  it("offers no Add asset without assets.manage", async () => {
    const { api } = routedApi(() => [200, page([laptop])]);
    render(<AssetInventory api={api} canManage={false} today="2026-12-12" />);
    await screen.findByRole("table", { name: "Devices" });
    expect(screen.queryByRole("button", { name: "Add asset" })).toBeNull();
  });
});

describe("AssetPage", () => {
  const custody = [
    {
      id: "c2",
      employee: asha,
      assignedOn: "2026-01-05",
      conditionOut: "new",
      acknowledgedAt: null,
      returnedOn: null,
      conditionIn: null,
      returnNote: null,
    },
    {
      id: "c1",
      employee: arjun,
      assignedOn: "2025-07-01",
      conditionOut: "good",
      acknowledgedAt: "2025-07-01T05:00:00Z",
      returnedOn: "2025-12-20",
      conditionIn: "fair",
      returnNote: "Scratched lid",
    },
  ];

  it("shows the device and its handovers, and records a return; a lost device must be retired, and loss or damage needs a note", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/assets/a1"
        ? [200, { ...laptop, custody, maintenance: [] }]
        : c.url === "/assets/a1/return"
          ? [200, { ...laptop, status: "in_stock", holder: null, custody, maintenance: [] }]
          : [500],
    );
    const { container } = render(
      <AssetPage api={api} assetId="a1" canManage today="2026-12-12" />,
    );
    const handovers = await screen.findByRole("list", { name: "Handovers" });
    expect(handovers.textContent).toContain("Still held");
    expect(handovers.textContent).toContain("Scratched lid");
    expect(screen.getByText("Asha A · ATS-000001")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Hand over" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(
      screen.getByRole("button", { name: "Record return" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Record the return of LAP-0101",
    });
    // AST-005 (owner decision 2026-12-16 item 16): recorded with a note, never a deduction.
    expect(dialog.textContent).toContain("Nothing is deducted from pay.");
    await userEvent.selectOptions(
      within(dialog).getByLabelText(/^Condition/),
      "lost",
    );
    await userEvent.selectOptions(
      within(dialog).getByLabelText(/^Then the device is/),
      "in_stock",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Record return" }),
    );
    expect(within(dialog).getByText("A lost device is retired.")).toBeTruthy();
    await userEvent.selectOptions(
      within(dialog).getByLabelText(/^Condition/),
      "damaged",
    );
    await userEvent.selectOptions(
      within(dialog).getByLabelText(/^Then the device is/),
      "in_repair",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Record return" }),
    );
    expect(
      within(dialog).getByText(
        "Say what happened: loss or damage is recorded with a note.",
      ),
    ).toBeTruthy();
    expect(calls.some((c) => c.url === "/assets/a1/return")).toBe(false);
    await userEvent.type(
      within(dialog).getByLabelText(/^Note: what happened/),
      "Hinge cracked in transit",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Record return" }),
    );
    expect((await screen.findByRole("status", { name: "Return recorded" })).textContent).toContain(
      "Recorded the return of LAP-0101.",
    );
    expect(calls.find((c) => c.url === "/assets/a1/return")?.body).toEqual({
      returnedOn: "2026-12-12",
      condition: "damaged",
      nextStatus: "in_repair",
      note: "Hinge cracked in transit",
    });
  });

  it("hands an in-stock device to someone and explains a refusal", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/assets/a2") return [200, { ...phone, custody: [], maintenance: [] }];
      if (c.url === "/employees")
        return [
          200,
          {
            data: [{ ...arjun, status: "active" }],
            page: { limit: 100, nextCursor: null },
          },
        ];
      if (c.url === "/assets/a2/assign")
        return c.body &&
          (c.body as { assignedOn: string }).assignedOn === "2026-12-12"
          ? [422, { errors: [{ pointer: "/employeeId", code: "self" }] }]
          : [200, { ...phone, status: "assigned", holder: arjun, custody: [], maintenance: [] }];
      return [500];
    });
    render(<AssetPage api={api} assetId="a2" canManage today="2026-12-12" />);
    expect(await screen.findByText("Never handed over")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Hand over" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Hand over PHN-0301",
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Hand over" }),
    );
    expect(within(dialog).getByText("Choose who gets it.")).toBeTruthy();
    await screen.findByRole("option", { name: "Arjun S · ATS-000003" });
    await userEvent.selectOptions(
      within(dialog).getByLabelText(/^Person/),
      "e2",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Hand over" }),
    );
    expect(
      await within(dialog).findByText(
        "Ask another IT administrator to hand a device to you.",
      ),
    ).toBeTruthy();
    const date = within(dialog).getByLabelText(/^Handover date/);
    await userEvent.clear(date);
    await userEvent.type(date, "2026-12-10");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Hand over" }),
    );
    expect((await screen.findByRole("status", { name: "Device assigned" })).textContent).toContain(
      "Handed PHN-0301 to Arjun S.",
    );
    expect(
      calls.filter((c) => c.url === "/assets/a2/assign").at(-1)?.body,
    ).toEqual({
      employeeId: "e2",
      assignedOn: "2026-12-10",
      condition: "good",
    });
  });

  it("offers no changes to a viewer, and says when the device does not exist", async () => {
    const { api } = routedApi((c) =>
      c.url === "/assets/a1"
        ? [200, { ...laptop, custody, maintenance: [] }]
        : [
            404,
            { type: "/problems/not-found", title: "Not found", status: 404 },
          ],
    );
    render(
      <AssetPage api={api} assetId="a1" canManage={false} today="2026-12-12" />,
    );
    await screen.findByRole("list", { name: "Handovers" });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Record return" })).toBeNull();
    render(<AssetPage api={api} assetId="zz" canManage today="2026-12-12" />);
    expect(await screen.findByText("This device does not exist.")).toBeTruthy();
  });
});

describe("AssetRequests", () => {
  it("lists new requests and moves one on; rejecting needs a reason; one's own request has no buttons", async () => {
    const own = request({
      id: "r2",
      employee: asha,
      kind: "new_item",
      asset: null,
      details: "A second monitor",
    });
    const { api, calls } = routedApi((c) => {
      if (c.url === "/asset-requests") return [200, page([request(), own])];
      if (c.url === "/asset-requests/r1/advance")
        return [
          200,
          request({ status: (c.body as { status: string }).status }),
        ];
      return [500];
    });
    const { container } = render(
      <AssetRequests api={api} canManage myEmployeeId="e1" />,
    );
    const table = await screen.findByRole("table", { name: "Requests to IT" });
    // The queue opens on the open requests (UX-E-121): the submitted ones and those IT is working on.
    expect(new URLSearchParams(calls[0]?.search).getAll("statuses")).toEqual(["submitted", "approved", "with_vendor", "ready"]);
    expect(table.textContent).toContain("High urgency");
    expect(within(table).getByText("Your own request")).toBeTruthy();
    // One's own request has no stage buttons; its row still opens the Details sheet (UX-E-120).
    expect(
      within(table).queryByRole("button", { name: /^(Approve|Reject|Send to vendor|Mark ready for pickup|Close): Asha A's/ }),
    ).toBeNull();
    expect(
      within(table).getAllByRole("button", { name: /Asha A's/ }).map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Details of Asha A's new item request"]);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(
      within(table).getByRole("button", {
        name: "Reject: Arjun S's repair request",
      }),
    );
    let dialog = await screen.findByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Reject" }),
    );
    expect(
      within(dialog).getByText("Give the reason; the person sees it."),
    ).toBeTruthy();
    await userEvent.type(
      within(dialog).getByLabelText(/^Reason/),
      "Under warranty: take it to the service centre",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Reject" }),
    );
    expect((await screen.findByRole("status", { name: "Request updated" })).textContent).toContain(
      "Arjun S's request is now: rejected.",
    );
    await userEvent.click(
      within(
        await screen.findByRole("table", { name: "Requests to IT" }),
      ).getByRole("button", { name: "Approve: Arjun S's repair request" }),
    );
    dialog = await screen.findByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Approve" }),
    );
    expect(
      calls
        .filter((c) => c.url === "/asset-requests/r1/advance")
        .map((c) => c.body),
    ).toEqual([
      {
        status: "rejected",
        note: "Under warranty: take it to the service centre",
      },
      { status: "approved", note: null },
    ]);
  });

  it("filters by stage, and a viewer sees no actions", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/asset-requests"
        ? [
            200,
            page([
              request({
                status: "with_vendor",
                resolutionNote: "At the service centre",
              }),
            ]),
          ]
        : [500],
    );
    render(<AssetRequests api={api} canManage={false} myEmployeeId={null} />);
    // UX-E-121: the stage is picked in the Filter menu, under Open / Closed / All.
    await screen.findByRole("table", { name: "Requests to IT" });
    screen.getByRole("button", { name: "Filter" }).focus();
    await userEvent.keyboard("{Enter}");
    (await screen.findByRole("menuitem", { name: /Stage/ })).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "With vendor" }),
    );
    await userEvent.keyboard("{Escape}{Escape}");
    const table = await screen.findByRole("table", { name: "Requests to IT" });
    expect(table.textContent).toContain("At the service centre");
    // A viewer has no stage buttons, only the row's Details (UX-E-120).
    expect(
      within(table).getAllByRole("button").map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Details of Arjun S's repair request"]);
    expect(calls.some((c) => c.search.includes("status=with_vendor"))).toBe(
      true,
    );
    await userEvent.click(screen.getByRole("button", { name: "All" }));
    await screen.findByRole("table", { name: "Requests to IT" });
    expect(calls.at(-1)?.search).not.toContain("status=");
  });
});
