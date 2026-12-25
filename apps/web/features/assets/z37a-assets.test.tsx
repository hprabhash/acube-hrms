// Z-37a (owner decision D-27 (1), (2), (4), (5); KL-95): assets by branch, a one-step transfer, a
// date a device is due back, a manager's view of their team's devices and the profile's Assets
// tab, against the fake API.
// Z-37c (D-27 (7)) added the maintenance log to a device's page: its fixtures carry maintenance: [].
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { HeldAssets } from "./held-assets";
import { AssetInventory, AssetPage } from "./inventory";
import { MyAssets } from "./my-assets";

const asha = { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" };
const arjun = { id: "e2", employeeCode: "ATS-000003", displayName: "Arjun S" };
const hq = { id: "b1", name: "Head office" };
const cbe = { id: "b2", name: "Coimbatore" };
const laptop = {
  id: "a1",
  tag: "LAP-0101",
  category: "laptop",
  name: "Lenovo ThinkPad T14",
  serialNumber: null,
  purchaseDate: null,
  purchaseValue: null,
  vendor: null,
  warrantyEnd: null,
  status: "assigned",
  notes: null,
  holder: asha,
  branch: hq,
  updatedAt: "2026-12-01T08:00:00Z",
};
const open = {
  id: "c2",
  employee: asha,
  assignedOn: "2026-12-01",
  conditionOut: "new",
  acknowledgedAt: null,
  returnedOn: null,
  conditionIn: null,
  returnNote: null,
  dueOn: "2026-12-31",
};
const branches = {
  data: [
    { ...hq, code: "HQ" },
    { ...cbe, code: "CBE" },
  ],
};
const page = (data: unknown[]) => ({ data, page: { limit: 25, nextCursor: null } });
const people = {
  data: [{ ...arjun, status: "active" }],
  page: { limit: 100, nextCursor: null },
};

describe("Assets by branch (D-27 (1))", () => {
  it("shows each device's branch and filters by branch", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/assets"
        ? [200, page([laptop, { ...laptop, id: "a3", tag: "LAP-0300", branch: null, holder: null, status: "in_stock" }])]
        : c.url === "/branches"
          ? [200, branches]
          : [500],
    );
    const { container } = render(<AssetInventory api={api} canManage today="2026-12-12" />);
    const table = await screen.findByRole("table", { name: "Devices" });
    expect(within(table).getByRole("columnheader", { name: "Branch" })).toBeTruthy();
    expect(table.textContent).toContain("Head office");
    expect(table.textContent).toContain("All branches");
    await screen.findByRole("option", { name: "Coimbatore" });
    await userEvent.selectOptions(screen.getByLabelText(/^Branch/), "b2");
    await screen.findByRole("table", { name: "Devices" });
    expect(calls.some((c) => c.url === "/assets" && c.search.includes("branchId=b2"))).toBe(true);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("adds a device to a branch, and explains a branch out of reach", async () => {
    let tries = 0;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/branches") return [200, branches];
      if (c.url === "/assets" && c.method === "POST")
        return tries++ === 0
          ? [403, { type: "/problems/forbidden", title: "Forbidden", status: 403 }]
          : [201, { ...laptop, status: "in_stock", holder: null, branch: hq, custody: [], maintenance: [] }];
      if (c.url === "/assets") return [200, page([])];
      return [500];
    });
    render(<AssetInventory api={api} canManage today="2026-12-12" />);
    await userEvent.click(await screen.findByRole("button", { name: "Add device" }));
    const dialog = await screen.findByRole("dialog", { name: "Add device" });
    await userEvent.type(within(dialog).getByLabelText(/^Tag/), "LAP-0101");
    await userEvent.type(within(dialog).getByLabelText(/^Name/), "ThinkPad");
    await within(dialog).findByRole("option", { name: "Coimbatore" });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Branch/), "b2");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add device" }));
    expect(
      await within(dialog).findByText("You manage assets in other branches only. Choose one of yours."),
    ).toBeTruthy();
    expect(calls.find((c) => c.url === "/assets" && c.method === "POST")?.body).toMatchObject({ branchId: "b2" });
  });
});

describe("Transfer and due back (D-27 (2), (4))", () => {
  it("shows the branch and when a device is due back, and transfers it in one step", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/assets/a1") return [200, { ...laptop, custody: [open], maintenance: [] }];
      if (c.url === "/employees") return [200, people];
      if (c.url === "/assets/a1/transfer")
        return (c.body as { employeeId: string }).employeeId === "e1"
          ? [422, { errors: [{ pointer: "/employeeId", code: "same_holder" }] }]
          : [200, { ...laptop, holder: arjun, custody: [{ ...open, id: "c3", employee: arjun, dueOn: null }, open], maintenance: [] }];
      return [500];
    });
    const { container } = render(<AssetPage api={api} assetId="a1" canManage today="2026-12-12" />);
    const handovers = await screen.findByRole("table", { name: "Handovers" });
    expect(handovers.textContent).toContain("Due back 31 Dec 2026");
    expect(screen.getByText("Head office")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Transfer" }));
    const dialog = await screen.findByRole("dialog", { name: "Transfer LAP-0101" });
    expect(dialog.textContent).toContain("Held by Asha A since 1 Dec 2026.");
    await screen.findByRole("option", { name: "Arjun S · ATS-000003" });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^New holder/), "e2");
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Condition/), "fair");
    await userEvent.type(within(dialog).getByLabelText(/^Note/), "Scratch on the lid");
    await userEvent.click(within(dialog).getByRole("button", { name: "Transfer" }));
    expect((await screen.findByRole("status", { name: "Device transferred" })).textContent).toContain(
      "Transferred LAP-0101 to Arjun S. Asha A was told, and Arjun S acknowledges it in My assets.",
    );
    expect(calls.find((c) => c.url === "/assets/a1/transfer")?.body).toEqual({
      employeeId: "e2",
      transferredOn: "2026-12-12",
      condition: "fair",
      note: "Scratch on the lid",
    });
  });

  it("asks for a due date on or after the handover when handing over", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/assets/a2") return [200, { ...laptop, id: "a2", status: "in_stock", holder: null, custody: [], maintenance: [] }];
      if (c.url === "/employees") return [200, people];
      if (c.url === "/assets/a2/assign") return [200, { ...laptop, id: "a2", holder: arjun, custody: [], maintenance: [] }];
      return [500];
    });
    render(<AssetPage api={api} assetId="a2" canManage today="2026-12-12" />);
    await userEvent.click(await screen.findByRole("button", { name: "Hand over" }));
    const dialog = await screen.findByRole("dialog", { name: "Hand over LAP-0101" });
    await screen.findByRole("option", { name: "Arjun S · ATS-000003" });
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Person/), "e2");
    const due = within(dialog).getByLabelText(/^Due back/);
    await userEvent.type(due, "2026-12-01");
    await userEvent.click(within(dialog).getByRole("button", { name: "Hand over" }));
    expect(within(dialog).getByText("The device is due back on or after the handover date.")).toBeTruthy();
    await userEvent.clear(due);
    await userEvent.type(due, "2027-01-15");
    await userEvent.click(within(dialog).getByRole("button", { name: "Hand over" }));
    await screen.findByRole("status", { name: "Device assigned" });
    expect(calls.find((c) => c.url === "/assets/a2/assign")?.body).toEqual({
      employeeId: "e2",
      assignedOn: "2026-12-12",
      condition: "good",
      dueOn: "2027-01-15",
    });
  });

  it("tells the holder when a device is due back", async () => {
    const { api } = routedApi((c) =>
      c.url === "/me/assets"
        ? [200, { data: [{ custodyId: "c2", asset: laptop, assignedOn: "2026-12-01", conditionOut: "new", acknowledgedAt: null, dueOn: "2026-12-31" }] }]
        : c.url === "/me/asset-requests"
          ? [200, page([])]
          : [500],
    );
    render(<MyAssets api={api} today="2026-12-12" />);
    expect(await screen.findByText("Due back to IT on 31 Dec 2026")).toBeTruthy();
  });
});

describe("HeldAssets (D-27 (5))", () => {
  const held = [
    { custodyId: "c2", employee: asha, asset: { id: "a1", tag: "LAP-0101", name: "Lenovo ThinkPad T14", category: "laptop" }, assignedOn: "2026-12-01", conditionOut: "new", acknowledgedAt: null, dueOn: "2026-12-10" },
    { custodyId: "c4", employee: arjun, asset: { id: "a4", tag: "MON-0201", name: "Dell P2422H", category: "monitor" }, assignedOn: "2026-04-15", conditionOut: "good", acknowledgedAt: "2026-04-15T05:00:00Z", dueOn: null },
  ];

  it("shows a manager the devices their team holds, flagging one overdue", async () => {
    const { api } = routedApi((c) => (c.url === "/team/assets" ? [200, { data: held }] : [500]));
    const { container } = render(<HeldAssets api={api} scope={{ kind: "team" }} today="2026-12-12" />);
    const table = await screen.findByRole("table", { name: "Devices your team holds" });
    expect(table.textContent).toContain("Asha A");
    expect(table.textContent).toContain("LAP-0101");
    expect(table.textContent).toContain("Overdue since 10 Dec 2026");
    expect(table.textContent).toContain("Not yet");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows nothing for a team that holds no devices", async () => {
    const { api } = routedApi((c) => (c.url === "/team/assets" ? [200, { data: [] }] : [500]));
    const { container } = render(<HeldAssets api={api} scope={{ kind: "team" }} today="2026-12-12" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });

  it("lists one employee's devices on their profile, or says they hold none", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/employees/e1/assets" ? [200, { data: [held[0]] }] : c.url === "/employees/e2/assets" ? [200, { data: [] }] : [500],
    );
    const { unmount } = render(<HeldAssets api={api} scope={{ kind: "employee", employeeId: "e1", name: "Asha A" }} today="2026-12-12" />);
    const table = await screen.findByRole("table", { name: "Devices Asha A holds" });
    expect(within(table).queryByRole("columnheader", { name: "Held by" })).toBeNull();
    expect(within(table).getByRole("link", { name: "Lenovo ThinkPad T14" }).getAttribute("href")).toBe("/assets/a1");
    unmount();
    render(<HeldAssets api={api} scope={{ kind: "employee", employeeId: "e2", name: "Arjun S" }} today="2026-12-12" />);
    expect(await screen.findByText("Arjun S holds no company devices.")).toBeTruthy();
    expect(calls.map((c) => c.url)).toEqual(["/employees/e1/assets", "/employees/e2/assets"]);
  });
});
