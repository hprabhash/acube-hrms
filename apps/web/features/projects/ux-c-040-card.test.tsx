// UX-C-040 (MyProjects.dc.html .pjcard L1031-1060): a "Working on now" card names the project
// manager, draws the person's last eight weeks of hours as a sparkline with its figures in words,
// and has a Details button that opens the project's sheet. The manager and the weeks come with GET
// /me/project-hours; a card whose project has neither is as it was. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyProjects } from "./my-projects";

type Proj = { id: string; code: string; name: string; client: { id: string; code: string; name: string } };
const assignment = (id: string, project: Proj, startDate = "2026-04-01", endDate: string | null = null) => ({
  id, project, employee: { id: "e2", employeeCode: "ATS-000102", displayName: "Divya Natarajan" },
  startDate, endDate, allocationPercent: "50.00", billable: true, roleOnProject: "Developer", version: '"1"',
});
const kaveri = { id: "c1", code: "KAV", name: "Kaveri Retail" };
const orbis = { id: "c2", code: "ORB", name: "Orbis Freight" };
const portal = { id: "p1", code: "NW-PORTAL", name: "Customer portal rebuild", client: kaveri };
const fleet = { id: "p2", code: "BP-TRACK", name: "Fleet tracking app", client: orbis };
const fresh = { id: "p5", code: "NEW", name: "Newly joined work", client: orbis };
const old = { id: "p3", code: "OLD", name: "Old work", client: kaveri };
const weeks = [0, 6, 8, 7.5, 0, 9, 10, 1].map((hours, i) => ({ weekStart: `2026-${i < 2 ? "10" : i < 7 ? "11" : "12"}-${["19", "26", "02", "09", "16", "23", "30", "07"][i]}`, hours }));
const HOURS = { month: "2026-12", data: [
  { project: portal, client: kaveri, totalHours: 326.5, monthHours: 41.5, managerName: "Karthik Raman", weeks },
  // A project with no manager: the weeks only.
  { project: fleet, client: orbis, totalHours: 12, monthHours: 12, weeks: weeks.map((w) => ({ ...w, hours: 0 })) },
  { project: old, client: kaveri, totalHours: 120, monthHours: 0, managerName: "Anitha Joseph", weeks },
] };
const BARE = { month: "2026-12", data: HOURS.data.map(({ project, client, totalHours, monthHours }) => ({ project, client, totalHours, monthHours })) };

function page(hours: () => Reply | Promise<Reply> = () => [200, HOURS]) {
  const fake = routedApi((c) => {
    if (c.url === "/me/assignments")
      // Three current projects (one with no hours logged yet) and a past one.
      return [200, { data: [assignment("a1", portal), assignment("a2", fleet, "2026-06-01"), assignment("a5", fresh, "2026-12-01"), assignment("a3", old, "2025-01-01", "2025-12-31")], page: { limit: 100, nextCursor: null } }];
    if (c.url === "/me/project-hours") return hours();
    return [404];
  });
  return { ...fake, ...render(<MyProjects api={fake.api} today="2026-12-11" />) };
}
const card = async (name: string) => (await screen.findByRole("heading", { level: 3, name })).closest("li") as HTMLElement;
const fact = (c: HTMLElement, term: string) => within(c).queryByText(term)?.closest("div")?.querySelector("dd")?.textContent;

describe("My projects: the project card (UX-C-040)", () => {
  it("names the project manager and draws the last eight weeks, with the figures in words", async () => {
    const { container } = page();
    const c = await card("Customer portal rebuild");
    await within(c).findByText("41.5 h this month");
    expect(fact(c, "Project manager")).toBe("KRKarthik Raman");
    const spark = within(c).getByRole("img", { name: /^Your hours on Customer portal rebuild in the last 8 weeks: / });
    expect(spark.getAttribute("aria-label")).toBe(
      "Your hours on Customer portal rebuild in the last 8 weeks: week of 19 Oct 0 h, week of 26 Oct 6 h, week of 2 Nov 8 h, week of 9 Nov 7.5 h, week of 16 Nov 0 h, week of 23 Nov 9 h, week of 30 Nov 10 h, week of 7 Dec 1 h",
    );
    const bars = Array.from(spark.querySelectorAll<HTMLElement>("[data-bar]"));
    expect(bars).toHaveLength(8);
    // The bars grow with the kit's chart entrance, each as tall as its share of the busiest week.
    for (const b of bars) expect(b.classList.contains("ac-grow-y")).toBe(true);
    expect(bars.map((b) => b.style.height)).toEqual(["0%", "60%", "80%", "75%", "0%", "90%", "100%", "10%"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the weeks without a manager when the project has none, and neither for a project with no hours", async () => {
    page();
    const fleetCard = await card("Fleet tracking app");
    await within(fleetCard).findByText("12 h this month");
    expect(fact(fleetCard, "Project manager")).toBeUndefined();
    // Eight weeks of nothing are still the API's eight weeks.
    const spark = within(fleetCard).getByRole("img", { name: /^Your hours on Fleet tracking app in the last 8 weeks: / });
    expect(spark.getAttribute("aria-label")).toContain("week of 7 Dec 0 h");
    expect(spark.querySelectorAll("[data-bar]")).toHaveLength(8);
    // No hours row for the project: no weeks were sent, so none are drawn.
    const newCard = await card("Newly joined work");
    expect(fact(newCard, "Project manager")).toBeUndefined();
    expect(within(newCard).queryByRole("img")).toBeNull();
    expect(newCard.querySelector("[data-pending]")).toBeNull();
  });

  it("leaves the card as it was when the hours carry no manager and no weeks", async () => {
    page(() => [200, BARE]);
    const c = await card("Customer portal rebuild");
    await within(c).findByText("41.5 h this month");
    expect(within(c).queryByText("Project manager")).toBeNull();
    expect(within(c).queryByRole("img")).toBeNull();
    expect(c.querySelector("[data-pending]")).toBeNull();
    expect(Array.from(c.querySelectorAll("dt")).map((d) => d.textContent)).toEqual(["Role", "Since", "Billing", "Hours logged"]);
    expect(within(c).getByRole("button", { name: "Details for Customer portal rebuild" })).toBeTruthy();
    expect(within(c).getByRole("link", { name: "Log time on Customer portal rebuild" }).getAttribute("href")).toBe("/timesheets");
  });

  it("keeps the place of the manager's line and the sparkline while the hours are on their way", async () => {
    let answer: (r: Reply) => void = () => {};
    const waiting = new Promise<Reply>((resolve) => (answer = resolve));
    page(() => waiting);
    const c = await card("Customer portal rebuild");
    expect(c.querySelectorAll("[data-pending]")).toHaveLength(2);
    expect(within(c).queryByRole("img")).toBeNull();
    expect(within(c).queryByText("Project manager")).toBeNull();
    answer([200, HOURS]);
    expect(await within(c).findByRole("img")).toBeTruthy();
    expect(c.querySelector("[data-pending]")).toBeNull();
  });

  it("opens the project's Details sheet from the card and gives focus back to the card's button", async () => {
    const user = userEvent.setup();
    const { calls } = page();
    const c = await card("Customer portal rebuild");
    await within(c).findByText("41.5 h this month");
    const reads = calls.length;
    const opener = within(c).getByRole("button", { name: "Details for Customer portal rebuild" });
    await user.click(opener);
    const sheet = screen.getByRole("dialog", { name: "Customer portal rebuild" });
    expect(within(sheet).getByText("326.5 h logged")).toBeTruthy();
    expect(within(sheet).getByText("Karthik Raman")).toBeTruthy();
    // Nothing more was read to open it.
    expect(calls).toHaveLength(reads);
    await user.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("opens Details from the card when the hours cannot be read", async () => {
    const user = userEvent.setup();
    page(() => [500, { status: 500, title: "Server error" }]);
    const c = await card("Fleet tracking app");
    await waitFor(() => expect(c.querySelector("[data-pending]")).toBeNull());
    expect(within(c).queryByRole("img")).toBeNull();
    await user.click(within(c).getByRole("button", { name: "Details for Fleet tracking app" }));
    const sheet = screen.getByRole("dialog", { name: "Fleet tracking app" });
    expect(within(sheet).queryByText(/h logged$/)).toBeNull();
  });

  it("still gives focus back to a table row's Details button", async () => {
    const user = userEvent.setup();
    page();
    const table = await screen.findByRole("table", { name: "All my projects" });
    const opener = within(table).getByRole("button", { name: "Details for Old work" });
    await user.click(opener);
    await user.click(within(screen.getByRole("dialog", { name: "Old work" })).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});
