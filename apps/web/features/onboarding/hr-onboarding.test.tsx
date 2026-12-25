// HR's onboarding page (HR-006; IMP-122 point 8; Onboarding.dc.html "HR pipeline", L1114-1168,
// L2099-2140): the header and tabs, the KPIs from data, the joining calendar, "Needs your
// attention" whose actions really remind, assign a buddy or open the record, the four-stage board,
// the "Add a new joiner" drawer with pickers, and the record sheet with the stage steps, the items
// (a project addition, with tick and verify), the details, "Send reminder", "Move to next stage"
// and "Withdraw". The "New joiner's view" tab previews a chosen joiner. Against the fake API.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { Card, Item, Onboarding, Overview } from "./onboarding-client";
import { HrOnboarding } from "./hr-onboarding";

const person = (id: string, displayName: string, code = "ATS-000100") => ({ id, employeeCode: code, displayName });
const groups = (d: number[], t: number[] = [4, 7, 2]) => [
  { group: "documents" as const, done: d[0]!, total: t[0]! },
  { group: "payroll" as const, done: d[1]!, total: t[1]! },
  { group: "day_one" as const, done: d[2]!, total: t[2]! },
];
const C = (over: Partial<Card>): Card => ({
  id: "o-rahul",
  employee: person("e-rahul", "Rahul Menon", "ATS-000113"),
  designation: { id: "g1", name: "Engineer" },
  branch: { id: "b1", name: "Chennai HQ" },
  department: { id: "d1", name: "Platform" },
  joiningDate: "2026-12-21",
  daysToJoining: 6,
  stage: "documents",
  readiness: "at_risk",
  progress: { done: 5, total: 13, percent: 38, groups: groups([2, 2, 1]) },
  manager: person("e-karthik", "Karthik Raman", "ATS-000101"),
  buddy: null,
  blockerNote: "Release letter and Form 11 pending",
  lastRemindedAt: null,
  ...over,
});
const RAHUL = C({});
const KARAN = C({
  id: "o-karan",
  employee: person("e-karan", "Karan Shah", "ATS-000114"),
  designation: { id: "g2", name: "QA Engineer" },
  branch: { id: "b2", name: "Bengaluru" },
  joiningDate: "2026-12-29",
  daysToJoining: 14,
  stage: "offer_accepted",
  readiness: "behind",
  progress: { done: 1, total: 13, percent: 7, groups: groups([1, 0, 0]) },
  blockerNote: null,
});
const ADITI = C({
  id: "o-aditi",
  employee: person("e-aditi", "Aditi Kulkarni", "ATS-000117"),
  joiningDate: "2026-12-18",
  daysToJoining: 3,
  stage: "it_setup",
  readiness: "on_track",
  progress: { done: 11, total: 13, percent: 84, groups: groups([4, 6, 1]) },
  buddy: person("e-arjun", "Arjun Mehta"),
  blockerNote: "Laptop not imaged yet",
});
const DEEPA = C({
  id: "o-deepa",
  employee: person("e-deepa", "Deepa Nair", "ATS-000118"),
  joiningDate: "2026-12-13",
  daysToJoining: -2,
  stage: "joined",
  readiness: "joined",
  progress: { done: 13, total: 13, percent: 100, groups: groups([4, 7, 2]) },
  buddy: person("e-arjun", "Arjun Mehta"),
  blockerNote: null,
});

const OVERVIEW: Overview = {
  today: "2026-12-15",
  kpis: { joiningThisMonth: 3, nextJoiningDate: "2026-12-18", nextJoiningCount: 1, documentsPending: 7, documentsPendingJoiners: 3, itSetupsDue: 2, averageDaysToReady: 6 },
  calendar: [ADITI, RAHUL, KARAN],
  attention: [
    { kind: "joiner_items_pending", onboardingId: "o-rahul", employee: RAHUL.employee, joiningDate: "2026-12-21", daysToJoining: 6, pending: 7, note: null },
    { kind: "no_buddy", onboardingId: "o-karan", employee: KARAN.employee, joiningDate: "2026-12-29", daysToJoining: 14, pending: 0, note: null },
    { kind: "blocker", onboardingId: "o-aditi", employee: ADITI.employee, joiningDate: "2026-12-18", daysToJoining: 3, pending: 0, note: "Laptop not imaged yet" },
  ],
  board: [
    { stage: "offer_accepted", count: 1, data: [KARAN] },
    { stage: "documents", count: 1, data: [RAHUL] },
    { stage: "it_setup", count: 1, data: [ADITI] },
    { stage: "joined", count: 1, data: [DEEPA] },
  ],
};

const IT = (key: string, group: Item["group"], title: string, over: Partial<Item> = {}): Item => ({
  key,
  group,
  title,
  detail: "",
  owner: "joiner",
  needsVerification: false,
  state: "pending",
  doneAt: null,
  doneBy: null,
  verifiedAt: null,
  verifiedBy: null,
  canMark: true,
  canVerify: false,
  ...over,
});
const ITEMS: Item[] = [
  IT("age", "documents", "Proof of age", { needsVerification: true, state: "done", doneBy: "Rahul Menon", doneAt: "2026-12-14T05:00:00Z", canVerify: true }),
  IT("rel", "documents", "Release letter from previous employer", { needsVerification: true }),
  IT("bank", "payroll", "Bank account and PAN", { needsVerification: true, state: "verified", doneBy: "Rahul Menon", verifiedBy: "Priya Venkatesh", canMark: false }),
  IT("laptop", "day_one", "Laptop imaged and tagged", { owner: "it", canMark: false }),
];
const full = (c: Card, over: Partial<Onboarding> = {}): Onboarding => ({
  ...c,
  personalEmail: "rahul.menon@personal.example",
  workEmail: null,
  hasSignIn: false,
  ctcOffered: "900000.00",
  welcomeRequestedAt: "2026-12-10T05:00:00Z",
  reminderCount: 1,
  joinedAt: null,
  withdrawnAt: null,
  withdrawnReason: null,
  hrPartner: { id: "u-priya", displayName: "Priya Venkatesh" },
  items: ITEMS,
  createdAt: "2026-12-10T05:00:00Z",
  updatedAt: "2026-12-14T05:00:00Z",
  version: '"4"',
  ...over,
});
const SETTINGS = {
  template: [],
  agenda: [{ time: "09:30", title: "Reception", detail: "Bring your original ID" }],
  thresholds: { atRiskDays: 7, atRiskPercent: 80, behindDays: 14, behindPercent: 50, attentionDays: 7, itDueDays: 5, calendarWeeks: 6 },
  joinedStatus: "probation",
  isDefault: true,
  source: "Provisional default",
  version: '"0"',
};
const BRANCHES = [
  { id: "b1", code: "CHN", name: "Chennai HQ", city: null, state: null, status: "active", version: '"1"' },
  { id: "b2", code: "BLR", name: "Bengaluru", city: null, state: null, status: "active", version: '"1"' },
  { id: "b9", code: "OLD", name: "Closed", city: null, state: null, status: "inactive", version: '"1"' },
];
const DEPARTMENTS = [{ id: "d1", name: "Platform", parentDepartmentId: null, status: "active", version: '"1"' }];
const DESIGNATIONS = [
  { id: "g1", name: "Engineer", status: "active", version: '"1"' },
  { id: "g9", name: "Retired title", status: "inactive", version: '"1"' },
];
const EMP = (id: string, displayName: string, status: string) => ({
  id,
  employeeCode: `ATS-${id}`,
  displayName,
  firstName: displayName.split(" ")[0],
  lastName: displayName.split(" ")[1] ?? "",
  preferredName: null,
  status,
  workEmail: null,
  position: null,
});
const PEOPLE = [EMP("e-karthik", "Karthik Raman", "active"), EMP("e-arjun", "Arjun Mehta", "probation"), EMP("e-rahul", "Rahul Menon", "onboarding"), EMP("e-gone", "Gone Person", "exited")];

function fake(over: (c: Call) => Reply | undefined = () => undefined, overview: Overview = OVERVIEW) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.method === "GET") {
      if (c.url === "/hr/onboarding") return [200, overview];
      if (c.url === "/hr/onboarding/settings") return [200, SETTINGS];
      const one = /^\/hr\/onboarding\/(o-[a-z]+)$/.exec(c.url);
      if (one) {
        const card = [RAHUL, KARAN, ADITI, DEEPA].find((x) => x.id === one[1])!;
        return [200, full(card), { etag: '"4"' }];
      }
      if (c.url === "/branches") return [200, { data: BRANCHES }];
      if (c.url === "/departments") return [200, { data: DEPARTMENTS }];
      if (c.url === "/designations") return [200, { data: DESIGNATIONS }];
      if (c.url === "/employees") return [200, { data: PEOPLE, page: { limit: 100, nextCursor: null } }];
    }
    return [404, { status: 404 }];
  });
}

const show = (api: ReturnType<typeof fake>["api"], manages = true) => render(<HrOnboarding api={api} manages={manages} organization="ATS Technologies" />);
const region = (name: string) => screen.getByRole("region", { name });

describe("HrOnboarding", () => {
  it("draws the header, the tabs, the KPIs, the calendar, the attention list and the board (L1116-1167)", async () => {
    const { container } = show(fake().api);
    expect(screen.getByRole("heading", { level: 1, name: "Onboarding" })).toBeTruthy();
    expect(screen.getByText("New joiners from offer to day one: documents, IT setup, buddy and first-week plan.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add new joiner" })).toBeTruthy();
    const kpis = await screen.findByRole("region", { name: "Onboarding at a glance" });
    for (const [label, value, sub] of [
      ["Joining in December", "3", "Next: 18 Dec · 1 person"],
      ["Documents pending", "7", "Across 3 joiners"],
      ["IT setups due", "2", "Joiners with IT items pending"],
      ["Avg time to ready", "6 days", "Offer accepted → all set"],
    ]) {
      const k = within(kpis).getByText(label!).parentElement!;
      expect(within(k).getByText(value!)).toBeTruthy();
      expect(within(k).getByText(sub!)).toBeTruthy();
    }
    // The tab counts the joiners not yet joined (L2104).
    expect(screen.getByRole("tab", { name: "HR pipeline 3" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "New joiner's view" })).toBeTruthy();

    const cal = region("Joining calendar");
    expect(within(cal).getByText("Next 6 weeks")).toBeTruthy();
    const rows = within(cal).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual(["Aditi Kulkarni", "Rahul Menon", "Karan Shah"]);
    expect(within(cal).getAllByRole("listitem")).toHaveLength(3);
    // The name is the button (its text is the name, so what is seen is what is said, WCAG 2.5.3);
    // it covers the row, and the row holds the rest.
    const button = within(cal).getByRole("button", { name: "Rahul Menon" });
    expect(button.textContent).toBe("Rahul Menon");
    const rahul = button.closest("li")!;
    expect(within(rahul).getByText("21")).toBeTruthy();
    expect(within(rahul).getByText("Dec")).toBeTruthy();
    expect(within(rahul).getByText("Engineer · Chennai HQ")).toBeTruthy();
    expect(within(rahul).getByText("5/13")).toBeTruthy();
    expect(within(rahul).getByText("In 6 days")).toBeTruthy();
    expect(within(rahul).getByText("At risk")).toBeTruthy();
    expect(within(within(cal).getByRole("button", { name: "Karan Shah" }).closest("li")!).getByText("Behind")).toBeTruthy();

    const attn = region("Needs your attention");
    expect(within(attn).getByText("3")).toBeTruthy();
    expect(within(attn).getByText("Rahul Menon joins in 6 days")).toBeTruthy();
    expect(within(attn).getByText("7 of their items are still pending")).toBeTruthy();
    expect(within(attn).getByRole("button", { name: "Remind Rahul Menon" })).toBeTruthy();
    expect(within(attn).getByRole("button", { name: "Assign a buddy to Karan Shah" })).toBeTruthy();
    expect(within(attn).getByText("Aditi Kulkarni has a blocker")).toBeTruthy();
    expect(within(attn).getByRole("button", { name: "Open Aditi Kulkarni" })).toBeTruthy();

    const board = region("Pipeline");
    expect(within(board).getAllByRole("region").map((c) => c.getAttribute("aria-label"))).toEqual(["Offer accepted", "Documents", "IT setup", "Joined this week"]);
    const docs = within(board).getByRole("region", { name: "Documents" });
    const named = within(docs).getByRole("button", { name: "Rahul Menon" });
    expect(named.textContent).toBe("Rahul Menon");
    const card = named.closest("li")!;
    expect(within(card).getByText("Engineer · Chennai HQ")).toBeTruthy();
    for (const [l, v] of [
      ["Docs", "2/4"],
      ["Payroll", "2/7"],
      ["Day one", "1/2"],
    ])
      expect(within(within(card).getByText(l!).parentElement!).getByText(v!)).toBeTruthy();
    expect(within(card).getByText("Release letter and Form 11 pending")).toBeTruthy();
    expect(within(card).getByText("Karthik")).toBeTruthy();
    expect(within(card).getByText("In 6 days")).toBeTruthy();
    expect(within(within(board).getByRole("region", { name: "Joined this week" })).getByText("Joined 13 Dec")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("puts the tabs in the header card and gives the KPIs the design's icon chips (UX-E-300, 301, 303)", async () => {
    show(fake().api);
    const card = screen.getByRole("heading", { level: 1, name: "Onboarding" }).closest(".rounded-\\[14px\\]")!;
    expect(within(card as HTMLElement).getByRole("tablist", { name: "Sections" })).toBeTruthy();
    // "New joiner's view" carries `user` (L2104).
    expect(screen.getByRole("tab", { name: "New joiner's view" }).querySelector("svg.lucide-user")).toBeTruthy();
    const kpis = await screen.findByRole("region", { name: "Onboarding at a glance" });
    expect([...kpis.querySelectorAll("svg")].map((s) => s.getAttribute("class")?.match(/lucide-([a-z-]+)/)?.[1])).toEqual([
      "chart-line",
      "clock",
      "chart-line",
      // The app's one success icon, CircleCheck (UX-F-033), for the export's circle-check-big.
      "circle-check",
    ]);
  });

  it("browses records with Previous and Next cards that name the neighbours (UX-E-306)", async () => {
    show(fake().api);
    await userEvent.click(within(await screen.findByRole("region", { name: "Joining calendar" })).getByRole("button", { name: "Aditi Kulkarni" }));
    const sheet = await screen.findByRole("dialog", { name: "Aditi Kulkarni" });
    const nav = within(sheet).getByRole("navigation", { name: "Browse records" });
    const prev = within(nav).getByRole("button", { name: "Previous: start of list" }) as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    expect(within(prev).getByText("Start of list")).toBeTruthy();
    await userEvent.click(within(nav).getByRole("button", { name: "Next: Rahul Menon" }));
    const next = await screen.findByRole("dialog", { name: "Rahul Menon" });
    expect(within(next).getByRole("button", { name: "Previous: Aditi Kulkarni" })).toBeTruthy();
    expect(within(next).getByRole("button", { name: "Next: Karan Shah" })).toBeTruthy();
  });

  it("loads, fails with a retry, and has a word for every empty part", async () => {
    let fail = true;
    const { api } = fake((c) => (fail && c.url === "/hr/onboarding" ? [500, { status: 500 }] : undefined));
    show(api);
    expect(screen.getByRole("status", { name: "Loading onboarding" })).toBeTruthy();
    expect(await screen.findByText(/The onboarding pipeline could not be loaded/)).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("region", { name: "Joining calendar" })).toBeTruthy();
  });

  it("says when nobody is joining", async () => {
    const empty: Overview = {
      ...OVERVIEW,
      kpis: { joiningThisMonth: 0, nextJoiningDate: null, nextJoiningCount: 0, documentsPending: 0, documentsPendingJoiners: 0, itSetupsDue: 0, averageDaysToReady: null },
      calendar: [],
      attention: [],
      board: OVERVIEW.board.map((c) => ({ ...c, count: 0, data: [] })),
    };
    show(fake(undefined, empty).api);
    const cal = await screen.findByRole("region", { name: "Joining calendar" });
    expect(within(cal).getByText("Nobody is joining in this window.")).toBeTruthy();
    expect(within(region("Needs your attention")).getByText("Nothing needs attention.")).toBeTruthy();
    expect(within(region("Pipeline")).getAllByText("Nobody here")).toHaveLength(4);
    expect(within(region("Onboarding at a glance")).getByText("Nobody due yet")).toBeTruthy();
    expect(within(within(region("Onboarding at a glance")).getByText("Avg time to ready").parentElement!).getByText("—")).toBeTruthy();
  });

  it("reminds a joiner from the attention list, really (POST remind)", async () => {
    const { api, calls } = fake((c) => (c.url === "/hr/onboarding/o-rahul/remind" ? [200, full(RAHUL, { reminderCount: 2 })] : undefined));
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Remind Rahul Menon" }));
    expect((await screen.findByRole("status", { name: "Reminder recorded for Rahul" })).textContent).toContain("A joiner who can sign in gets a notification; nothing is emailed to their personal address yet.");
    expect(calls.some((c) => c.method === "POST" && c.url === "/hr/onboarding/o-rahul/remind")).toBe(true);
    expect(calls.filter((c) => c.url === "/hr/onboarding").length).toBeGreaterThan(1);
  });

  it("assigns a buddy from the attention list with the record's version (PUT, If-Match)", async () => {
    const { api, calls } = fake((c) => (c.method === "PUT" && c.url === "/hr/onboarding/o-karan" ? [200, full(KARAN, { buddy: person("e-arjun", "Arjun Mehta"), version: '"5"' })] : undefined));
    show(api);
    await userEvent.click(await screen.findByRole("button", { name: "Assign a buddy to Karan Shah" }));
    const edit = await screen.findByRole("dialog", { name: "Change Karan Shah's details" });
    const buddy = within(edit).getByLabelText("Buddy");
    // Only people who have joined and not left, and not the joiner.
    await screen.findByRole("option", { name: "Arjun Mehta · ATS-e-arjun" });
    expect(within(buddy).getAllByRole("option").map((o) => o.textContent)).toEqual(["No buddy yet", "Karthik Raman · ATS-e-karthik", "Arjun Mehta · ATS-e-arjun"]);
    await userEvent.selectOptions(buddy, "e-arjun");
    await userEvent.click(within(edit).getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("status", { name: "Karan Shah's details saved" })).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.headers.get("if-match")).toBe('"4"');
    expect(put.body).toEqual({ buddyEmployeeId: "e-arjun", blockerNote: null, joiningDate: "2026-12-29" });
  });

  it("opens a joiner's record with the stage steps, items and details (L2130-2135)", async () => {
    const { container } = show(fake().api);
    await userEvent.click(within(await screen.findByRole("region", { name: "Joining calendar" })).getByRole("button", { name: "Rahul Menon" }));
    const sheet = await screen.findByRole("dialog", { name: "Rahul Menon" });
    // The stage badge (L2131); the items' first group is also called Documents.
    expect(within(sheet).getByText("Documents", { selector: "span" })).toBeTruthy();
    expect(within(sheet).getByText("Engineer · Chennai HQ • Joins 21 Dec")).toBeTruthy();
    expect(within(sheet).getByText("5 of 13 done")).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Send reminder" })).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Move to next stage" })).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Withdraw" })).toBeTruthy();
    expect(within(sheet).getByRole("tab", { name: "Checklist" }).getAttribute("aria-selected")).toBe("true");
    const steps = await within(sheet).findByRole("list", { name: "Stages" });
    expect(within(steps).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Offer accepted, done",
      "Documents verified, in progressProof of age, certificates, release letter",
      "IT setup, to doLaptop, email, VPN",
      "Day one, to doInduction and team intro",
    ]);
    const age = within(sheet).getByRole("listitem", { name: "Proof of age" });
    expect(within(age).getByText("Done")).toBeTruthy();
    expect(within(age).getByText("Ticked by Rahul Menon")).toBeTruthy();
    expect(within(age).getByRole("button", { name: "Verify Proof of age" })).toBeTruthy();
    expect(within(age).getByRole("button", { name: "Undo Proof of age" })).toBeTruthy();
    expect(within(within(sheet).getByRole("listitem", { name: "Release letter from previous employer" })).getByRole("button", { name: "Mark done: Release letter from previous employer" })).toBeTruthy();
    const bank = within(sheet).getByRole("listitem", { name: "Bank account and PAN" });
    expect(within(bank).getByText("Verified")).toBeTruthy();
    expect(within(bank).queryByRole("button")).toBeNull();
    // IT's item is IT's to tick.
    expect(within(within(sheet).getByRole("listitem", { name: "Laptop imaged and tagged" })).queryByRole("button")).toBeNull();
    await userEvent.click(within(sheet).getByRole("tab", { name: "Details" }));
    for (const [k, v] of [
      ["Employee ID", "ATS-000113"],
      ["Joining date", "21 Dec 2026"],
      ["Manager", "Karthik Raman"],
      ["Buddy", "Not assigned"],
      ["Personal email", "rahul.menon@personal.example"],
      ["Annual CTC offered", "₹9,00,000"],
      ["HR partner", "Priya Venkatesh"],
      ["Sign-in", "Not invited yet"],
    ])
      expect(within(within(sheet).getByText(k!).parentElement!).getByText(v!)).toBeTruthy();
    expect(await axeViolations(container.ownerDocument.body)).toEqual([]);
  });

  it("verifies a done item and ticks a pending one on the joiner's behalf", async () => {
    const { api, calls } = fake((c) => {
      if (c.url === "/hr/onboarding/o-rahul/items/age") return [200, { ...ITEMS[0], state: "verified", verifiedBy: "Priya Venkatesh", canVerify: false, canMark: false }];
      if (c.url === "/hr/onboarding/o-rahul/items/rel") return [200, { ...ITEMS[1], state: "done" }];
      return undefined;
    });
    show(api);
    await userEvent.click(within(await screen.findByRole("region", { name: "Joining calendar" })).getByRole("button", { name: "Rahul Menon" }));
    const sheet = await screen.findByRole("dialog", { name: "Rahul Menon" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Verify Proof of age" }));
    expect(await screen.findByRole("status", { name: "Proof of age verified" })).toBeTruthy();
    await userEvent.click(within(sheet).getByRole("button", { name: "Mark done: Release letter from previous employer" }));
    expect(await screen.findByRole("status", { name: "Release letter from previous employer done" })).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST").map((c) => [c.url, c.body])).toEqual([
      ["/hr/onboarding/o-rahul/items/age", { action: "verify" }],
      ["/hr/onboarding/o-rahul/items/rel", { action: "done" }],
    ]);
  });

  it("moves a joiner to the next stage, and says when joining has to wait for the day", async () => {
    let refused = false;
    const { api, calls } = fake((c) => {
      if (c.url === "/hr/onboarding/o-aditi/advance") return refused ? [409, { status: 409, code: "not_yet" }] : undefined;
      if (c.url === "/hr/onboarding/o-rahul/advance") return [200, full({ ...RAHUL, stage: "it_setup" })];
      return undefined;
    });
    show(api);
    await userEvent.click(within(await screen.findByRole("region", { name: "Pipeline" })).getByRole("button", { name: "Rahul Menon" }));
    let sheet = await screen.findByRole("dialog", { name: "Rahul Menon" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Move to next stage" }));
    expect(await screen.findByRole("status", { name: "Rahul Menon moved to IT setup" })).toBeTruthy();
    expect(calls.some((c) => c.method === "POST" && c.url === "/hr/onboarding/o-rahul/advance")).toBe(true);
    await userEvent.keyboard("{Escape}");
    refused = true;
    await userEvent.click(within(region("Pipeline")).getByRole("button", { name: "Aditi Kulkarni" }));
    sheet = await screen.findByRole("dialog", { name: "Aditi Kulkarni" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Move to next stage" }));
    expect((await within(sheet).findByRole("alert")).textContent).toBe("Aditi can be marked joined from their joining date, 18 Dec.");
  });

  it("withdraws a joiner with a reason (project addition, 'did not join')", async () => {
    const { api, calls } = fake((c) => (c.url === "/hr/onboarding/o-karan/withdraw" ? [200, full({ ...KARAN, stage: "withdrawn", readiness: "withdrawn" })] : undefined));
    show(api);
    await userEvent.click(within(await screen.findByRole("region", { name: "Pipeline" })).getByRole("button", { name: "Karan Shah" }));
    const sheet = await screen.findByRole("dialog", { name: "Karan Shah" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Withdraw" }));
    const ask = await screen.findByRole("dialog", { name: "Withdraw Karan Shah?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Withdraw joiner" }));
    expect(within(ask).getByText("Give a reason, up to 500 characters.")).toBeTruthy();
    await userEvent.type(within(ask).getByLabelText("Reason"), "Accepted another offer");
    await userEvent.click(within(ask).getByRole("button", { name: "Withdraw joiner" }));
    expect(await screen.findByRole("status", { name: "Karan Shah withdrawn" })).toBeTruthy();
    expect(calls.find((c) => c.url === "/hr/onboarding/o-karan/withdraw")?.body).toEqual({ reason: "Accepted another offer" });
  });

  // Focus is not lost when an action removes its own control (WCAG 2.4.3); the outcome is said in
  // the sheet's polite status.
  it("keeps focus on a sensible control after each sheet action, and says the outcome", async () => {
    // The server's record, so the reload after each change reads what the change made.
    let rec = full(RAHUL);
    const item = (key: string, over: Partial<Item>) => {
      rec = { ...rec, items: rec.items.map((i) => (i.key === key ? { ...i, ...over } : i)) };
      return rec.items.find((i) => i.key === key)!;
    };
    const { api } = fake((c) => {
      if (c.method === "GET" && c.url === "/hr/onboarding/o-rahul") return [200, rec, { etag: rec.version }];
      if (c.url === "/hr/onboarding/o-rahul/items/age") return [200, item("age", { state: "pending", doneBy: null, doneAt: null, canVerify: false })];
      if (c.url === "/hr/onboarding/o-rahul/items/rel") return [200, item("rel", { state: "done", doneBy: "Priya Venkatesh" })];
      if (c.url === "/hr/onboarding/o-rahul/remind") return [200, (rec = { ...rec, reminderCount: 2 })];
      if (c.url === "/hr/onboarding/o-rahul/advance") return [200, (rec = { ...rec, stage: "it_setup" })];
      return undefined;
    });
    show(api);
    await userEvent.click(within(await screen.findByRole("region", { name: "Pipeline" })).getByRole("button", { name: "Rahul Menon" }));
    const sheet = await screen.findByRole("dialog", { name: "Rahul Menon" });

    // Mark done swaps to Undo in the same row.
    await userEvent.click(await within(sheet).findByRole("button", { name: "Mark done: Release letter from previous employer" }));
    expect(await screen.findByRole("status", { name: "Release letter from previous employer done" })).toBeTruthy();
    expect(document.activeElement).toBe(within(sheet).getByRole("button", { name: "Undo Release letter from previous employer" }));

    // Undo swaps back to Mark done.
    await userEvent.click(within(sheet).getByRole("button", { name: "Undo Proof of age" }));
    expect(await screen.findByRole("status", { name: "Proof of age marked not done" })).toBeTruthy();
    expect(document.activeElement).toBe(within(sheet).getByRole("button", { name: "Mark done: Proof of age" }));

    // Send reminder stays where it was.
    await userEvent.click(within(sheet).getByRole("button", { name: "Send reminder" }));
    expect((await screen.findByRole("status", { name: "Reminder recorded for Rahul" })).textContent).toContain("nothing is emailed to their personal address yet");
    expect(document.activeElement).toBe(within(sheet).getByRole("button", { name: "Send reminder" }));

    // A move that is not the last keeps focus on "Move to next stage".
    await userEvent.click(within(sheet).getByRole("button", { name: "Move to next stage" }));
    expect(await screen.findByRole("status", { name: "Rahul Menon moved to IT setup" })).toBeTruthy();
    expect(document.activeElement).toBe(within(sheet).getByRole("button", { name: "Move to next stage" }));
  });

  it("verifies an item and focuses its row when no action is left in it", async () => {
    const verified: Item = { ...ITEMS[0]!, state: "verified", verifiedBy: "Priya Venkatesh", canVerify: false, canMark: false };
    let done = false;
    const { api } = fake((c) => {
      if (c.method === "GET" && c.url === "/hr/onboarding/o-rahul" && done) return [200, full(RAHUL, { items: [verified, ...ITEMS.slice(1)] }), { etag: '"5"' }];
      if (c.url === "/hr/onboarding/o-rahul/items/age") return ((done = true), [200, verified]);
      return undefined;
    });
    show(api);
    await userEvent.click(within(await screen.findByRole("region", { name: "Pipeline" })).getByRole("button", { name: "Rahul Menon" }));
    const sheet = await screen.findByRole("dialog", { name: "Rahul Menon" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Verify Proof of age" }));
    expect(await screen.findByRole("status", { name: "Proof of age verified" })).toBeTruthy();
    const row = within(sheet).getByRole("listitem", { name: "Proof of age" });
    expect(within(row).queryByRole("button")).toBeNull();
    expect(document.activeElement).toBe(row);
  });

  it("moves focus to Open profile when the last move marks the joiner joined", async () => {
    const joined = full({ ...ADITI, stage: "joined", readiness: "joined" });
    let moved = false;
    const { api } = fake((c) => {
      if (c.method === "GET" && c.url === "/hr/onboarding/o-aditi" && moved) return [200, joined, { etag: joined.version }];
      if (c.url === "/hr/onboarding/o-aditi/advance") return ((moved = true), [200, joined]);
      return undefined;
    });
    show(api);
    await userEvent.click(within(await screen.findByRole("region", { name: "Pipeline" })).getByRole("button", { name: "Aditi Kulkarni" }));
    const sheet = await screen.findByRole("dialog", { name: "Aditi Kulkarni" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Move to next stage" }));
    expect(await screen.findByRole("status", { name: "Aditi Kulkarni moved to Joined" })).toBeTruthy();
    expect(document.activeElement).toBe(within(sheet).getByRole("link", { name: "Open profile" }));
  });

  it("puts focus on the pipeline tab once a withdrawn joiner's sheet closes, and says so", async () => {
    const { api } = fake((c) => (c.url === "/hr/onboarding/o-karan/withdraw" ? [200, full({ ...KARAN, stage: "withdrawn", readiness: "withdrawn" })] : undefined));
    show(api);
    await userEvent.click(within(await screen.findByRole("region", { name: "Pipeline" })).getByRole("button", { name: "Karan Shah" }));
    const sheet = await screen.findByRole("dialog", { name: "Karan Shah" });
    await userEvent.click(await within(sheet).findByRole("button", { name: "Withdraw" }));
    const ask = await screen.findByRole("dialog", { name: "Withdraw Karan Shah?" });
    await userEvent.type(within(ask).getByLabelText("Reason"), "Accepted another offer");
    await userEvent.click(within(ask).getByRole("button", { name: "Withdraw joiner" }));
    expect(await screen.findByRole("status", { name: "Karan Shah withdrawn" })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /^HR pipeline/ }));
  });

  it("offers Open profile for someone who has joined, and no stage actions", async () => {
    show(fake().api);
    await userEvent.click(within(await screen.findByRole("region", { name: "Joined this week" })).getByRole("button", { name: "Deepa Nair" }));
    const sheet = await screen.findByRole("dialog", { name: "Deepa Nair" });
    expect((await within(sheet).findByRole("link", { name: "Open profile" })).getAttribute("href")).toBe("/hr/employees/e-deepa");
    expect(within(sheet).queryByRole("button", { name: "Move to next stage" })).toBeNull();
    expect(within(sheet).queryByRole("button", { name: "Withdraw" })).toBeNull();
  });

  it("adds a new joiner: required fields, pickers, the Idempotency-Key and the API's refusals (L2136-2140)", async () => {
    let refuse = true;
    const { api, calls } = fake((c) => {
      if (c.method === "POST" && c.url === "/hr/onboarding")
        return refuse ? [422, { status: 422, errors: [{ pointer: "/joiningDate", code: "range" }] }] : [201, full(KARAN, { stage: "offer_accepted" })];
      return undefined;
    });
    show(api);
    await userEvent.click(screen.getByRole("button", { name: "Add new joiner" }));
    const form = await screen.findByRole("dialog", { name: "Add a new joiner" });
    // The branch preset is the first active branch; inactive ones are not offered.
    const branches = within(form).getByRole("radiogroup", { name: /^Branch/ });
    await within(branches).findByRole("radio", { name: "Chennai HQ" });
    expect(within(branches).getAllByRole("radio").map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([
      ["Chennai HQ", "true"],
      ["Bengaluru", "false"],
    ]);
    await userEvent.click(within(form).getByRole("button", { name: "Add and request welcome email" }));
    expect(within(form).getByText("First name is required.")).toBeTruthy();
    expect(within(form).getByText("Reporting manager is required.")).toBeTruthy();
    expect(document.activeElement).toBe(within(form).getByLabelText(/^First name/));
    await userEvent.type(within(form).getByLabelText(/^First name/), "Karan");
    await userEvent.type(within(form).getByLabelText(/^Last name/), "Shah");
    await userEvent.type(within(form).getByLabelText(/^Personal email/), "karan.shah@personal.example");
    await userEvent.selectOptions(within(form).getByLabelText(/^Designation/), "g1");
    expect(within(within(form).getByLabelText(/^Designation/)).queryByRole("option", { name: "Retired title" })).toBeNull();
    await userEvent.selectOptions(within(form).getByLabelText(/^Department/), "d1");
    await userEvent.type(within(form).getByLabelText(/^Annual CTC offered/), "720000");
    await userEvent.type(within(form).getByLabelText(/^Joining date/), "2026-12-29");
    await userEvent.click(within(branches).getByRole("radio", { name: "Bengaluru" }));
    const manager = within(form).getByLabelText(/^Reporting manager/);
    expect(within(manager).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose a manager", "Karthik Raman · ATS-e-karthik", "Arjun Mehta · ATS-e-arjun"]);
    await userEvent.selectOptions(manager, "e-karthik");
    await userEvent.click(within(form).getByRole("button", { name: "Add and request welcome email" }));
    expect(await within(form).findByText("Choose a date from 30 days ago to a year ahead.")).toBeTruthy();
    expect(document.activeElement).toBe(within(form).getByLabelText(/^Joining date/));
    // IMP-136: the welcome to the personal address is recorded, not sent; the hint says so.
    expect(within(form).getByText(/the email to their personal address isn.t sent yet/)).toBeTruthy();
    refuse = false;
    await userEvent.click(within(form).getByRole("switch", { name: "Request the welcome email" }));
    await userEvent.click(within(form).getByRole("button", { name: "Add joiner" }));
    expect(await screen.findByRole("status", { name: "Karan Shah added" })).toBeTruthy();
    const posts = calls.filter((c) => c.method === "POST" && c.url === "/hr/onboarding");
    expect(posts.at(-1)!.body).toEqual({
      firstName: "Karan",
      lastName: "Shah",
      personalEmail: "karan.shah@personal.example",
      designationId: "g1",
      departmentId: "d1",
      branchId: "b2",
      reportingManagerId: "e-karthik",
      buddyEmployeeId: null,
      joiningDate: "2026-12-29",
      ctcOffered: "720000",
      sendWelcomeEmail: false,
    });
    expect(posts.every((c) => /^[0-9a-f-]{36}$/.test(c.headers.get("idempotency-key") ?? ""))).toBe(true);
  });

  it("finds a manager or buddy by searching the directory, and keeps the chosen one listed (KL-81)", async () => {
    const zara = EMP("e-zara", "Zara Quadri", "active");
    const { api, calls } = fake((c) => (c.url === "/employees" && new URLSearchParams(c.search).get("q") === "Zara" ? [200, { data: [zara], page: { limit: 20, nextCursor: null } }] : undefined));
    show(api);
    await userEvent.click(screen.getByRole("button", { name: "Add new joiner" }));
    const form = await screen.findByRole("dialog", { name: "Add a new joiner" });
    await userEvent.type(within(form).getByLabelText("Find a manager or buddy"), "Zara");
    await waitFor(() => expect(calls.some((c) => c.url === "/employees" && new URLSearchParams(c.search).get("q") === "Zara")).toBe(true));
    const manager = within(form).getByLabelText(/^Reporting manager/);
    await userEvent.selectOptions(manager, await within(manager).findByRole("option", { name: "Zara Quadri · ATS-e-zara" }));
    await userEvent.clear(within(form).getByLabelText("Find a manager or buddy"));
    await waitFor(() => expect(within(manager).getAllByRole("option").map((o) => o.textContent)).toContain("Karthik Raman · ATS-e-karthik"));
    expect((manager as HTMLSelectElement).value).toBe("e-zara");
    expect(within(manager).getByRole("option", { name: "Zara Quadri · ATS-e-zara" })).toBeTruthy();
  });

  it("lets IT and payroll read the pipeline without HR's actions", async () => {
    show(fake().api, false);
    const attn = await screen.findByRole("region", { name: "Needs your attention" });
    expect(screen.queryByRole("button", { name: "Add new joiner" })).toBeNull();
    expect(within(attn).queryByRole("button", { name: /^Remind/ })).toBeNull();
    expect(within(attn).getByRole("button", { name: "Open Rahul Menon" })).toBeTruthy();
    await userEvent.click(within(attn).getByRole("button", { name: "Open Rahul Menon" }));
    const sheet = await screen.findByRole("dialog", { name: "Rahul Menon" });
    await within(sheet).findByRole("list", { name: "Stages" });
    expect(within(sheet).queryByRole("button", { name: "Send reminder" })).toBeNull();
    expect(within(sheet).queryByRole("button", { name: "Move to next stage" })).toBeNull();
  });

  // IMP-128 (KL-110): IT and payroll receive only their items, so the page shows only those.
  it("offers IT and payroll no joiner's view: they hold only part of the checklist", async () => {
    show(fake().api, false);
    await screen.findByRole("region", { name: "Needs your attention" });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([expect.stringMatching(/^HR pipeline/)]);
    expect(screen.queryByRole("tab", { name: "New joiner's view" })).toBeNull();
  });

  it("shows an IT reader just the items the API gives them, and says so when none are theirs", async () => {
    const laptop = IT("laptop", "day_one", "Laptop imaged and tagged", { owner: "it" });
    const scoped = (c: Card, items: Item[]) =>
      full(c, { items, ctcOffered: null, progress: { done: 0, total: items.length, percent: 0, groups: [{ group: "documents", done: 0, total: 0 }, { group: "payroll", done: 0, total: 0 }, { group: "day_one", done: 0, total: items.length }] } });
    const api = fake((c) => {
      if (c.method === "GET" && c.url === "/hr/onboarding/o-rahul") return [200, scoped(RAHUL, [laptop]), { etag: '"4"' }];
      if (c.method === "GET" && c.url === "/hr/onboarding/o-karan") return [200, scoped(KARAN, []), { etag: '"4"' }];
      return undefined;
    }).api;
    show(api, false);
    const attn = await screen.findByRole("region", { name: "Needs your attention" });
    await userEvent.click(within(attn).getByRole("button", { name: "Open Rahul Menon" }));
    const sheet = await screen.findByRole("dialog", { name: "Rahul Menon" });
    expect(await within(sheet).findByRole("heading", { name: "Before day one" })).toBeTruthy();
    expect(within(sheet).getByText("Laptop imaged and tagged")).toBeTruthy();
    expect(within(sheet).queryByRole("heading", { name: "Documents" })).toBeNull();
    expect(within(sheet).queryByRole("heading", { name: "Payroll & personal" })).toBeNull();
    expect(within(sheet).getByText("0 of 1 done")).toBeTruthy();
    expect(within(sheet).queryByText("None of this joiner's checklist items are for your role.")).toBeNull();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(attn).getByRole("button", { name: "Open Karan Shah" }));
    const other = await screen.findByRole("dialog", { name: "Karan Shah" });
    expect(await within(other).findByText("None of this joiner's checklist items are for your role.")).toBeTruthy();
    expect(within(other).getByRole("list", { name: "Stages" })).toBeTruthy();
  });

  it("previews a chosen joiner's own view (the 'New joiner's view' tab)", async () => {
    const { container } = show(fake().api);
    await screen.findByRole("region", { name: "Joining calendar" });
    await userEvent.click(screen.getByRole("tab", { name: "New joiner's view" }));
    const pick = screen.getByLabelText("Joiner");
    expect(within(pick).getAllByRole("option").map((o) => o.textContent)).toEqual(["Aditi Kulkarni", "Rahul Menon", "Karan Shah", "Deepa Nair"]);
    await userEvent.selectOptions(pick, "o-rahul");
    const card = await screen.findByRole("region", { name: "Rahul Menon's checklist" });
    expect(within(card).getByText("Welcome to ATS Technologies, Rahul")).toBeTruthy();
    expect(within(card).getByRole("heading", { level: 2, name: "Get ready for Monday, 21 December" })).toBeTruthy();
    expect(within(card).getByRole("img", { name: "38% complete" })).toBeTruthy();
    expect(within(card).queryByRole("checkbox")).toBeNull();
    // Read out as done or not, without being something to tick.
    expect(within(card).getAllByText("Done:")).toHaveLength(2);
    expect(within(card).getAllByText("Not done:")).toHaveLength(2);
    const people = screen.getByRole("region", { name: "Your people" });
    expect(within(people).getByText("Karthik Raman")).toBeTruthy();
    expect(within(people).getByText("Priya Venkatesh")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Day one" })).getByText("Reception")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows no checklist of the joiner it moved away from while the chosen one loads", async () => {
    // The preview stays mounted when another joiner is picked, and a load keeps its last answer
    // until the new one arrives: Aditi's checklist must not stay up under Rahul's name.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    const base = fake();
    const { api, calls } = routedApi(async (c) => {
      if (c.method === "GET" && c.url === "/hr/onboarding/o-rahul") await held;
      const r = await base.api.GET(c.url as never, {} as never);
      return [r.response.status, r.data ?? r.error] as Reply;
    });
    show(api);
    await screen.findByRole("region", { name: "Joining calendar" });
    await userEvent.click(screen.getByRole("tab", { name: "New joiner's view" }));
    expect(await screen.findByRole("region", { name: "Aditi Kulkarni's checklist" })).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Joiner"), "o-rahul");
    await waitFor(() => expect(calls.some((c) => c.url === "/hr/onboarding/o-rahul")).toBe(true));
    expect(screen.getByText(/^What Rahul sees/)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Aditi Kulkarni's checklist" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Your people" })).toBeNull();
    expect(screen.getByRole("status", { name: "Loading the preview" })).toBeTruthy();
    release();
    expect(await screen.findByRole("region", { name: "Rahul Menon's checklist" })).toBeTruthy();
  });
});
