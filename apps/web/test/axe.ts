import axe from "axe-core";

/**
 * Runs axe on a rendered container and returns readable violations.
 * Colour contrast needs real layout, so it is checked in Playwright, not jsdom.
 */
export async function axeViolations(container: Element): Promise<string[]> {
  const result = await axe.run(container, {
    rules: { "color-contrast": { enabled: false } },
  });
  return result.violations.map(
    (v) =>
      `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`,
  );
}
