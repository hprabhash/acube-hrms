// Accessories (IMP-169; IMP-168 API; owner decision 2026-12-16 item 16, BR-AST-001; AST-007,
// AST-005): the stock with its low mark, adding one, issuing within stock, a loss recorded only with
// a note and never a deduction, the editable categories with their source and the org admin's
// lock, and what an employee holds, against the fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import {
  AccessoryPage,
  AccessorySettingsForm,
  AccessoryStock,
  MyAccessories,
} from "./accessories";
import {
  accessoryErrors,
  issueErrors,
  returnErrors,
  settingsDraftOf,
  settingsErrors,
  settingsPutOf,
} from "./accessories-client";

const MOUSE = "0198a000-0000-7000-8000-00000000c001";
const HEADSET = "0198a000-0000-7000-8000-00000000c002";
const CHARGER = "0198a000-0000-7000-8000-00000000c003";
const ITEM = "0198a000-0000-7000-8000-00000000f001";
const ASSIGN = "0198a000-0000-7000-8000-00000000f101";
const ASHA = "00000000-0000-7000-8000-0000000000a5";
const today = "2026-12-17";

const settings = (over: Record<string, unknown> = {}) => ({
  lowStockLevel: 2,
  // Z-37b (D-27 (6)): the licence warning days are kept with these settings.
  licenceWarningDays: 30,
  repairSlaDays: 3,
  replacementSlaDays: 5,
  categories: [
    { id: MOUSE, name: "Mouse", active: true, items: 1 },
    { id: HEADSET, name: "Headset", active: true, items: 0 },
    { id: CHARGER, name: "Charger", active: false, items: 0 },
  ],
  source:
    "Owner decision 2026-12-16 (item 16): accessories as countable stock; provisional default (BR-AST-001)",
  version: '"1"',
  ...over,
});
const area = (lock: unknown = null) => ({
  data: [{ area: "assets", label: "Accessories", lock }],
});
const item = (over: Record<string, unknown> = {}) => ({
  id: ITEM,
  name: "Logitech M185",
  category: { id: MOUSE, name: "Mouse" },
  inStock: 3,
  issued: 2,
  lowStock: false,
  notes: null,
  version: '"7"',
  ...over,
});
const held = (over: Record<string, unknown> = {}) => ({
  id: ASSIGN,
  employee: { id: ASHA, employeeCode: "EMP-0001", displayName: "Asha Rao" },
  quantity: 2,
  // Z-37e (KL-145): how many are still held, and any parts returned before the issue closes.
  held: 2,
  issuedOn: "2026-12-01",
  issuedBy: "IT person",
  returnedOn: null,
  outcome: null,
  note: null,
  returnedBy: null,
  partReturns: [],
  ...over,
});
const detail = (over: Record<string, unknown> = {}) => ({
  ...item(),
  assignments: [held()],
  ...over,
});

describe("accessory rules", () => {
  it("checks an accessory, an issue and a return as the API does", () => {
    expect(accessoryErrors({ name: " ", categoryId: "", inStock: "-1" })).toEqual({
      name: "Name the accessory.",
      categoryId: "Choose a category.",
      inStock: "Give a count from 0 to 1,00,000.",
    });
    expect(accessoryErrors({ name: "Boat 450", categoryId: HEADSET, inStock: "0" })).toEqual({});
    expect(issueErrors({ employeeId: ASHA, quantity: "4", issuedOn: today }, 3, today)).toEqual({
      quantity: "Only 3 in stock.",
    });
    expect(issueErrors({ employeeId: "", quantity: "0", issuedOn: "2026-12-18" }, 3, today)).toEqual({
      employeeId: "Choose who gets it.",
      quantity: "Issue 1 to 100 at a time.",
      issuedOn: "The issue date is today or earlier.",
    });
    // Loss or damage is recorded only with a note (AST-005).
    expect(returnErrors({ returnedOn: today, outcome: "lost", note: "  " }, "2026-12-01", today)).toEqual({
      note: "Say what happened: loss or damage is recorded with a note.",
    });
    expect(returnErrors({ returnedOn: "2026-11-30", outcome: "returned", note: "" }, "2026-12-01", today)).toEqual({
      // Z-37e: the rule now names the last part returned too.
      returnedOn: "The return date is from the issue date, or the last part returned, to today.",
    });
    expect(returnErrors({ returnedOn: today, outcome: "returned", note: "" }, "2026-12-01", today)).toEqual({});
  });

  it("reads the settings as the form types them, and checks the category names", () => {
    const d = settingsDraftOf(settings());
    expect(settingsErrors(d)).toEqual({});
    expect(settingsPutOf({ ...d, categories: [...d.categories, { id: null, name: " Keyboard ", active: true, items: 0 }] })).toEqual({
      lowStockLevel: 2,
      licenceWarningDays: 30,
      repairSlaDays: 3,
      replacementSlaDays: 5,
      categories: [
        { id: MOUSE, name: "Mouse", active: true },
        { id: HEADSET, name: "Headset", active: true },
        { id: CHARGER, name: "Charger", active: false },
        { id: null, name: "Keyboard", active: true },
      ],
    });
    expect(settingsErrors({ ...d, lowStockLevel: "1001", categories: [...d.categories, { id: null, name: "MOUSE", active: true, items: 0 }] })).toEqual({
      lowStockLevel: "Give 0 to 1,000.",
      "category-3": "Each category needs its own name.",
    });
  });
});

describe("AccessoryStock", () => {
  it("lists the stock with the low mark, and adds an accessory in a shown category", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/accessories" && c.method === "GET")
        return [200, { data: [item(), item({ id: "x2", name: "Boat Rockerz 450", category: { id: HEADSET, name: "Headset" }, inStock: 0, issued: 4, lowStock: true })], lowStockLevel: 2 }];
      if (c.url === "/accessory-settings") return [200, settings()];
      if (c.url === "/accessories" && c.method === "POST") return [409, { type: "about:blank", title: "Taken", status: 409, code: "name_taken" }];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<AccessoryStock api={api} canManage />);
    const table = await screen.findByRole("table", { name: "Accessories" });
    expect(within(table).getByText("Out of stock")).toBeTruthy();
    expect(within(table).getAllByText("In stock")).toHaveLength(2); // the heading and Logitech's pill
    expect(screen.getByText(/Marked low at 2 or fewer in stock/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Add accessory" }));
    const dialog = await screen.findByRole("dialog");
    const category = within(dialog).getByLabelText(/Category/) as HTMLSelectElement;
    await within(dialog).findByRole("option", { name: "Mouse" });
    // A hidden category takes no new accessory.
    expect(within(dialog).queryByRole("option", { name: "Charger" })).toBeNull();
    await user.type(within(dialog).getByLabelText(/Name/), "Logitech M185");
    await user.selectOptions(category, MOUSE);
    await user.clear(within(dialog).getByLabelText(/In stock/));
    await user.type(within(dialog).getByLabelText(/In stock/), "5");
    await user.click(within(dialog).getByRole("button", { name: "Add accessory" }));
    expect(await within(dialog).findByText("This category already has an accessory with this name.")).toBeTruthy();
    const post = calls.find((c) => c.method === "POST");
    expect(post?.body).toEqual({ name: "Logitech M185", categoryId: MOUSE, inStock: 5, notes: null });
    expect(post?.headers.get("Idempotency-Key")).toBeTruthy();
  });

  it("is read-only for an asset viewer, and says when there are none", async () => {
    const { api } = routedApi((c) => (c.url === "/accessories" ? [200, { data: [], lowStockLevel: 2 }] : [500]));
    render(<AccessoryStock api={api} canManage={false} />);
    expect(await screen.findByText("No accessories yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add accessory" })).toBeNull();
  });
});

describe("AccessoryPage", () => {
  it("issues within stock and shows who holds it", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === `/accessories/${ITEM}` && c.method === "GET") return [200, detail()];
      if (c.url === "/employees") return [200, { data: [{ id: ASHA, employeeCode: "EMP-0001", displayName: "Asha Rao" }], nextCursor: null }];
      if (c.url === `/accessories/${ITEM}/issue`) return [200, detail({ inStock: 2 })];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<AccessoryPage api={api} itemId={ITEM} canManage today={today} />);
    const table = await screen.findByRole("table", { name: "Issued to" });
    expect(within(table).getByText("Asha Rao")).toBeTruthy();
    expect(within(table).getByText("Still held")).toBeTruthy();
    expect(screen.getByText(/Nothing is deducted from pay/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Issue" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("option", { name: /Asha Rao/ });
    await user.selectOptions(within(dialog).getByLabelText(/Person/), ASHA);
    await user.clear(within(dialog).getByLabelText(/Quantity/));
    await user.type(within(dialog).getByLabelText(/Quantity/), "4");
    await user.click(within(dialog).getByRole("button", { name: "Issue" }));
    expect(within(dialog).getByText("Only 3 in stock.")).toBeTruthy();
    expect(calls.some((c) => c.url.endsWith("/issue"))).toBe(false);
    await user.clear(within(dialog).getByLabelText(/Quantity/));
    await user.type(within(dialog).getByLabelText(/Quantity/), "1");
    await user.click(within(dialog).getByRole("button", { name: "Issue" }));
    expect((await screen.findByRole("status", { name: "Accessory issued" })).textContent).toContain("Issued 1 Logitech M185 to Asha Rao.");
    expect(calls.find((c) => c.url.endsWith("/issue"))?.body).toEqual({ employeeId: ASHA, quantity: 1, issuedOn: today });
  });

  it("finds the person to issue to by searching the directory (KL-81)", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === `/accessories/${ITEM}` && c.method === "GET") return [200, detail()];
      if (c.url === "/employees")
        return new URLSearchParams(c.search).get("q") === "Zara"
          ? [200, { data: [{ id: "e-zara", employeeCode: "EMP-0909", displayName: "Zara Q" }], page: { limit: 20, nextCursor: null } }]
          : [200, { data: [{ id: ASHA, employeeCode: "EMP-0001", displayName: "Asha Rao" }], page: { limit: 20, nextCursor: null } }];
      if (c.url === `/accessories/${ITEM}/issue`) return [200, detail({ inStock: 2 })];
      return [500];
    });
    const user = userEvent.setup();
    render(<AccessoryPage api={api} itemId={ITEM} canManage today={today} />);
    await user.click(await screen.findByRole("button", { name: "Issue" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Find a person"), "Zara");
    await user.selectOptions(within(dialog).getByLabelText(/^Person/), await within(dialog).findByRole("option", { name: "Zara Q · EMP-0909" }));
    await user.click(within(dialog).getByRole("button", { name: "Issue" }));
    expect((await screen.findByRole("status", { name: "Accessory issued" })).textContent).toContain("to Zara Q.");
    expect(calls.find((c) => c.url.endsWith("/issue"))?.body).toMatchObject({ employeeId: "e-zara" });
    expect(new URLSearchParams(calls.find((c) => c.url === "/employees")!.search).get("status")).toBe("active");
  });

  it("records a loss only with a note, and never as a deduction", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === `/accessories/${ITEM}`) return [200, detail()];
      if (c.url === `/accessory-assignments/${ASSIGN}/return`)
        return [200, detail({ assignments: [held({ returnedOn: today, outcome: "lost", note: "Left in a cab", returnedBy: "IT person" })] })];
      return [500];
    });
    const user = userEvent.setup();
    render(<AccessoryPage api={api} itemId={ITEM} canManage today={today} />);
    await user.click(await screen.findByRole("button", { name: "Record return of 2 from Asha Rao" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/handled by HR case by case/)).toBeTruthy();
    await user.selectOptions(within(dialog).getByLabelText(/What came back/), "lost");
    await user.click(within(dialog).getByRole("button", { name: "Record return" }));
    expect(within(dialog).getByText("Say what happened: loss or damage is recorded with a note.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await user.type(within(dialog).getByLabelText(/What happened/), "Left in a cab");
    await user.click(within(dialog).getByRole("button", { name: "Record return" }));
    expect((await screen.findByRole("status", { name: "Outcome recorded" })).textContent).toContain("Recorded as lost for Asha Rao, with your note.");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ returnedOn: today, outcome: "lost", note: "Left in a cab" });
  });

  it("offers no actions to an asset viewer", async () => {
    const { api } = routedApi((c) => (c.url === `/accessories/${ITEM}` ? [200, detail()] : [500]));
    render(<AccessoryPage api={api} itemId={ITEM} canManage={false} today={today} />);
    await screen.findByRole("table", { name: "Issued to" });
    expect(screen.queryByRole("button", { name: "Issue" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Record the return/ })).toBeNull();
  });
});

describe("AccessorySettingsForm", () => {
  it("shows the categories with their source, adds one and saves with the version", async () => {
    let saved = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/accessory-settings" && c.method === "PUT") {
        saved = true;
        return [200, settings({ source: "Company setting", version: '"2"' })];
      }
      if (c.url === "/accessory-settings") return [200, settings(saved ? { source: "Company setting" } : {})];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<AccessorySettingsForm api={api} canManage />);
    expect(await screen.findByText(/Source: Owner decision 2026-12-16 \(item 16\)/)).toBeTruthy();
    expect(screen.getByText("Provisional")).toBeTruthy();
    expect((screen.getByLabelText("Category 1") as HTMLInputElement).value).toBe("Mouse");
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Add category" }));
    await user.type(screen.getByLabelText("Category 4"), "Keyboard");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status", { name: "Settings saved" })).textContent).toContain("Accessory settings saved");
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.headers.get("If-Match")).toBe('"1"');
    expect(put?.body).toMatchObject({ lowStockLevel: 2, categories: [{ id: MOUSE }, { id: HEADSET }, { id: CHARGER, active: false }, { id: null, name: "Keyboard", active: true }] });
  });

  it("is read-only while an org admin's lock holds", async () => {
    const { api } = routedApi((c) =>
      c.url === "/accessory-settings"
        ? [200, settings()]
        : c.url === "/policy-settings"
          ? [200, area({ lockedBy: "Riya Admin", lockedAt: "2026-12-15T05:00:00Z", reason: "Agreed with IT" })]
          : [500],
    );
    render(<AccessorySettingsForm api={api} canManage />);
    expect((await screen.findByRole("note")).textContent).toContain("Locked by Riya Admin: Agreed with IT");
    expect((screen.getByLabelText("Category 1") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("says when an org admin locked them while saving", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/accessory-settings" && c.method === "PUT")
        return [409, { type: "about:blank", title: "Locked", status: 409, code: "setting_locked" }];
      if (c.url === "/accessory-settings") return [200, settings()];
      if (c.url === "/policy-settings") return [200, area()];
      return [500];
    });
    const user = userEvent.setup();
    render(<AccessorySettingsForm api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("An org admin has locked these settings.");
  });
});

describe("MyAccessories", () => {
  it("lists what the employee holds", async () => {
    const { api } = routedApi((c) =>
      c.url === "/me/accessories"
        ? [200, { data: [{ assignmentId: ASSIGN, item: { id: ITEM, name: "Logitech M185", category: "Mouse" }, quantity: 2, issuedOn: "2026-12-01" }] }]
        : [500],
    );
    const { container } = render(<MyAccessories api={api} />);
    const list = await screen.findByRole("list", { name: "Your accessories" });
    expect(within(list).getByText("Logitech M185")).toBeTruthy();
    expect(within(list).getByText("2 items")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when they hold none", async () => {
    const { api } = routedApi(() => [200, { data: [] }]);
    render(<MyAccessories api={api} />);
    expect(await screen.findByText("No accessories")).toBeTruthy();
  });
});
