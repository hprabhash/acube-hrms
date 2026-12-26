// A filtered list that matches nothing (UX-B-049; Employees.dc.html L1184, L1223): "Nothing matches"
// in 600 weight with a 12px muted line, centred where the rows would be, with no icon and no card of
// its own (the first-use EmptyState keeps its card and icon). It is a status, so a search that
// empties the list is announced.
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NoMatch, NoMatchRow } from "@/components/app/kit";

describe("NoMatch", () => {
  it("is a status with the title and the hint, without an icon or a card", () => {
    const { container } = render(<NoMatch title="Nothing matches">Try another search.</NoMatch>);
    const s = screen.getByRole("status");
    expect(within(s).getByText("Nothing matches").className).toMatch(/font-semibold/);
    expect(within(s).getByText("Try another search.").className).toMatch(/text-\[12px\].*text-ac-muted|text-ac-muted.*text-\[12px\]/);
    expect(container.querySelector("svg")).toBeNull();
    expect(s.className).not.toMatch(/shadow|rounded|border/);
    expect(s.className).toMatch(/text-center/);
  });

  it("as a table row spans the columns it is given", () => {
    render(
      <table>
        <tbody>
          <NoMatchRow colSpan={5} title="No one matches">
            Try another name.
          </NoMatchRow>
        </tbody>
      </table>,
    );
    const cell = screen.getByRole("cell");
    expect(cell.getAttribute("colspan")).toBe("5");
    expect(within(cell).getByRole("status").textContent).toBe("No one matchesTry another name.");
  });
});
