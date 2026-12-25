// Z-37e (KL-145): part of an accessory issue comes back while the rest stays with the person. The
// return dialog asks how many when more than one is held; a part keeps the issue open and is listed
// under it; the last ones close it. Against the fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AccessoryPage } from "./accessories";
import { returnErrors } from "./accessories-client";

const ITEM = "0198a000-0000-7000-8000-00000000f001";
const ASSIGN = "0198a000-0000-7000-8000-00000000f101";
const today = "2026-12-17";

const issue = (over: Record<string, unknown> = {}) => ({
  id: ASSIGN,
  employee: { id: "00000000-0000-7000-8000-0000000000a5", employeeCode: "EMP-0001", displayName: "Asha Rao" },
  quantity: 5,
  held: 5,
  issuedOn: "2026-12-01",
  issuedBy: "IT person",
  returnedOn: null,
  outcome: null,
  note: null,
  returnedBy: null,
  partReturns: [],
  ...over,
});
const detail = (x: ReturnType<typeof issue>) => ({
  id: ITEM,
  name: "USB-C charger",
  category: { id: "0198a000-0000-7000-8000-00000000c003", name: "Charger" },
  inStock: 5,
  issued: x.held,
  lowStock: false,
  notes: null,
  version: '"7"',
  assignments: [x],
});
const part = { quantity: 2, returnedOn: "2026-12-05", outcome: "returned", note: null, returnedBy: "IT person" };

describe("partial accessory returns", () => {
  it("checks how many come back and the date against the last part", () => {
    const f = { returnedOn: today, outcome: "returned" as const, note: "", quantity: "6" };
    expect(returnErrors(f, "2026-12-01", today, 5)).toEqual({ quantity: "They hold 5; record 1 to 5." });
    expect(returnErrors({ ...f, quantity: "0" }, "2026-12-01", today, 5)).toEqual({ quantity: "They hold 5; record 1 to 5." });
    expect(returnErrors({ ...f, quantity: "2", returnedOn: "2026-12-04" }, "2026-12-05", today, 3)).toEqual({
      returnedOn: "The return date is from the issue date, or the last part returned, to today.",
    });
    expect(returnErrors({ ...f, quantity: "2" }, "2026-12-01", today, 5)).toEqual({});
  });

  it("records a part, keeps the rest with the person and lists the part", async () => {
    let after = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === `/accessories/${ITEM}`) return [200, detail(after ? issue({ held: 3, partReturns: [part] }) : issue())];
      if (c.url === `/accessory-assignments/${ASSIGN}/return`) {
        after = true;
        return [200, detail(issue({ held: 3, partReturns: [part] }))];
      }
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<AccessoryPage api={api} itemId={ITEM} canManage today={today} />);
    await user.click(await screen.findByRole("button", { name: "Record return of 5 from Asha Rao" }));
    const dialog = await screen.findByRole("dialog");
    const many = within(dialog).getByLabelText(/How many came back/);
    expect((many as HTMLInputElement).value).toBe("5");
    await user.clear(many);
    await user.type(many, "2");
    await user.clear(within(dialog).getByLabelText(/Return date/));
    await user.type(within(dialog).getByLabelText(/Return date/), "2026-12-05");
    await user.click(within(dialog).getByRole("button", { name: "Record return" }));
    expect((await screen.findByRole("status", { name: "Return recorded" })).textContent).toContain("Recorded 2 back from Asha Rao: back in stock. They still hold 3.");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ returnedOn: "2026-12-05", outcome: "returned", note: null, quantity: 2 });
    const table = screen.getByRole("table", { name: "Issued to" });
    expect(within(table).getByText("3 of 5")).toBeTruthy();
    expect(within(table).getByText(/2 returned on 5 Dec 2026/)).toBeTruthy();
    expect(within(table).getByRole("button", { name: "Record return of 3 from Asha Rao" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("asks no count when one is held, and the last ones close the issue", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === `/accessories/${ITEM}`) return [200, detail(issue({ held: 1, partReturns: [part, { ...part, quantity: 2 }] }))];
      return [500];
    });
    const user = userEvent.setup();
    render(<AccessoryPage api={api} itemId={ITEM} canManage today={today} />);
    await user.click(await screen.findByRole("button", { name: "Record return of 1 from Asha Rao" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByLabelText(/How many came back/)).toBeNull();
    expect(within(dialog).getByText(/1 of 5 still held by Asha Rao/)).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
});
