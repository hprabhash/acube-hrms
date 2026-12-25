// Z-52d (KL-121; IMP-373): Onboarding › Settings edits what every new joiner gets: the checklist
// template, the day-one agenda, when a joiner counts as at risk or behind, and their status on
// joining. One save replaces all of it (If-Match); joiners already added keep their copy. The
// onboarding area's lock shows before a save. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { LOCK_NOTE, lockedArea } from "@/features/policy-settings/lock-fixture";
import { OnboardingSettingsView, itemKey, onboardingSettingsErrors, type SettingsDraft } from "./onboarding-settings";

const SETTINGS = {
  template: [
    { key: "pan_card", group: "documents", title: "Upload PAN card", detail: "A clear photo of the card.", owner: "joiner", needsVerification: true },
    { key: "laptop", group: "day_one", title: "Laptop ready", detail: "", owner: "it", needsVerification: false },
  ],
  agenda: [{ time: "09:30", title: "Welcome", detail: "Front desk, ground floor" }],
  thresholds: { atRiskDays: 3, atRiskPercent: 50, behindDays: 7, behindPercent: 75, attentionDays: 3, itDueDays: 2, calendarWeeks: 4 },
  joinedStatus: "probation",
  isDefault: true,
  source: "Provisional default (BR-ONB-001; design Onboarding.dc.html, 2026-12-12)",
  version: '"0"',
};

function fake(opts: { locked?: boolean } = {}) {
  return routedApi((c: Call) => {
    if (c.url === "/policy-settings") return opts.locked ? [200, lockedArea("onboarding")] : [404, { status: 404 }];
    if (c.url === "/hr/onboarding/settings" && c.method === "GET") return [200, SETTINGS, { etag: '"0"' }];
    if (c.url === "/hr/onboarding/settings" && c.method === "PUT")
      return [200, { ...SETTINGS, ...(c.body as object), isDefault: false, source: "Company setting", version: '"1"' }, { etag: '"1"' }];
    return [404, { status: 404 }];
  });
}

const draft = (): SettingsDraft => ({
  template: SETTINGS.template.map((t) => ({ ...t })) as SettingsDraft["template"],
  agenda: SETTINGS.agenda.map((a) => ({ ...a })),
  thresholds: Object.fromEntries(Object.entries(SETTINGS.thresholds).map(([k, v]) => [k, String(v)])) as SettingsDraft["thresholds"],
  joinedStatus: "probation",
});

describe("onboarding settings logic", () => {
  it("makes a distinct key from a title", () => {
    expect(itemKey("Upload PAN card", ["pan_card"])).toBe("upload_pan_card");
    expect(itemKey("Laptop ready", ["laptop_ready"])).toBe("laptop_ready_2");
    expect(itemKey("1st-day ID badge!", [])).toBe("item_1st_day_id_badge");
    expect(itemKey("", [])).toBe("item");
    expect(itemKey("x".repeat(60), []).length).toBeLessThanOrEqual(40);
  });

  it("follows the API's rules", () => {
    expect(onboardingSettingsErrors(draft())).toEqual({});
    const d = draft();
    d.thresholds.behindDays = "2";
    d.thresholds.calendarWeeks = "27";
    d.template[1] = { ...d.template[1]!, title: " " };
    d.agenda[0] = { ...d.agenda[0]!, time: "9:30" };
    expect(onboardingSettingsErrors(d)).toEqual({
      behindDays: "Enter a whole number from 1 to 180, at least the at-risk days.",
      calendarWeeks: "Enter a whole number from 1 to 26.",
      "template.1.title": "Give the item a title (up to 120 characters).",
      "agenda.0.time": "Enter a 24-hour time, like 09:30.",
    });
    expect(onboardingSettingsErrors({ ...draft(), template: [] })).toEqual({ template: "Keep at least one checklist item." });
  });
});

describe("Onboarding › Settings", () => {
  it("edits a threshold, adds an item and an agenda entry, and saves it all at once", async () => {
    const { api, calls } = fake();
    const user = userEvent.setup();
    const { container } = render(<OnboardingSettingsView api={api} manages />);
    expect(await screen.findByText(/Provisional default \(BR-ONB-001/)).toBeTruthy();
    const rules = screen.getByRole("region", { name: "Status and readiness" });
    const behind = within(rules).getByLabelText("Behind within (days to joining)");
    await user.clear(behind);
    await user.type(behind, "10");
    await user.selectOptions(within(rules).getByLabelText("Status on joining"), "active");

    const list = screen.getByRole("region", { name: "Checklist template" });
    await user.click(within(list).getByRole("button", { name: "Add an item" }));
    const rows = within(list).getAllByRole("group");
    const added = rows[rows.length - 1]!;
    await user.type(within(added).getByLabelText("Title"), "Sign the code of conduct");
    await user.selectOptions(within(added).getByLabelText("Group"), "documents");

    const agenda = screen.getByRole("region", { name: "Day-one agenda" });
    await user.click(within(agenda).getByRole("button", { name: "Add an entry" }));
    const entries = within(agenda).getAllByRole("group");
    const last = entries[entries.length - 1]!;
    await user.type(within(last).getByLabelText("Time"), "11:00");
    await user.type(within(last).getByLabelText("What"), "Meet your buddy");

    await user.click(screen.getByRole("button", { name: "Save onboarding settings" }));
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Onboarding settings saved" })).textContent).toContain("Onboarding settings saved. They apply to joiners added from now on; joiners already added keep their copy.");
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.headers.get("If-Match")).toBe('"0"');
    const body = put.body as { template: { key: string; title: string; group: string; owner: string }[]; agenda: unknown[]; thresholds: Record<string, number>; joinedStatus: string };
    expect(body.thresholds).toEqual({ ...SETTINGS.thresholds, behindDays: 10 });
    expect(body.joinedStatus).toBe("active");
    expect(body.template.map((t) => t.key)).toEqual(["pan_card", "laptop", "sign_the_code_of_conduct"]);
    expect(body.template[2]).toMatchObject({ group: "documents", owner: "joiner", title: "Sign the code of conduct" });
    expect(body.agenda).toEqual([SETTINGS.agenda[0], { time: "11:00", title: "Meet your buddy", detail: "" }]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("removes an item and refuses a broken rule before sending", async () => {
    const { api, calls } = fake();
    const user = userEvent.setup();
    render(<OnboardingSettingsView api={api} manages />);
    const list = await screen.findByRole("region", { name: "Checklist template" });
    await user.click(within(list).getByRole("button", { name: "Remove Laptop ready" }));
    expect(within(list).queryByDisplayValue("Laptop ready")).toBeNull();
    const rules = screen.getByRole("region", { name: "Status and readiness" });
    const risk = within(rules).getByLabelText("At risk within (days to joining)");
    await user.clear(risk);
    await user.type(risk, "9");
    await user.click(screen.getByRole("button", { name: "Save onboarding settings" }));
    expect(await screen.findByText("Enter a whole number from 1 to 180, at least the at-risk days.")).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("shows the lock before a save and is read-only", async () => {
    const { api } = fake({ locked: true });
    render(<OnboardingSettingsView api={api} manages />);
    expect(await screen.findByText(LOCK_NOTE)).toBeTruthy();
    expect(await screen.findByText("Upload PAN card")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save onboarding settings" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add an item" })).toBeNull();
  });

  it("is read-only without the all-branch grant", async () => {
    const { api } = fake();
    render(<OnboardingSettingsView api={api} manages={false} />);
    expect(await screen.findByText("Laptop ready")).toBeTruthy();
    expect(screen.getByText("09:30")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("Only onboarding managers with access to every branch can change them.")).toBeTruthy();
  });
});
