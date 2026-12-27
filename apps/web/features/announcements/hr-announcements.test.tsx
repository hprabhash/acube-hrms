// HR's announcements (HR-013; IMP-116; Announcements.dc.html): the header and KPIs, a card per
// post with Pin/Unpin and Archive (Undo restores), the "New announcement" drawer with the
// project's additions (departments, drafts, a schedule time, edit, publish from the card) and
// the status segment. Against the fake API.
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { Post } from "./announcements-client";
import { HrAnnouncements } from "./hr-announcements";

const TZ = "Asia/Kolkata";
const NOW = new Date("2026-12-15T06:00:00Z");

const P = (over: Partial<Post>): Post => ({
  id: "p1",
  title: "2027 holiday calendar is out",
  body: "Each branch has its own list.",
  audience: { kind: "all", id: null, name: null },
  pinned: true,
  icon: "megaphone",
  emailRequested: false,
  status: "published",
  publishAt: null,
  publishedAt: "2026-12-15T04:30:00Z",
  archivedAt: null,
  reads: 142,
  audienceSize: 228,
  updatedAt: "2026-12-15T04:30:00Z",
  version: '"1"',
  ...over,
});

const POSTS: Post[] = [
  P({}),
  P({ id: "p2", title: "Investment proofs due 15 January", pinned: true, publishedAt: "2026-12-01T05:00:00Z", reads: 188, emailRequested: true }),
  P({ id: "p3", title: "Power maintenance, Coimbatore office", pinned: false, status: "scheduled", publishedAt: null, publishAt: "2026-12-18T11:30:00Z", reads: 0, audience: { kind: "branch", id: "b2", name: "Coimbatore" } }),
  P({ id: "p4", title: "New team seats available", pinned: false, status: "draft", publishedAt: null, reads: 0, audience: { kind: "department", id: "d1", name: "Engineering" }, version: '"3"' }),
];
const ARCHIVED = [P({ id: "p5", title: "Deepavali potluck", pinned: false, status: "archived", archivedAt: "2026-12-10T05:00:00Z", reads: 20 })];
const KPIS: { publishedLast30Days: number; scheduled: number; drafts: number; readRate: number | null } = { publishedLast30Days: 2, scheduled: 1, drafts: 1, readRate: 78 };
const BRANCHES = [
  { id: "b1", code: "CHN", name: "Chennai HQ", city: null, state: null, status: "active", version: '"1"' },
  { id: "b2", code: "CBE", name: "Coimbatore", city: null, state: null, status: "active", version: '"1"' },
  { id: "b9", code: "OLD", name: "Closed branch", city: null, state: null, status: "inactive", version: '"1"' },
];
const DEPARTMENTS = [
  { id: "d1", name: "Engineering", parentDepartmentId: null, status: "active", version: '"1"' },
  { id: "d2", name: "Finance", parentDepartmentId: null, status: "active", version: '"1"' },
];

function fake(over: (c: Call) => Reply | undefined = () => undefined, list: { kpis: typeof KPIS; data: Post[] } = { kpis: KPIS, data: POSTS }) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/hr/announcements" && c.method === "GET")
      return [200, c.search.includes("status=archived") ? { kpis: KPIS, data: ARCHIVED } : list];
    if (c.url === "/branches") return [200, { data: BRANCHES }];
    if (c.url === "/departments") return [200, { data: DEPARTMENTS }];
    return [404, { status: 404, title: "Not found" }];
  });
}

const show = (api: ReturnType<typeof fake>["api"]) => render(<HrAnnouncements api={api} timeZone={TZ} now={NOW} />);
const card = (title: string) => screen.getByRole("article", { name: title });

describe("HrAnnouncements", () => {
  it("draws the header, the KPIs and a card per post (L1028-1050)", async () => {
    const { container } = show(fake().api);
    expect(screen.getByRole("heading", { level: 1, name: "Announcements" })).toBeTruthy();
    expect(screen.getByText("Notices for everyone or specific branches. They appear on the dashboard, and publishing one now also notifies its readers.")).toBeTruthy();
    expect(await screen.findByRole("article", { name: "2027 holiday calendar is out" })).toBeTruthy();
    const kpis = screen.getByRole("region", { name: "Announcements at a glance" });
    for (const [label, value, sub] of [
      ["Published", "2", "Last 30 days"],
      ["Scheduled", "1", "Goes out automatically"],
      ["Average read rate", "78%", "Within 48 hours"],
      ["Drafts", "1", "Not visible yet"],
    ]) {
      const k = within(kpis).getByText(label!).parentElement!;
      expect(within(k).getByText(value!)).toBeTruthy();
      expect(within(k).getByText(sub!)).toBeTruthy();
    }
    const first = card("2027 holiday calendar is out");
    expect(within(first).getByText("Pinned")).toBeTruthy();
    expect(within(first).getByText("Published")).toBeTruthy();
    expect(within(first).getByText("All branches")).toBeTruthy();
    expect(within(first).getByText("Published today")).toBeTruthy();
    expect(within(first).getByText("142 of 228 read")).toBeTruthy();
    expect(within(first).getByRole("button", { name: "Unpin 2027 holiday calendar is out" })).toBeTruthy();
    expect(within(first).getByRole("button", { name: "Archive 2027 holiday calendar is out" })).toBeTruthy();
    expect(within(first).queryByRole("button", { name: /^Edit/ })).toBeNull();
    expect(within(card("Investment proofs due 15 January")).getByText("Email requested")).toBeTruthy();
    const scheduled = card("Power maintenance, Coimbatore office");
    expect(within(scheduled).getByText("Scheduled")).toBeTruthy();
    expect(within(scheduled).getByText("Coimbatore")).toBeTruthy();
    expect(within(scheduled).getByText("Scheduled for 18 Dec, 17:00")).toBeTruthy();
    expect(within(scheduled).getByText("No reads yet")).toBeTruthy();
    expect(within(scheduled).getByRole("button", { name: "Pin Power maintenance, Coimbatore office" })).toBeTruthy();
    expect(within(scheduled).getByRole("button", { name: "Edit Power maintenance, Coimbatore office" })).toBeTruthy();
    expect(within(scheduled).getByRole("button", { name: "Publish now: Power maintenance, Coimbatore office" })).toBeTruthy();
    const draft = card("New team seats available");
    // The status badge and the "when" words both say Draft (L1961).
    expect(within(draft).getAllByText("Draft")).toHaveLength(2);
    expect(within(draft).getByText("Engineering")).toBeTruthy();
    // Pinned posts come first, as the API orders them; the page keeps that order.
    expect(screen.getAllByRole("article").map((a) => a.getAttribute("aria-label") ?? a.querySelector("h2")?.textContent)).toEqual(POSTS.map((p) => p.title));
    expect(await axeViolations(container)).toEqual([]);
  });

  // UX-E-213 (Announcements.dc.html L1039, CSS L822, L842-843): four cards of their own, 14px
  // apart, in four columns, two at 1100px and one at 720px; the figure is 22px/700.
  it("draws each KPI as its own card", async () => {
    show(fake().api);
    const kpis = await screen.findByRole("region", { name: "Announcements at a glance" });
    expect(kpis.className).toContain("gap-3.5");
    expect(kpis.className).toContain("grid-cols-4");
    expect(kpis.className).toContain("max-[1100px]:grid-cols-2");
    expect(kpis.className).toContain("max-[720px]:grid-cols-1");
    // The strip is not one card: each figure has its own border, surface and shadow.
    expect(kpis.className).not.toContain("bg-ac-card");
    const cards = Array.from(kpis.children) as HTMLElement[];
    expect(cards.map((c) => c.firstElementChild!.textContent)).toEqual(["Published", "Scheduled", "Average read rate", "Drafts"]);
    for (const c of cards) {
      expect(c.className).toContain("rounded-[10px]");
      expect(c.className).toContain("border-ac-border");
      expect(c.className).toContain("bg-ac-card");
      expect(c.className).toContain("shadow-(--ac-shadow)");
    }
    const value = within(cards[2]!).getByText("78%");
    expect(value.className).toContain("text-[22px]");
    expect(value.className).toContain("font-bold");
    // The read rate's line is the design's success colour.
    expect(within(cards[2]!).getByText("Within 48 hours").className).toContain("text-ac-success");
    expect(within(cards[0]!).getByText("Last 30 days").className).toContain("text-ac-muted");
  });

  it("shows a dash for the read rate when no post is old enough", async () => {
    show(fake(undefined, { kpis: { ...KPIS, readRate: null }, data: POSTS }).api);
    const kpis = await screen.findByRole("region", { name: "Announcements at a glance" });
    expect(within(within(kpis).getByText("Average read rate").parentElement!).getByText("—")).toBeTruthy();
  });

  it("loads, fails with a retry, and says when there is nothing yet", async () => {
    let fail = true;
    const { api } = fake((c) => (c.url === "/hr/announcements" && fail ? [500, { status: 500 }] : undefined));
    show(api);
    expect(screen.getByRole("status", { name: "Loading announcements" })).toBeTruthy();
    expect(await screen.findByText(/announcements could not be loaded/i)).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("article", { name: "2027 holiday calendar is out" })).toBeTruthy();
    show(fake(undefined, { kpis: { publishedLast30Days: 0, scheduled: 0, drafts: 0, readRate: null }, data: [] }).api);
    expect(await screen.findByText("No announcements yet")).toBeTruthy();
  });

  it("filters by status with the segment, and restores an archived post (project addition)", async () => {
    const { api, calls } = fake((c) => (c.url === "/hr/announcements/p5/restore" ? [200, { ...ARCHIVED[0], status: "published" }] : undefined));
    show(api);
    await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    const seg = screen.getByRole("radiogroup", { name: "Status" });
    expect(within(seg).getAllByRole("radio").map((r) => r.textContent)).toEqual(["All", "Published", "Scheduled", "Drafts", "Archived"]);
    expect(within(seg).getByRole("radio", { name: "All" }).getAttribute("aria-checked")).toBe("true");
    await userEvent.click(within(seg).getByRole("radio", { name: "Archived" }));
    const archived = await screen.findByRole("article", { name: "Deepavali potluck" });
    expect(calls.some((c) => c.url === "/hr/announcements" && c.search === "?status=archived")).toBe(true);
    expect(within(archived).getByText("Archived 10 Dec 2026")).toBeTruthy();
    expect(within(archived).queryByRole("button", { name: /^Pin/ })).toBeNull();
    await userEvent.click(within(archived).getByRole("button", { name: "Restore Deepavali potluck" }));
    expect(await screen.findByText("Restored")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST" && c.url === "/hr/announcements/p5/restore")).toBe(true);
  });

  it("pins and unpins in place, without a toast (L1972)", async () => {
    const { api, calls } = fake((c) => (c.url === "/hr/announcements/p3/pin" ? [200, { ...POSTS[2], pinned: true }] : undefined));
    show(api);
    const scheduled = await screen.findByRole("article", { name: "Power maintenance, Coimbatore office" });
    await userEvent.click(within(scheduled).getByRole("button", { name: "Pin Power maintenance, Coimbatore office" }));
    expect(await within(scheduled).findByRole("button", { name: "Unpin Power maintenance, Coimbatore office" })).toBeTruthy();
    expect(within(scheduled).getByText("Pinned")).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST").map((c) => c.url)).toEqual(["/hr/announcements/p3/pin"]);
    expect(screen.queryByRole("status", { name: /pinned/i })).toBeNull();
  });

  it("archives with an Undo that restores the post (L1972)", async () => {
    let archived = false;
    const { api, calls } = fake((c) => {
      if (c.url === "/hr/announcements/p1/archive") return (archived = true), [200, { ...POSTS[0], status: "archived" }];
      if (c.url === "/hr/announcements/p1/restore") return (archived = false), [200, POSTS[0]];
      if (c.url === "/hr/announcements" && c.method === "GET" && !c.search) return [200, { kpis: KPIS, data: archived ? POSTS.slice(1) : POSTS }];
      return undefined;
    });
    show(api);
    const first = await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    await userEvent.click(within(first).getByRole("button", { name: "Archive 2027 holiday calendar is out" }));
    const flash = await screen.findByRole("status", { name: "Archived" });
    expect(within(flash).getByText("2027 holiday calendar is out")).toBeTruthy();
    await screen.findByRole("article", { name: "Investment proofs due 15 January" });
    expect(screen.queryByRole("article", { name: "2027 holiday calendar is out" })).toBeNull();
    // The outcome is a toast (D-68) with Undo; toasts are reached with Alt+T, so focus stays put.
    const undo = within(flash).getByRole("button", { name: "Undo" });
    await userEvent.click(undo);
    expect(await screen.findByRole("status", { name: "Restored" })).toBeTruthy();
    expect(await screen.findByRole("article", { name: "2027 holiday calendar is out" })).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST").map((c) => c.url)).toEqual(["/hr/announcements/p1/archive", "/hr/announcements/p1/restore"]);
  });

  it("publishes a draft from its card", async () => {
    const { api, calls } = fake((c) => (c.url === "/hr/announcements/p4/publish" ? [200, { ...POSTS[3], status: "published", publishedAt: NOW.toISOString() }] : undefined));
    show(api);
    const draft = await screen.findByRole("article", { name: "New team seats available" });
    await userEvent.click(within(draft).getByRole("button", { name: "Publish now: New team seats available" }));
    expect(await screen.findByRole("status", { name: "Announcement published" })).toBeTruthy();
    expect(screen.getByText("Visible to Engineering.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST" && c.url === "/hr/announcements/p4/publish")).toBe(true);
  });

  it("says why an action was refused", async () => {
    show(fake((c) => (c.url === "/hr/announcements/p1/archive" ? [409, { status: 409, code: "archived" }] : undefined)).api);
    const first = await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    await userEvent.click(within(first).getByRole("button", { name: "Archive 2027 holiday calendar is out" }));
    expect((await screen.findByRole("alert", { name: "Couldn't update the announcement" })).textContent).toMatch(/changed since/i);
  });
});

describe("the New announcement drawer", () => {
  it("opens with the design's presets and checks the required fields (L1857, L1968, L1973)", async () => {
    const { container } = show(fake().api);
    await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    await userEvent.click(screen.getByRole("button", { name: "New announcement" }));
    const form = screen.getByRole("dialog", { name: "New announcement" });
    expect(within(form).getByText("Shows on the dashboard. Publishing now also sends a notification.")).toBeTruthy();
    expect(within(form).getByText("Pinned posts stay at the top of everyone's dashboard.")).toBeTruthy();
    const who = within(form).getByRole("radiogroup", { name: "Who should see it" });
    // Active branches only, from the organisation's list, then a department (HR-013).
    expect(await within(who).findByRole("radio", { name: "Chennai HQ" })).toBeTruthy();
    expect(within(who).getAllByRole("radio").map((r) => r.textContent)).toEqual(["All branches", "Chennai HQ", "Coimbatore", "A department"]);
    expect(within(who).getByRole("radio", { name: "All branches" }).getAttribute("aria-checked")).toBe("true");
    const when = within(form).getByRole("radiogroup", { name: "When" });
    expect(within(when).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Publish now", "Schedule", "Save as draft"]);
    expect(within(when).getByRole("radio", { name: "Publish now" }).getAttribute("aria-checked")).toBe("true");
    expect(within(form).getByRole("switch", { name: "Pin to the top" }).getAttribute("aria-checked")).toBe("false");
    expect(within(form).getByRole("switch", { name: "Also send by email" }).getAttribute("aria-checked")).toBe("false");
    expect(within(form).getByRole("switch", { name: "Also send by email" }).getAttribute("aria-describedby")).toBeTruthy();
    expect(within(form).getByText("With the notification, where email delivery is set up.")).toBeTruthy();
    await userEvent.click(within(form).getByRole("button", { name: "Publish" }));
    expect(within(form).getByText("Title is required.")).toBeTruthy();
    expect(within(form).getByText("Message is required.")).toBeTruthy();
    // The candidate wins on accessibility: both fields say they are invalid and name their error.
    const title = within(form).getByLabelText(/^Title/);
    const message = within(form).getByLabelText(/^Message/);
    expect(title.getAttribute("aria-invalid")).toBe("true");
    expect(message.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(message.getAttribute("aria-describedby")!)?.textContent).toBe("Message is required.");
    expect(await axeViolations(container.ownerDocument.body)).toEqual([]);
  });

  it("schedules for a company time, and the submit button follows the choice", async () => {
    const { api, calls } = fake((c) => (c.url === "/hr/announcements" && c.method === "POST" ? [201, { ...POSTS[2], id: "p9" }] : undefined));
    show(api);
    await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    await userEvent.click(screen.getByRole("button", { name: "New announcement" }));
    const form = screen.getByRole("dialog", { name: "New announcement" });
    await userEvent.type(within(form).getByLabelText(/^Title/), "Power maintenance");
    await userEvent.type(within(form).getByLabelText(/^Message/), "Backup power on Saturday.");
    await userEvent.click(await within(form).findByRole("radio", { name: "Coimbatore" }));
    expect(within(form).queryByLabelText(/^Date and time/)).toBeNull();
    await userEvent.click(within(form).getByRole("radio", { name: "Schedule" }));
    const at = within(form).getByLabelText(/^Date and time/);
    expect(within(form).getByText("Company time (Asia/Kolkata).")).toBeTruthy();
    await userEvent.click(within(form).getByRole("button", { name: "Schedule" }));
    expect(within(form).getByText("Choose a date and time.")).toBeTruthy();
    fireEvent.change(at, { target: { value: "2026-12-18T17:00" } });
    await userEvent.click(within(form).getByRole("switch", { name: "Pin to the top" }));
    await userEvent.click(within(form).getByRole("button", { name: "Schedule" }));
    expect(await screen.findByRole("status", { name: "Announcement scheduled" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    const sent = calls.find((c) => c.method === "POST" && c.url === "/hr/announcements")!;
    expect(sent.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);
    expect(sent.body).toEqual({
      title: "Power maintenance",
      body: "Backup power on Saturday.",
      audience: { kind: "branch", id: "b2" },
      pinned: true,
      emailRequested: false,
      icon: "megaphone",
      when: "schedule",
      publishAt: "2026-12-18T11:30:00.000Z",
    });
  });

  it("writes to a department, or saves a draft", async () => {
    const { api, calls } = fake((c) => (c.url === "/hr/announcements" && c.method === "POST" ? [201, POSTS[3]] : undefined));
    show(api);
    await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    await userEvent.click(screen.getByRole("button", { name: "New announcement" }));
    const form = screen.getByRole("dialog", { name: "New announcement" });
    await userEvent.type(within(form).getByLabelText(/^Title/), "All-hands");
    await userEvent.type(within(form).getByLabelText(/^Message/), "Agenda to follow.");
    await userEvent.click(await within(form).findByRole("radio", { name: "A department" }));
    await userEvent.click(within(form).getByRole("radio", { name: "Save as draft" }));
    await userEvent.click(within(form).getByRole("button", { name: "Save draft" }));
    expect(within(form).getByText("Choose a department.")).toBeTruthy();
    await userEvent.selectOptions(within(form).getByLabelText(/^Department/), "Engineering");
    await userEvent.click(within(form).getByRole("button", { name: "Save draft" }));
    expect(await screen.findByRole("status", { name: "Draft saved" })).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({ audience: { kind: "department", id: "d1" }, when: "draft" });
  });

  it("works the radio groups with the keyboard: one tab stop, arrows move and select", async () => {
    show(fake().api);
    await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    const seg = screen.getByRole("radiogroup", { name: "Status" });
    expect(within(seg).getAllByRole("radio").map((r) => r.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    await userEvent.click(screen.getByRole("button", { name: "New announcement" }));
    const form = screen.getByRole("dialog", { name: "New announcement" });
    const when = within(form).getByRole("radiogroup", { name: "When" });
    const now = within(when).getByRole("radio", { name: "Publish now" });
    expect(within(when).getAllByRole("radio").map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    now.focus();
    await userEvent.keyboard("{ArrowRight}");
    const schedule = within(when).getByRole("radio", { name: "Schedule" });
    expect(document.activeElement).toBe(schedule);
    expect(schedule.getAttribute("aria-checked")).toBe("true");
    expect(within(form).getByLabelText(/^Date and time/)).toBeTruthy();
    await userEvent.keyboard("{End}");
    expect(within(when).getByRole("radio", { name: "Save as draft" }).getAttribute("aria-checked")).toBe("true");
    expect(within(form).getByRole("button", { name: "Save draft" })).toBeTruthy();
    const who = within(form).getByRole("radiogroup", { name: "Who should see it" });
    await within(who).findByRole("radio", { name: "Chennai HQ" });
    within(who).getByRole("radio", { name: "All branches" }).focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(within(who).getByRole("radio", { name: "A department" }).getAttribute("aria-checked")).toBe("true");
    expect(within(form).getByLabelText(/^Department/)).toBeTruthy();
  });

  it("moves focus to the first invalid field when the form is refused", async () => {
    show(fake().api);
    await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    await userEvent.click(screen.getByRole("button", { name: "New announcement" }));
    const form = screen.getByRole("dialog", { name: "New announcement" });
    await userEvent.click(within(form).getByRole("button", { name: "Publish" }));
    expect(document.activeElement).toBe(within(form).getByLabelText(/^Title/));
    await userEvent.type(within(form).getByLabelText(/^Title/), "Hello");
    await userEvent.click(within(form).getByRole("radio", { name: "Schedule" }));
    await userEvent.click(within(form).getByRole("button", { name: "Schedule" }));
    expect(document.activeElement).toBe(within(form).getByLabelText(/^Message/));
    await userEvent.type(within(form).getByLabelText(/^Message/), "World");
    await userEvent.click(within(form).getByRole("button", { name: "Schedule" }));
    expect(document.activeElement).toBe(within(form).getByLabelText(/^Date and time/));
  });

  it("moves focus to the field the API refused", async () => {
    show(fake((c) => (c.url === "/hr/announcements" && c.method === "POST" ? [422, { status: 422, errors: [{ pointer: "/audience/id", code: "not_found" }] }] : undefined)).api);
    await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    await userEvent.click(screen.getByRole("button", { name: "New announcement" }));
    const form = screen.getByRole("dialog", { name: "New announcement" });
    const coimbatore = await within(form).findByRole("radio", { name: "Coimbatore" });
    await userEvent.type(within(form).getByLabelText(/^Title/), "Hello");
    await userEvent.type(within(form).getByLabelText(/^Message/), "World");
    await userEvent.click(coimbatore);
    await userEvent.click(within(form).getByRole("button", { name: "Publish" }));
    await within(form).findByText("Choose an active branch or department.");
    expect(within(form).getByRole("radiogroup", { name: "Who should see it" }).getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(coimbatore);
  });

  it("places the API's refusals on the fields", async () => {
    show(fake((c) => (c.url === "/hr/announcements" && c.method === "POST" ? [422, { status: 422, errors: [{ pointer: "/audience/id", code: "not_found" }] }] : undefined)).api);
    await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    await userEvent.click(screen.getByRole("button", { name: "New announcement" }));
    const form = screen.getByRole("dialog", { name: "New announcement" });
    await userEvent.type(within(form).getByLabelText(/^Title/), "Hello");
    await userEvent.type(within(form).getByLabelText(/^Message/), "World");
    await userEvent.click(within(form).getByRole("button", { name: "Publish" }));
    expect(await within(form).findByText("Choose an active branch or department.")).toBeTruthy();
  });

  it("offers everyone only when the organisation's lists cannot be read", async () => {
    show(fake((c) => (c.url === "/branches" || c.url === "/departments" ? [403, { status: 403 }] : undefined)).api);
    await screen.findByRole("article", { name: "2027 holiday calendar is out" });
    await userEvent.click(screen.getByRole("button", { name: "New announcement" }));
    const form = screen.getByRole("dialog", { name: "New announcement" });
    expect(await within(form).findByText(/branches and departments could not be read/i)).toBeTruthy();
    expect(within(within(form).getByRole("radiogroup", { name: "Who should see it" })).getAllByRole("radio").map((r) => r.textContent)).toEqual(["All branches"]);
  });

  it("edits a draft with its version, and says when it went out meanwhile", async () => {
    let refuse = false;
    const { api, calls } = fake((c) =>
      c.method === "PUT" && c.url === "/hr/announcements/p4" ? (refuse ? [409, { status: 409, code: "not_editable" }] : [200, { ...POSTS[3], title: "New seats", version: '"4"' }]) : undefined,
    );
    show(api);
    const draft = await screen.findByRole("article", { name: "New team seats available" });
    await userEvent.click(within(draft).getByRole("button", { name: "Edit New team seats available" }));
    const form = screen.getByRole("dialog", { name: "Edit announcement" });
    const title = within(form).getByLabelText(/^Title/) as HTMLInputElement;
    expect(title.value).toBe("New team seats available");
    expect(within(form).getByRole("radio", { name: "Save as draft" }).getAttribute("aria-checked")).toBe("true");
    expect((await within(form).findByRole("radio", { name: "A department" })).getAttribute("aria-checked")).toBe("true");
    expect((within(form).getByLabelText(/^Department/) as HTMLSelectElement).value).toBe("d1");
    await userEvent.clear(title);
    await userEvent.type(title, "New seats");
    await userEvent.click(within(form).getByRole("button", { name: "Save draft" }));
    expect(await screen.findByRole("status", { name: "Draft saved" })).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.headers.get("If-Match")).toBe('"3"');
    expect(put.body).toMatchObject({ title: "New seats", when: "draft" });

    refuse = true;
    await userEvent.click(within(await screen.findByRole("article", { name: "New team seats available" })).getByRole("button", { name: "Edit New team seats available" }));
    const again = screen.getByRole("dialog", { name: "Edit announcement" });
    await userEvent.click(within(again).getByRole("button", { name: "Save draft" }));
    expect((await within(again).findByRole("alert")).textContent).toMatch(/has gone out/i);
  });
});
