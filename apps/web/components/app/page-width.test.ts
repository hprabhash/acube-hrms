// UX-B-008: the design runs three pages at the full width of the window (Employees, Organisation
// and Clients L1004: `.ac-page{max-width:none}`); every other page keeps the 1280px column.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const page = (path: string) => readFileSync(resolve(__dirname, "../../app/(app)", path, "page.tsx"), "utf8");

describe("full-width pages", () => {
  it.each(["hr/employees", "organisation/structure", "projects"])("%s runs at the window's width", (path) => {
    const src = page(path);
    expect(src).toContain("<PageMain wide>");
    expect(src).not.toMatch(/<PageMain>/);
  });

  it("keeps the 1280px column elsewhere", () => {
    expect(page("leave")).not.toContain("<PageMain wide>");
  });
});
