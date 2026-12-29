// Z-40a (owner decision D-24 (2), (3); KL-96): the movement report shows voluntary and involuntary
// leavers, each month's attrition and the last 12 months'; the leave report counts the days inside
// the period. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { LeaveResult, MovementResult } from "./reports";

const MOVE = {
  from: "2026-01-01", to: "2026-12-31", opening: 10, closing: 12, joiners: 4, leavers: 2, voluntaryLeavers: 1, involuntaryLeavers: 1, attritionPercent: "18.18",
  rolling12: { from: "2026-01-01", to: "2026-12-31", opening: 10, closing: 12, leavers: 2, voluntaryLeavers: 1, involuntaryLeavers: 1, attritionPercent: "18.18" },
  months: [{ month: "2026-03", opening: 10, closing: 11, joiners: 2, leavers: 1, voluntaryLeavers: 1, involuntaryLeavers: 0, attritionPercent: "9.52" }],
};

describe("joiners and leavers", () => {
  it("splits the leavers and shows the attrition of each month and of the last 12 months", async () => {
    const { container } = render(<MovementResult r={MOVE} />);
    const tile = (k: string) => screen.getByText(k, { selector: "dt" }).nextElementSibling?.textContent;
    expect(tile("Resigned")).toBe("1");
    expect(tile("Other exits")).toBe("1");
    expect(tile("Attrition, 12 months to 31 Dec 2026")).toBe("18.18%");
    expect(screen.getByText(/Resigning is voluntary; every other exit is involuntary/)).toBeTruthy();
    const table = screen.getByRole("table", { name: "Joiners and leavers by month" });
    expect(within(table).getByRole("columnheader", { name: "Resigned" })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: "Attrition" })).toBeTruthy();
    expect(within(table).getByText("9.52%")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("leave by type", () => {
  it("says the days are those inside the period", () => {
    render(<LeaveResult r={{ from: "2026-03-01", to: "2026-03-31", rows: [], crowding: { thresholdPercent: 25, branches: [] } }} />);
    expect(screen.getByText(/counts only its days inside the period/)).toBeTruthy();
  });
});
