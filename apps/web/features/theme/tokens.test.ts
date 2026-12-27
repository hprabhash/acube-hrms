// app/tokens.css must stay a byte-for-byte copy of the approved tokens.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("design tokens", () => {
  it("match the approved candidate r1 variables.css exactly", () => {
    const root = `${process.cwd()}/../..`; // vitest runs in apps/web
    const approved = readFileSync(
      `${root}/docs/reference/design-2026-12-08-candidate/02-design-system/variables.css`,
    );
    const copy = readFileSync(`${process.cwd()}/app/tokens.css`);
    expect(copy.equals(approved)).toBe(true);
  });

  // KL-107: the dark --ac-primary-hover (#4C81C7) gives white text 3.98:1, under WCAG AA. The
  // tokens stay the approved copy, so buttons take their hover from one place that keeps the
  // resting primary (5.2:1) in dark mode.
  it("give primary buttons a hover that keeps AA contrast in dark mode", async () => {
    const { primaryHover } = await import("@/components/app/kit");
    expect(primaryHover).toContain("hover:bg-ac-primary-hover");
    expect(primaryHover).toContain("dark:hover:bg-ac-primary");
    const { execSync } = await import("node:child_process");
    const users = execSync("git grep -l --untracked -e hover:bg-ac-primary-hover -- components features app", { cwd: process.cwd(), encoding: "utf8" })
      .trim()
      .split("\n")
      .filter((f) => !f.endsWith(".test.ts"));
    // The class names live in components/app/classes.ts (a2a5f3ab), which the kit re-exports.
    expect(users).toEqual(["components/app/classes.ts"]);
    // git grep runs in a child process, which can take seconds on a loaded machine.
  }, 30_000);

  it("are the only colours in the global stylesheet", () => {
    const css = readFileSync(`${process.cwd()}/app/globals.css`, "utf8");
    expect(css.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsl\(|oklch\(/gi)).toBeNull();
  });
});
