// The kit's Sort menu (UX-D-036, UX-B-009): beside FilterMenu, one choice of field and direction.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SortMenu, TableToolbar } from "@/components/app/sort-menu";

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
