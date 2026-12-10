import type { Page } from "@playwright/test";

/**
 * Lists visible elements that extend past the viewport sideways. Checking the
 * document's scroll width is not enough: `overflow-x: hidden` on an ancestor
 * clips content without making the page scroll. Elements inside an intentional
 * horizontal scroll container (overflow-x auto or scroll, e.g. a wide table)
 * are allowed.
 */
export async function offscreenElements(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = window.innerWidth;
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
    const out: string[] = [];
    for (const el of document.body.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if (
        r.width === 0 ||
        r.height === 0 ||
        getComputedStyle(el).visibility === "hidden"
      )
        continue;
      if ((r.right > width + 1 || r.left < -1) && !scrolls(el))
        out.push(`${name(el)} [${Math.round(r.left)}, ${Math.round(r.right)}]`);
    }
    return out.slice(0, 10);
  });
}
