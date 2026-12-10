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

  it("are the only colours in the global stylesheet", () => {
    const css = readFileSync(`${process.cwd()}/app/globals.css`, "utf8");
    expect(css.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsl\(|oklch\(/gi)).toBeNull();
  });
});
