import type { Page } from "@playwright/test";

/**
 * Lists visible elements that extend past the viewport sideways. Checking the
 * document's scroll width is not enough: `overflow-x: hidden` on an ancestor
 * clips content without making the page scroll. Elements inside an intentional
 * horizontal scroll container (overflow-x auto or scroll, e.g. a wide table)
 * are allowed, and so is decorative art that the design bleeds past the edge
 * on purpose: only inside a container marked both `data-bleed` and
 * `aria-hidden="true"` (the signed-out page background, IMP-074). A `data-bleed`
 * container without aria-hidden is reported, so content cannot hide behind it.
 */
export async function offscreenElements(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = window.innerWidth;
    const out: string[] = [];
    for (const b of document.querySelectorAll("[data-bleed]")) {
      if (b.getAttribute("aria-hidden") !== "true") out.push(`[data-bleed] without aria-hidden: ${b.tagName.toLowerCase()}`);
    }
    const decorative = (el: Element) => el.closest('[data-bleed][aria-hidden="true"]') !== null;
    const scrolls = (el: Element | null): boolean => {
      for (
        let a = el?.parentElement ?? null;
        a && a !== document.body;
        a = a.parentElement
      ) {
        const o = getComputedStyle(a).overflowX;
        if (o === "auto" || o === "scroll") return true;
      }
      return false;
    };
    const name = (el: Element) =>
      el.tagName.toLowerCase() +
      (el.id ? `#${el.id}` : "") +
      (el.classList.length ? `.${[...el.classList].join(".")}` : "");
    for (const el of document.body.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if (
        r.width === 0 ||
        r.height === 0 ||
        getComputedStyle(el).visibility === "hidden" ||
        decorative(el)
      )
        continue;
      if ((r.right > width + 1 || r.left < -1) && !scrolls(el))
        out.push(`${name(el)} [${Math.round(r.left)}, ${Math.round(r.right)}]`);
    }
    return out.slice(0, 10);
  });
}
