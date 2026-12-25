// UX-F-030a: every icon is drawn at the design's line weight, 1.75 (the export's default: 2,069 of
// its icons), not the icon library's 2, so the shell and the module bodies weigh the same. An icon
// that names its own weight keeps it (the export's small heavier marks).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Check, Download } from "lucide-react";
import { IconDefaults } from "@/components/app/icon-defaults";

describe("IconDefaults", () => {
  it("draws an icon without a weight of its own at 1.75", () => {
    const { container } = render(
      <IconDefaults>
        <Download />
      </IconDefaults>,
    );
    expect(container.querySelector("svg")?.getAttribute("stroke-width")).toBe("1.75");
  });

  it("leaves an icon its own weight, and its size and colour as they were", () => {
    const { container } = render(
      <IconDefaults>
        <Check strokeWidth={2.5} className="size-3" />
      </IconDefaults>,
    );
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("stroke-width")).toBe("2.5");
    expect(svg.getAttribute("width")).toBe("24");
    expect(svg.getAttribute("stroke")).toBe("currentColor");
    expect(svg.getAttribute("class")).toContain("size-3");
  });

  it("wraps the whole app, toasts included, in the root layout", () => {
    const layout = readFileSync(resolve(__dirname, "../../app/layout.tsx"), "utf8");
    const open = layout.indexOf("<IconDefaults>");
    const close = layout.indexOf("</IconDefaults>");
    expect(open).toBeGreaterThan(-1);
    expect(layout.slice(open, close)).toContain("{children}");
    expect(layout.slice(open, close)).toContain("<AppToaster />");
  });
});
