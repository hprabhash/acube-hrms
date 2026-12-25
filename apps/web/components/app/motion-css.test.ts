// The chart entrances of the export (Payslips.dc.html L263-266: .cbar and .cbarv) as kit utilities.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "../../app/motion.css"), "utf8");
const rule = (selector: string) => css.match(new RegExp(`${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

describe("chart entrances", () => {
  it("grows a vertical bar from its foot", () => {
    expect(rule(".ac-grow-y")).toContain("transform-origin: bottom");
    expect(rule(".ac-grow-y")).toContain("ac-grow-y");
    expect(css).toMatch(/@keyframes ac-grow-y\s*\{\s*from\s*\{\s*transform:\s*scaleY\(0\)/);
  });

  it("grows a horizontal bar from its start", () => {
    expect(rule(".ac-grow-x")).toContain("transform-origin: left");
    expect(css).toMatch(/@keyframes ac-grow-x\s*\{\s*from\s*\{\s*transform:\s*scaleX\(0\)/);
  });

  it("uses the entrance easing and fills backwards, so a bar is never seen full before it grows", () => {
    expect(rule(".ac-grow-y")).toMatch(/var\(--ease-enter\)\s+both/);
    expect(rule(".ac-grow-x")).toMatch(/var\(--ease-enter\)\s+both/);
  });
});

describe("a tab whose panel is loading", () => {
  it("shows its sweep on a tab that is not the current one (review finding)", () => {
    // The tab's underline is hidden with Tailwind's scale utility, which sets the `scale`
    // property; `transform` alone does not undo it.
    expect(rule(".ac-tab-loading::after")).toMatch(/scale:\s*1 1/);
  });
});
