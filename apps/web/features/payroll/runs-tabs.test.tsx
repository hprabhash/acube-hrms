// The payroll runs page's tabs (IMP-126b): Runs and Settlements, the current one marked.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RunsTabs } from "./runs-tabs";

describe("RunsTabs", () => {
  it("links the runs and the settlements, marking the current tab", () => {
    render(<RunsTabs current="settlements" />);
    const nav = screen.getByRole("navigation", { name: "Payroll runs" });
    const runs = screen.getByRole("link", { name: "Runs" });
    const settlements = screen.getByRole("link", { name: "Settlements" });
    expect(nav.contains(runs)).toBe(true);
    expect(runs.getAttribute("href")).toBe("/payroll");
    expect(runs.getAttribute("aria-current")).toBeNull();
    expect(settlements.getAttribute("href")).toBe("/payroll/settlements");
    expect(settlements.getAttribute("aria-current")).toBe("page");
  });
});
