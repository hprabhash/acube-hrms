// The handbook's markup (D-66), drawn as React elements and text only: headings, lists, notes,
// tables, bold and links (https and the app's own paths only); anything else, raw HTML included,
// is shown as the literal text it is. Fictional text.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ChapterBody, bodyText, parseBody, parseInline, safeHref } from "./handbook-markup";

const draw = (body: string) => render(<ChapterBody body={body} />).container;
const hrefs = (el: HTMLElement) => Array.from(el.querySelectorAll("a")).map((a) => a.getAttribute("href"));

describe("parseBody", () => {
  it("splits a body into the backend's blocks", () => {
    const blocks = parseBody("Intro line one\nline two\n\n## Leave\n- 18 days\n- Carry **5**\n12. Apply\n> Ask HR.\n| Kind | Days |\n|---|:-:|\n| Annual | 18 |\nAfter");
    expect(blocks.map((b) => b.kind)).toEqual(["paragraph", "heading", "bullet", "bullet", "numbered", "note", "table", "paragraph"]);
    expect(blocks[0]).toMatchObject({ text: "Intro line one line two" });
    expect(blocks[4]).toMatchObject({ number: "12", text: "Apply" });
    expect(blocks[6]).toMatchObject({ rows: [["Kind", "Days"], ["Annual", "18"]] });
  });
});

describe("parseInline", () => {
  it("finds bold and safe links, and keeps anything else as text", () => {
    expect(parseInline("A **bold** [site](https://example.com) and [app](/leave) and [bad](javascript:x) **open")).toEqual([
      { text: "A ", bold: false },
      { text: "bold", bold: true },
      { text: " ", bold: false },
      { text: "site", bold: false, href: "https://example.com" },
      { text: " and ", bold: false },
      { text: "app", bold: false, href: "/leave" },
      { text: " and [bad](javascript:x) **open", bold: false },
    ]);
  });

  it("allows only https and the app's own paths", () => {
    expect(safeHref("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(safeHref("/leave")).toBe("/leave");
    for (const bad of ["http://example.com", "javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "vbscript:x", "//evil.example", "/\\evil", "https://", "https://a b", "mailto:hr@x.in", " https://x.in"])
      expect(safeHref(bad), bad).toBeNull();
  });
});

describe("ChapterBody", () => {
  it("draws headings, lists, a numbered list, a note and a table", () => {
    const el = draw("## Annual leave\n- 20 days a year\n- Up to **5** carried over\n1. Apply\n2. Wait\n> Ask HR.\n| Kind | Days |\n|---|---|\n| Annual | 20 |");
    expect(el.querySelector("h4")?.textContent).toBe("Annual leave");
    expect(Array.from(el.querySelectorAll("ul li")).map((li) => li.textContent)).toEqual(["20 days a year", "Up to 5 carried over"]);
    expect(el.querySelector("strong")?.textContent).toBe("5");
    expect(el.querySelector("ol")?.getAttribute("start")).toBe("1");
    expect(el.querySelectorAll("ol li")).toHaveLength(2);
    expect(el.querySelector("[role=note]")?.textContent).toContain("Ask HR.");
    const table = el.querySelector("table")!;
    expect(Array.from(table.querySelectorAll("th")).map((th) => th.textContent)).toEqual(["Kind", "Days"]);
    expect(Array.from(table.querySelectorAll("td")).map((td) => td.textContent)).toEqual(["Annual", "20"]);
  });

  it("opens https links in a new tab without the opener, and the app's paths in place", () => {
    const el = draw("See [the site](https://example.com) or [leave](/leave).");
    const [out, inApp] = Array.from(el.querySelectorAll("a"));
    expect(out!.getAttribute("href")).toBe("https://example.com");
    expect(out!.getAttribute("target")).toBe("_blank");
    expect(out!.getAttribute("rel")).toBe("noopener noreferrer");
    expect(inApp!.getAttribute("href")).toBe("/leave");
    expect(inApp!.getAttribute("target")).toBeNull();
  });

  it("shows any other link as its text", () => {
    const el = draw("[x](javascript:alert(1)) [y](data:text/html,x) [z](http://plain.example) [w](//evil.example)");
    expect(el.querySelectorAll("a")).toHaveLength(0);
    expect(el.textContent).toContain("[x](javascript:alert(1))");
    expect(el.textContent).toContain("[z](http://plain.example)");
  });

  it("never makes a link out of a target hidden behind bold markers", () => {
    for (const body of ["[a](https://ok**[b](javascript:alert(1))", "[a](https://ok**[b](data:text/html,x)", "**[a](https://ok**[b](javascript:alert(1))**"]) {
      const el = draw(body);
      for (const href of hrefs(el)) expect(href, body).toMatch(/^(https:\/\/|\/(?!\/))/);
      expect(hrefs(el).some((h) => /javascript:|data:/i.test(h ?? "") && !h!.startsWith("https://")), body).toBe(false);
    }
  });

  it("shows HTML as literal text", () => {
    const el = draw('Hello <script>alert(1)</script> and <img src=x onerror="alert(1)">');
    expect(el.querySelector("script")).toBeNull();
    expect(el.querySelector("img")).toBeNull();
    expect(el.textContent).toContain("<script>alert(1)</script>");
  });

  it("gives the plain text for searching", () => {
    expect(bodyText("## Leave\n- **20** days\n| a | b |\n[site](https://x.in)")).toBe("Leave 20 days a b site");
  });
});
