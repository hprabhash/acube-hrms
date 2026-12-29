// The kit's filter popover (UX-B-009, UX-E-202, UX-D-036): fields with icons, then values with
// counts, several values per field, a count on the trigger, and Clear.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Layers } from "lucide-react";
import { FilterMenu } from "@/components/app/filter-menu";

const fields = [
  { id: "status", label: "Status", icon: Layers, options: [{ value: "open", label: "Open", count: 4 }, { value: "closed", label: "Closed", count: 2 }] },
  { id: "priority", label: "Priority", options: [{ value: "high", label: "High" }] },
];

describe("FilterMenu", () => {
  it("picks several values of a field and reports them", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<FilterMenu fields={fields} value={{ status: ["open"] }} onChange={onChange} />);
    const trigger = screen.getByRole("button", { name: "Filter, 1 applied" });
    trigger.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: /Status/ });
    await user.keyboard("{ArrowRight}");
    const closed = await screen.findByRole("menuitemcheckbox", { name: /Closed/ });
    expect(screen.getByRole("menuitemcheckbox", { name: /Open/ }).getAttribute("aria-checked")).toBe("true");
    expect(closed.textContent).toContain("2");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenCalledWith({ status: ["open", "closed"] });
  });

  it("clears every filter", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<FilterMenu fields={fields} value={{ status: ["open"], priority: ["high"] }} onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "Filter, 2 applied" }));
    await user.click(await screen.findByRole("menuitem", { name: "Clear filters" }));
    expect(onChange).toHaveBeenCalledWith({});
  });

  it("names the trigger plainly when nothing is applied", () => {
    render(<FilterMenu fields={fields} value={{}} onChange={() => {}} />);
    expect(screen.getByRole("button", { name: "Filter" })).toBeTruthy();
  });
});
