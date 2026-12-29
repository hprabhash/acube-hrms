// The joiner's own checklist (HR-006; IMP-122 point 9; Onboarding.dc.html "New joiner's view",
// L1169-1189, L2126-2129): the welcome band and ring, the groups of items the joiner ticks, "Your
// people" and "Day one". Project additions: IT's and HR's items and verified ones cannot be
// ticked by the joiner, as the API decides (canMark). Against the fake API.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import type { Item, Mine } from "./onboarding-client";
import { MyOnboarding } from "./my-onboarding";

const I = (key: string, group: Item["group"], title: string, over: Partial<Item> = {}): Item => ({
  key,
  group,
  title,
  detail: `${title} detail`,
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
  I("age", "documents", "Proof of age", { needsVerification: true, state: "verified", verifiedBy: "Priya Venkatesh", verifiedAt: "2026-12-14T05:00:00Z", canMark: false }),
  I("edu", "documents", "Attested education certificates", { needsVerification: true, state: "done" }),
  I("rel", "documents", "Release letter from previous employer", { needsVerification: true }),
  I("bank", "payroll", "Bank account and PAN", { state: "done" }),
  I("emerg", "payroll", "Emergency contact", { state: "done" }),
  I("laptop", "day_one", "Laptop imaged and tagged", { owner: "it", canMark: false }),
  I("mail", "day_one", "Email and chat account", { owner: "it", state: "done", canMark: false }),
];

const MINE: Mine = {
  id: "o1",
  firstName: "Rahul",
  joiningDate: "2026-12-21",
  daysToJoining: 6,
  stage: "documents",
  branch: { id: "b1", name: "Chennai HQ" },
  designation: { id: "g1", name: "Engineer" },
  progress: { done: 5, total: 7, percent: 71, groups: [] },
  items: ITEMS,
  people: {
    manager: { displayName: "Karthik Raman", designation: "Engineering Manager" },
    buddy: { displayName: "Arjun Mehta", designation: null },
    hrPartner: { displayName: "Priya Venkatesh", designation: "HR Manager" },
  },
  agenda: [
    { time: "09:30", title: "Reception", detail: "Bring your original ID" },
    { time: "10:00", title: "HR induction", detail: "Policies, handbook, payroll and benefits" },
  ],
};

function fake(over: (c: Call) => Reply | undefined = () => undefined, mine: Mine = MINE) {
  return routedApi((c) => over(c) ?? (c.url === "/me/onboarding" && c.method === "GET" ? [200, mine] : [404, { status: 404 }]));
}

const show = (api: ReturnType<typeof fake>["api"]) => render(<MyOnboarding api={api} organization="ATS Technologies" />);
const box = (name: string) => screen.getByRole("checkbox", { name });

describe("MyOnboarding", () => {
  it("draws the welcome band, the ring, the groups, the people and day one (L1171-1186)", async () => {
    const { container } = show(fake().api);
    expect(screen.getByRole("heading", { level: 1, name: "Onboarding" })).toBeTruthy();
    expect(await screen.findByText("Welcome to ATS Technologies, Rahul")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Get ready for Monday, 21 December" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "71% complete" })).toBeTruthy();
    const list = screen.getByRole("region", { name: "Your checklist" });
    expect(within(list).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Documents", "Payroll & personal", "Before day one"]);
    expect(box("Attested education certificates").getAttribute("aria-checked")).toBe("true");
    expect(box("Release letter from previous employer").getAttribute("aria-checked")).toBe("false");
    // Owner on the right (L1179): "You" or "IT".
    expect(within(box("Laptop imaged and tagged")).getByText("IT")).toBeTruthy();
    expect(within(box("Release letter from previous employer")).getByText("You")).toBeTruthy();
    // HR's check (project addition: the design only said "HR checks each item").
    expect(within(box("Proof of age")).getByText("Checked by HR")).toBeTruthy();
    const people = screen.getByRole("region", { name: "Your people" });
    expect(within(people).getByText("Karthik Raman")).toBeTruthy();
    expect(within(people).getByText("Your manager · Engineering Manager")).toBeTruthy();
    expect(within(people).getByText("Your buddy")).toBeTruthy();
    expect(within(people).getByText("HR partner · HR Manager")).toBeTruthy();
    const day = screen.getByRole("region", { name: "Day one" });
    expect(within(day).getByText("Mon 21 Dec")).toBeTruthy();
    expect(within(day).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["09:30ReceptionBring your original ID", "10:00HR inductionPolicies, handbook, payroll and benefits"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("ticks one of the joiner's items and says so; unticking is silent (L2127)", async () => {
    let mine = MINE;
    const { api, calls } = fake((c) => {
      if (c.url === "/me/onboarding/items/rel") {
        const action = (c.body as { action: string }).action;
        const item = { ...ITEMS[2]!, state: action === "done" ? "done" : "pending" } as Item;
        mine = { ...MINE, items: MINE.items.map((i) => (i.key === "rel" ? item : i)), progress: { ...MINE.progress, done: action === "done" ? 6 : 5, percent: action === "done" ? 85 : 71 } };
        return [200, item];
      }
      if (c.url === "/me/onboarding" && c.method === "GET") return [200, mine];
      return undefined;
    });
    show(api);
    await userEvent.click(await screen.findByRole("checkbox", { name: "Release letter from previous employer" }));
    expect(await screen.findByRole("status", { name: "Release letter from previous employer done" })).toBeTruthy();
    expect(box("Release letter from previous employer").getAttribute("aria-checked")).toBe("true");
    expect(await screen.findByRole("img", { name: "85% complete" })).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ action: "done" });
    await userEvent.click(box("Release letter from previous employer"));
    expect(await screen.findByRole("img", { name: "71% complete" })).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST").map((c) => (c.body as { action: string }).action)).toEqual(["done", "undo"]);
    expect(box("Release letter from previous employer").getAttribute("aria-checked")).toBe("false");
  });

  it("puts a just-done item back from the toast (Undo)", async () => {
    let mine = MINE;
    const { api, calls } = fake((c) => {
      if (c.url === "/me/onboarding/items/rel" && c.method === "POST") {
        const action = (c.body as { action: string }).action;
        const item = { ...ITEMS[2]!, state: action === "done" ? "done" : "pending" } as Item;
        mine = { ...MINE, items: MINE.items.map((i) => (i.key === "rel" ? item : i)) };
        return [200, item];
      }
      if (c.url === "/me/onboarding" && c.method === "GET") return [200, mine];
      return undefined;
    });
    show(api);
    await userEvent.click(await screen.findByRole("checkbox", { name: "Release letter from previous employer" }));
    const toast = await screen.findByRole("status", { name: "Release letter from previous employer done" });
    await userEvent.click(within(toast).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(box("Release letter from previous employer").getAttribute("aria-checked")).toBe("false"));
    expect(calls.filter((c) => c.method === "POST").map((c) => (c.body as { action: string }).action)).toEqual(["done", "undo"]);
  });

  it("leaves IT's items and checked items to others (canMark)", async () => {
    const { api, calls } = fake();
    show(api);
    const laptop = await screen.findByRole("checkbox", { name: "Laptop imaged and tagged" });
    expect(laptop.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(laptop);
    await userEvent.click(box("Proof of age"));
    expect(box("Proof of age").getAttribute("aria-disabled")).toBe("true");
    expect(calls.filter((c) => c.method === "POST")).toEqual([]);
  });

  it("says when an item changed since, and keeps it as it was", async () => {
    const { api } = fake((c) => (c.url === "/me/onboarding/items/rel" ? [409, { status: 409, code: "not_allowed" }] : undefined));
    show(api);
    await userEvent.click(await screen.findByRole("checkbox", { name: "Release letter from previous employer" }));
    // A refusal is an error toast (D-68).
    expect((await screen.findByRole("alert", { name: "Couldn't change Release letter from previous employer" })).textContent).toContain("This item has changed since. Refresh to see it.");
    expect(box("Release letter from previous employer").getAttribute("aria-checked")).toBe("false");
  });

  it("loads, fails with a retry, and says when there is no checklist", async () => {
    let fail = true;
    const { api } = fake((c) => (fail && c.url === "/me/onboarding" ? [500, { status: 500 }] : undefined));
    show(api);
    expect(screen.getByRole("status", { name: "Loading your checklist" })).toBeTruthy();
    expect(await screen.findByText(/Your checklist could not be loaded/)).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Welcome to ATS Technologies, Rahul")).toBeTruthy();
    show(routedApi(() => [404, { status: 404 }]).api);
    expect(await screen.findByText("No onboarding checklist")).toBeTruthy();
  });

  it("says who is not named yet, and when there is no day-one plan", async () => {
    show(fake(undefined, { ...MINE, people: { manager: null, buddy: null, hrPartner: null }, agenda: [] }).api);
    const people = await screen.findByRole("region", { name: "Your people" });
    expect(within(people).getByText("HR will introduce your manager and buddy before you start.")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Day one" })).getByText("HR will share your first-day plan before you start.")).toBeTruthy();
  });

  it("welcomes a joiner who has joined", async () => {
    show(fake(undefined, { ...MINE, stage: "joined", daysToJoining: -2 }).api);
    expect(await screen.findByRole("heading", { level: 2, name: "You joined on Monday, 21 December" })).toBeTruthy();
  });
});
