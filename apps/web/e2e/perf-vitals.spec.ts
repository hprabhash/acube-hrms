import { expect, test, type Page } from "@playwright/test";
import { signInAs } from "./checks";

// NFR-004 (NFR-04a): Largest Contentful Paint at most 2.5 s, Interaction to Next Paint at most
// 200 ms and Cumulative Layout Shift at most 0.1 on key pages. Measured in the production build
// over the mock API (so server time is not in it; the API's own targets are measured by
// apps/api/internal/perf). INP is approximated by the longest event-timing duration of one
// interaction, as the web-vitals library does for a single interaction. Light theme only: the
// theme does not change layout or loading. Runs on every size.

type Vitals = { lcp: number; cls: number; inp: number; shifts: string[] };

declare global {
  interface Window {
    __vitals: Vitals;
  }
}

async function observe(page: Page) {
  await page.addInitScript(() => {
    const v = { lcp: 0, cls: 0, inp: 0, shifts: [] as string[] };
    // CLS as the web-vitals library defines it: the largest session window of shifts (each less
    // than 1 s after the previous one, the window at most 5 s long), not the sum of all shifts.
    let win = 0, first = 0, last = 0;
    const describe = (n: Node | null) => {
      if (!(n instanceof Element)) return String(n?.nodeName ?? "?");
      const label = n.getAttribute("aria-label") ?? n.textContent?.trim().slice(0, 30) ?? "";
      return `${n.tagName.toLowerCase()}${n.id ? "#" + n.id : ""}[${label}]`;
    };
    window.__vitals = v;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) v.lcp = Math.max(v.lcp, e.startTime);
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => {
      type Shift = PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: { node: Node | null }[] };
      for (const e of l.getEntries() as Shift[]) {
        if (e.hadRecentInput) continue;
        if (win && e.startTime - last < 1000 && e.startTime - first < 5000) win += e.value;
        else {
          win = e.value;
          first = e.startTime;
        }
        last = e.startTime;
        v.cls = Math.max(v.cls, win);
        v.shifts.push(`${Math.round(e.startTime)}ms ${e.value.toFixed(3)} ${(e.sources ?? []).map((x) => describe(x.node)).join(" | ")}`);
      }
    }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) v.inp = Math.max(v.inp, e.duration);
    }).observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  });
}

const PAGES: { name: string; who: string; path: string; ready: (p: Page) => Promise<void>; interact: (p: Page) => Promise<void> }[] = [
  {
    name: "dashboard",
    who: "e2e-employee",
    path: "/",
    ready: (p) => expect(p.getByRole("main").getByRole("link", { name: /Leave balance/ })).toBeVisible({ timeout: 20_000 }),
    interact: (p) => p.getByRole("button", { name: /theme/i }).first().click(),
  },
  {
    name: "directory",
    who: "e2e-admin",
    path: "/hr/employees",
    // The table, or the cards under 720px (UX-B-014): both are named Employees.
    ready: (p) => expect(p.getByRole("main").getByLabel("Employees", { exact: true })).toBeVisible({ timeout: 20_000 }),
    interact: (p) => p.getByRole("main").getByLabel("Search employees").pressSequentially("Mee"),
  },
  {
    name: "team-leave",
    who: "e2e-manager",
    path: "/team/leave",
    ready: (p) => expect(p.getByRole("main").getByRole("region", { name: /^Coming up/ })).toBeVisible({ timeout: 20_000 }),
    interact: (p) => p.getByRole("button", { name: /theme/i }).first().click(),
  },
  {
    name: "my-holidays",
    who: "e2e-admin",
    path: "/holidays?year=2026",
    ready: (p) => expect(p.getByRole("main").getByText("Republic Day").first()).toBeVisible({ timeout: 20_000 }),
    interact: (p) => p.getByRole("button", { name: /theme/i }).first().click(),
  },
];

// A measurement, not a functional check: it needs the machine to itself, so it runs only when
// asked (E2E_VITALS=1, with --workers=1; docs/testing/PERFORMANCE_REPORT.md). In the full suite
// other workers share the CPU and inflate the interaction times.
for (const pg of PAGES)
  test(`web vitals: ${pg.name}`, async ({ page }, info) => {
    test.skip(!process.env.E2E_VITALS, "set E2E_VITALS=1 and run with --workers=1");
    test.skip(info.project.name.endsWith("-dark"), "light theme only");
    test.setTimeout(60_000);
    await signInAs(page, pg.who);
    await observe(page);
    await page.goto(pg.path);
    await pg.ready(page);
    await page.waitForTimeout(500); // let late layout shifts and the last paint land
    await pg.interact(page);
    await page.waitForTimeout(300);
    const v = await page.evaluate(() => window.__vitals);
    test.info().annotations.push({ type: "vitals", description: `${pg.name} ${info.project.name}: LCP ${Math.round(v.lcp)} ms, CLS ${v.cls.toFixed(3)}, INP ${Math.round(v.inp)} ms` });
    console.log(`VITALS ${pg.name} ${info.project.name} lcp=${Math.round(v.lcp)} cls=${v.cls.toFixed(3)} inp=${Math.round(v.inp)}`);
    for (const s of v.shifts) console.log(`SHIFT ${pg.name} ${info.project.name} ${s}`);
    expect.soft(v.lcp, "LCP ms").toBeLessThanOrEqual(2500);
    expect.soft(v.cls, "CLS").toBeLessThanOrEqual(0.1);
    expect.soft(v.inp, "INP ms").toBeLessThanOrEqual(200);
  });
