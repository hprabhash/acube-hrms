// Organisation › Master data (IMP-145, ORG-006): the side list of lists, an editable list's values
// (add, rename, hide and show, never delete), suggestions, fixed lists read-only with their reason,
// and the read-only help desk routing. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MasterDataPanel } from "./masterdata";

const lists = [
  { key: "employee_statuses", group: "People & HR", name: "Employee statuses", description: "Shown on profiles and used in filters", editable: false, values: 4, hidden: 0, fixedNote: "Set by the system: the employee lifecycle drives probation, notice and exit." },
  { key: "banks", group: "Payroll & banking", name: "Banks", description: "For salary accounts and the bank file", editable: true, values: 2, hidden: 1, fixedNote: null },
  { key: "countries", group: "Travel & immigration", name: "Countries", description: "For passports, visas and client locations", editable: true, values: 0, hidden: 0, fixedNote: null },
  { key: "helpdesk_categories", group: "Help desk", name: "Help desk categories", description: "The queues a ticket goes to", editable: false, values: 4, hidden: 0, fixedNote: "Set by the system." },
];
const routing = [
  { queue: "it", category: "IT", handlers: [{ userId: "u1", name: "Suresh Babu", allBranches: true }] },
  { queue: "hr", category: "HR", handlers: [] },
  { queue: "payroll", category: "Payroll", handlers: [{ userId: "u2", name: "Lakshmi Sundaram", allBranches: false }] },
  { queue: "facilities", category: "Facilities", handlers: [] },
];
const banksList = lists[1]!;
const suggested = { source: "Provisional default (design Organisation.dc.html, sample values)", values: ["HDFC Bank", "Canara Bank"], missing: 1 };

type Value = { id: string | null; code: string | null; label: string; active: boolean; sortOrder: number; usedBy: number | null; version: string | null };

function server(opts: { onWrite?: (c: Call) => Reply | undefined } = {}) {
  let banks: Value[] = [
    { id: "v1", code: null, label: "Canara Bank", active: true, sortOrder: 0, usedBy: null, version: '"1"' },
    { id: "v2", code: null, label: "Old Bank", active: false, sortOrder: 1, usedBy: null, version: '"2"' },
  ];
  return routedApi((c) => {
    const special = opts.onWrite?.(c);
    if (special) return special;
    if (c.method === "GET" && c.url === "/master-lists") return [200, { data: lists, routing }];
    if (c.method === "GET" && c.url === "/master-lists/banks/values")
      return [200, { list: { ...banksList, values: banks.length, hidden: banks.filter((b) => !b.active).length }, data: banks, suggested }];
    if (c.method === "GET" && c.url === "/master-lists/countries/values")
      return [200, { list: lists[2], data: [], suggested: { source: suggested.source, values: ["India"], missing: 1 } }];
    if (c.method === "GET" && c.url === "/master-lists/employee_statuses/values")
      return [200, { list: lists[0], data: [{ id: null, code: "probation", label: "Probation", active: true, sortOrder: 0, usedBy: null, version: null }], suggested: null }];
    if (c.method === "POST" && c.url === "/master-lists/banks/values") {
      const v: Value = { id: `n${banks.length}`, code: null, label: (c.body as { label: string }).label, active: true, sortOrder: banks.length, usedBy: null, version: '"9"' };
      banks = [...banks, v];
      return [201, v];
    }
    if (c.method === "POST" && c.url === "/master-lists/banks/suggested") {
      banks = [...banks, { id: "s1", code: null, label: "HDFC Bank", active: true, sortOrder: 9, usedBy: null, version: '"5"' }];
      return [200, { list: banksList, data: banks, suggested: { ...suggested, missing: 0 } }];
    }
    if (c.method === "PATCH" && c.url.startsWith("/master-values/")) {
      const id = c.url.slice("/master-values/".length);
      banks = banks.map((b) => (b.id === id ? { ...b, ...(c.body as object), version: '"7"' } : b));
      return [200, banks.find((b) => b.id === id)];
    }
    return [500];
  });
}

describe("MasterDataPanel", () => {
  it("lists the lists by group, with counts, and opens the first", async () => {
    const { api } = server();
    const { container } = render(<MasterDataPanel api={api} canManage />);
    const nav = await screen.findByRole("navigation", { name: "Master data" });
    expect(within(nav).getByRole("button", { name: /People & HR/ })).toBeTruthy();
    expect(within(nav).getByRole("button", { name: /Banks.*2 values · 1 hidden/ })).toBeTruthy();
    expect(within(nav).getByRole("button", { name: /Help desk routing/ })).toBeTruthy();
    // The first list is fixed: its values, no controls, and why.
    expect(await screen.findByRole("heading", { name: "Employee statuses" })).toBeTruthy();
    expect(screen.getByText(/the employee lifecycle drives probation/)).toBeTruthy();
    expect(screen.getByRole("cell", { name: "Probation" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add value" })).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("searches the lists by name", async () => {
    const user = userEvent.setup();
    const { api } = server();
    render(<MasterDataPanel api={api} canManage />);
    const nav = await screen.findByRole("navigation", { name: "Master data" });
    await user.type(within(nav).getByRole("searchbox", { name: "Search lists" }), "count");
    expect(within(nav).getByRole("button", { name: /Countries/ })).toBeTruthy();
    expect(within(nav).queryByRole("button", { name: /Banks/ })).toBeNull();
    await user.clear(within(nav).getByRole("searchbox", { name: "Search lists" }));
    await user.type(within(nav).getByRole("searchbox", { name: "Search lists" }), "zzz");
    expect(within(nav).getByText("No lists match")).toBeTruthy();
  });

  it("adds a value, refusing one already in the list before calling the API", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<MasterDataPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: /Banks/ }));
    const table = await screen.findByRole("table", { name: "Banks values" });
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    const input = screen.getByRole("textbox", { name: "New value" });
    const add = screen.getByRole("button", { name: "Add value" });
    expect((add as HTMLButtonElement).disabled).toBe(true);
    await user.type(input, "old bank");
    await user.click(add);
    expect(await screen.findByText("Old Bank is already in the list.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await user.clear(input);
    await user.type(input, "  Axis Bank {Enter}");
    expect(await within(table).findByRole("cell", { name: "Axis Bank" })).toBeTruthy();
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ label: "Axis Bank" });
    expect(post.headers.get("Idempotency-Key")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/Axis Bank added/);
  });

  it("hides and shows a value with its switch, saying what that means", async () => {
    const user = userEvent.setup();
    const { api, calls } = server();
    render(<MasterDataPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: /Banks/ }));
    const sw = await screen.findByRole("switch", { name: "Canara Bank active" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await user.click(sw);
    expect((await screen.findByRole("switch", { name: "Canara Bank active" })).getAttribute("aria-checked")).toBe("false");
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toBe("/master-values/v1");
    expect(patch.body).toEqual({ active: false });
    expect(patch.headers.get("If-Match")).toBe('"1"');
    expect(screen.getByRole("status").textContent).toMatch(/Canara Bank hidden\. Existing records keep it; new ones can't use it\./);
    expect(screen.getByText("Values are never deleted; hide a value to stop new use.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull();
  });

  it("renames a value in a dialog, refusing a taken name and explaining a stale version", async () => {
    const user = userEvent.setup();
    let stale = true;
    const { api, calls } = server({
      onWrite: (c) => {
        if (c.method === "PATCH" && stale) {
          stale = false;
          return [412, { type: "/problems/precondition-failed", title: "Stale", status: 412, code: "stale_version" }];
        }
        // The latest version of the value, which the dialog fetches after a stale answer (Codex, IMP-145).
        if (c.method === "GET" && c.url === "/master-values/v1")
          return [200, { list: banksList, value: { id: "v1", code: null, label: "Canara Bank", active: true, sortOrder: 0, usedBy: null, version: '"8"' }, history: [] }];
        return undefined;
      },
    });
    render(<MasterDataPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: /Banks/ }));
    await user.click(await screen.findByRole("button", { name: "Rename Canara Bank" }));
    const dialog = screen.getByRole("dialog", { name: "Rename Canara Bank" });
    const field = within(dialog).getByRole("textbox", { name: "Value" });
    await user.clear(field);
    await user.type(field, "OLD BANK");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Old Bank is already in the list.")).toBeTruthy();
    await user.clear(field);
    await user.type(field, "Canara Bank Ltd");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText(/changed since you opened it/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("cell", { name: "Canara Bank Ltd" })).toBeTruthy();
    expect(calls.filter((c) => c.method === "PATCH").at(-1)!.body).toEqual({ label: "Canara Bank Ltd" });
    // The second save carries the latest version, not the one the dialog opened with.
    expect(calls.filter((c) => c.method === "PATCH").at(-1)!.headers.get("If-Match")).toBe('"8"');
  });

  it("adds the suggested values when asked, naming their source", async () => {
    const user = userEvent.setup();
    const { api } = server();
    render(<MasterDataPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: /Banks/ }));
    expect(await screen.findByText(/Provisional default \(design Organisation\.dc\.html, sample values\)/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add 1 suggested value" }));
    expect(await screen.findByRole("cell", { name: "HDFC Bank" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /suggested value/ })).toBeNull();
  });

  it("shows an empty list with its suggestions", async () => {
    const user = userEvent.setup();
    const { api } = server();
    render(<MasterDataPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: /Countries/ }));
    // The side list says "No values yet" too; the card is the region named after the list.
    expect(await within(await screen.findByRole("region", { name: "Countries" })).findByText("No values yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add 1 suggested value" })).toBeTruthy();
  });

  it("is read-only without the manage permission", async () => {
    const user = userEvent.setup();
    const { api } = server();
    render(<MasterDataPanel api={api} canManage={false} />);
    await user.click(await screen.findByRole("button", { name: /Banks/ }));
    const table = await screen.findByRole("table", { name: "Banks values" });
    expect(within(table).getByText("Hidden")).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: /Rename/ })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "New value" })).toBeNull();
    expect(screen.queryByRole("button", { name: /suggested/ })).toBeNull();
  });

  it("shows the help desk routing read-only, with each queue's handlers", async () => {
    const user = userEvent.setup();
    const { api } = server();
    const { container } = render(<MasterDataPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: /Help desk routing/ }));
    const table = await screen.findByRole("table", { name: "Help desk routing" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(5);
    expect(within(rows[1]!).getByText("Suresh Babu")).toBeTruthy();
    expect(within(rows[2]!).getByText("No one handles this queue yet")).toBeTruthy();
    expect(within(rows[3]!).getByText(/Lakshmi Sundaram \(some branches\)/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Manage in Roles" }).getAttribute("href")).toBe("/admin/users");
    expect(screen.queryByRole("button", { name: /Edit/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("offers Try again when the lists fail to load", async () => {
    const user = userEvent.setup();
    let fail = true;
    const { api } = server({
      onWrite: (c) => {
        if (c.url === "/master-lists" && fail) {
          fail = false;
          return [500];
        }
        return undefined;
      },
    });
    render(<MasterDataPanel api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("navigation", { name: "Master data" })).toBeTruthy();
  });
});
