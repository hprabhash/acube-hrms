// The kit's Sort menu (UX-D-036, UX-B-009): beside FilterMenu, one choice of field and direction.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SortMenu, TableToolbar, sortRows } from "@/components/app/sort-menu";

const options = [
  { value: "name", label: "Name" },
  { value: "joined", label: "Date joined" },
];

describe("SortMenu", () => {
  it("names the current sort and picks another field", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SortMenu options={options} value={{ by: "name", dir: "asc" }} onChange={onChange} />);
    const trigger = screen.getByRole("button", { name: "Sort: Name, ascending" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect((await screen.findByRole("menuitemradio", { name: "Name" })).getAttribute("aria-checked")).toBe("true");
    await user.click(screen.getByRole("menuitemradio", { name: "Date joined" }));
    expect(onChange).toHaveBeenCalledWith({ by: "joined", dir: "asc" });
  });

  it("switches the direction", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SortMenu options={options} value={{ by: "name", dir: "asc" }} onChange={onChange} />);
    screen.getByRole("button", { name: /^Sort/ }).focus();
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("menuitemradio", { name: "Descending" }));
    expect(onChange).toHaveBeenCalledWith({ by: "name", dir: "desc" });
  });
});

describe("TableToolbar", () => {
  it("lays out tools on the left and the segment on the right", () => {
    render(<TableToolbar label="Employees tools" tools={<button type="button">Filter</button>} end={<span>All</span>} />);
    const bar = screen.getByRole("toolbar", { name: "Employees tools" });
    expect(bar.textContent).toBe("FilterAll");
  });
});

describe("sortRows (UX-D-036)", () => {
  type R = { id: number; name: string; amount: number | null };
  const rows: R[] = [
    { id: 1, name: "item 10", amount: 5 },
    { id: 2, name: "Item 2", amount: null },
    { id: 3, name: "item 1", amount: 5 },
    { id: 4, name: "Item 3", amount: 2 },
  ];
  const keys = { name: (r: R) => r.name, amount: (r: R) => r.amount };
  const ids = (xs: R[]) => xs.map((x) => x.id);

  it("orders text naturally and ignoring case, both ways", () => {
    expect(ids(sortRows(rows, { by: "name", dir: "asc" }, keys))).toEqual([3, 2, 4, 1]);
    expect(ids(sortRows(rows, { by: "name", dir: "desc" }, keys))).toEqual([1, 4, 2, 3]);
  });

  it("keeps blanks last either way and equal rows in their given order", () => {
    expect(ids(sortRows(rows, { by: "amount", dir: "asc" }, keys))).toEqual([4, 1, 3, 2]);
    expect(ids(sortRows(rows, { by: "amount", dir: "desc" }, keys))).toEqual([1, 3, 4, 2]);
  });

  it("leaves the order as given for a field with no key, and never changes the input", () => {
    expect(ids(sortRows(rows, { by: "api", dir: "desc" }, keys))).toEqual([1, 2, 3, 4]);
    sortRows(rows, { by: "name", dir: "asc" }, keys);
    expect(ids(rows)).toEqual([1, 2, 3, 4]);
  });
});
