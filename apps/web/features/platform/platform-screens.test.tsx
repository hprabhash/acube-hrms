// Platform overview, companies and audit log (IMP-130; SuperAdmin.dc.html and Companies.dc.html
// with the security overrides X-23, X-24, X-25, PLAT-004, PLAT-006 and BR-PLAT-001). Stubbed calls.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { CompaniesView, type CompaniesActions } from "./platform-companies";
import { OverviewView } from "./platform-overview";
import { AuditView } from "./platform-audit";
import type { PlatformAuditEvent, PlatformOverview, Tenant } from "./platform-client";

const t = (id: string, name: string, status: "active" | "suspended", prefix: string, demo = false): Tenant => ({
  id,
  name,
  legalName: name === "Kestrel Labs" ? "Kestrel Labs Private Limited" : null,
  slug: name.toLowerCase().replace(/ /g, "-"),
  employeeIdPrefix: prefix,
  status,
  timezone: "Asia/Kolkata",
  suspendedAt: status === "suspended" ? "2026-12-02T05:00:00Z" : null,
  createdAt: "2026-11-01T05:00:00Z",
  demo,
});
const COMPANIES = [t("1", "Kestrel Labs", "active", "KST"), t("2", "Banyan Retail", "suspended", "BNY"), t("3", "Tidewater Logistics", "active", "TDW")];

const ev = (id: string, action: string, tenant: string | null): PlatformAuditEvent => ({
  id,
  occurredAt: "2026-12-15T09:30:00Z",
  admin: { id: "a", displayName: "Ravi Menon" },
  action,
  targetTenantId: tenant ? "1" : null,
  targetTenantName: tenant,
  details: {},
  requestId: null,
});

const OVERVIEW: PlatformOverview = {
  totals: { companies: 3, active: 2, suspended: 1, employees: 52, activeUsers: 17, openRequests: 0 },
  companies: [
    { id: "1", name: "Kestrel Labs", status: "active", createdAt: "2026-12-01T05:00:00Z", suspendedAt: null, employees: 0, activeUsers: 0, lastSignInOn: null, openRequests: 0, firstAdminPending: true, reissueAvailableAt: "2026-12-01T05:00:00Z" },
    { id: "2", name: "Banyan Retail", status: "suspended", createdAt: "2026-11-01T05:00:00Z", suspendedAt: "2026-12-02T05:00:00Z", employees: 40, activeUsers: 0, lastSignInOn: "2026-11-30", openRequests: 0, firstAdminPending: false, reissueAvailableAt: null },
    { id: "3", name: "Tidewater Logistics", status: "active", createdAt: "2026-10-01T05:00:00Z", suspendedAt: null, employees: 12, activeUsers: 17, lastSignInOn: "2026-12-15", openRequests: 0, firstAdminPending: false, reissueAvailableAt: null },
  ],
  security: { admins: 2, adminsWithTwoStep: 2, lockedAdmins: 0, failedSignIns24h: 0, alerts24h: 0, urgentAlerts24h: 0 },
  recentEvents: [ev("e1", "platform.tenant_suspended", "Banyan Retail")],
};

describe("OverviewView", () => {
  it("shows counts only: the totals, each company's health, posture and the needs-attention list", async () => {
    const { container } = render(<OverviewView data={OVERVIEW} />);
    const kpis = screen.getByRole("region", { name: "Key figures" });
    for (const [label, value] of [["Companies", "3"], ["Suspended", "1"], ["Employees", "52"], ["Active users", "17"]] as const)
      expect(within(kpis).getByText(label).closest("div")?.textContent).toContain(value);
    const table = screen.getByRole("table", { name: "Company health" });
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(within(table).getByRole("row", { name: /Kestrel Labs/ }).textContent).toContain("First admin invited");
    expect(within(table).getByRole("row", { name: /Tidewater/ }).textContent).toContain("15 Dec 2026");
    const attention = screen.getByRole("region", { name: "Needs your attention" });
    expect(attention.textContent).toContain("Kestrel Labs: the first administrator hasn't accepted the invitation");
    expect(screen.getByRole("region", { name: "Platform security" }).textContent).toContain("2 of 2");
    expect(screen.getByRole("region", { name: "Recent platform activity" }).textContent).toContain("Company suspended");
    expect(screen.queryByText(/view as/i)).toBeNull();
    expect(container.textContent).not.toMatch(/@|licen|trial|plan|billing|branding/i);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when there are no companies yet", () => {
    render(<OverviewView data={{ ...OVERVIEW, companies: [], totals: { ...OVERVIEW.totals, companies: 0 } }} />);
    expect(screen.getByText("No companies yet")).toBeTruthy();
  });
});

function actions(over: Partial<CompaniesActions> = {}): CompaniesActions {
  return {
    create: vi.fn(async () => ({ kind: "ok" as const, tenant: t("9", "Northstar Labs", "active", "NSL") })),
    disableNetwork: vi.fn(async () => ({ kind: "ok" as const })),
    changeStatus: vi.fn(async (_id: string, to: "suspend" | "reactivate") => ({
      kind: "ok" as const,
      tenant: { ...COMPANIES[0]!, status: to === "suspend" ? ("suspended" as const) : ("active" as const), suspendedAt: to === "suspend" ? "2026-12-16T05:00:00Z" : null },
    })),
    reissue: vi.fn(async () => ({ kind: "ok" as const })),
    getLimits: vi.fn(async () => ({ kind: "ok" as const, limits: { state: "trial" as const, trialEndsOn: "2027-01-05", graceEndsOn: "2027-01-19", seatLimit: 50, seatsUsed: 42 } })),
    getDemoData: vi.fn(async () => ({ kind: "ok" as const, data: { state: "none" as const, steps: [], users: [], problem: null, startedAt: null, finishedAt: null } })),
    loadDemoData: vi.fn(async () => ({ kind: "error" as const })),
    setLimits: vi.fn(async () => ({ kind: "ok" as const, limits: { state: "none" as const, trialEndsOn: null, graceEndsOn: null, seatLimit: 60, seatsUsed: 42 } })),
    ...over,
  };
}

describe("CompaniesView", () => {
  it("offers demo data in a demo company's sheet only (D-86)", async () => {
    const act = actions();
    render(<CompaniesView companies={[COMPANIES[0]!, t("7", "Sahyadri Demo", "active", "SHY", true)]} health={[]} actions={act} />);
    await userEvent.click(screen.getByRole("button", { name: "Open Kestrel Labs" }));
    expect(screen.queryByRole("region", { name: "Demo data" })).toBeNull();
    expect(act.getDemoData).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Open Sahyadri Demo" }));
    expect(await screen.findByRole("region", { name: "Demo data" })).toBeTruthy();
    expect(act.getDemoData).toHaveBeenCalledWith("7");
  });

  it("filters by Active and Suspended only, and searches", async () => {
    const user = userEvent.setup();
    const { container } = render(<CompaniesView companies={COMPANIES} health={OVERVIEW.companies} actions={actions()} />);
    const seg = screen.getByRole("radiogroup", { name: "Status" });
    expect(within(seg).getAllByRole("radio").map((r) => r.textContent)).toEqual(["All3", "Active2", "Suspended1"]);
    expect(screen.queryByText(/trial/i)).toBeNull();
    await user.click(within(seg).getByRole("radio", { name: /Suspended/ }));
    const table = screen.getByRole("table", { name: "Companies" });
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    await user.click(within(seg).getByRole("radio", { name: /All/ }));
    await user.type(screen.getByRole("searchbox", { name: "Search companies" }), "tdw");
    expect(within(screen.getByRole("table", { name: "Companies" })).getAllByRole("row")).toHaveLength(2);
    await user.clear(screen.getByRole("searchbox", { name: "Search companies" }));
    await user.type(screen.getByRole("searchbox", { name: "Search companies" }), "zzz");
    expect(screen.getByText("Nothing matches")).toBeTruthy();
    // UX-B-049: said where the rows would be, as a status, not as a second card with an icon.
    expect(screen.getByText("Nothing matches").closest('[role="status"]')).not.toBeNull();
    expect(document.querySelector(".lucide-inbox")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the companies as cards", async () => {
    const user = userEvent.setup();
    render(<CompaniesView companies={COMPANIES} health={OVERVIEW.companies} actions={actions()} />);
    await user.click(screen.getByRole("radio", { name: "Cards" }));
    expect(screen.getByRole("list", { name: "Companies" }).querySelectorAll("li")).toHaveLength(3);
  });

  it("adds a company: the slug and prefix follow the name until edited, and the success says no address", async () => {
    const user = userEvent.setup();
    const a = actions();
    render(<CompaniesView companies={COMPANIES} health={OVERVIEW.companies} actions={a} />);
    await user.click(screen.getByRole("button", { name: "Add company" }));
    const form = screen.getByRole("dialog", { name: "Add company" });
    await user.click(within(form).getByRole("button", { name: "Add company" }));
    expect(within(form).getByText("Company name is required.")).toBeTruthy();
    expect(a.create).not.toHaveBeenCalled();
    await user.type(within(form).getByLabelText("Company name"), "Northstar Labs");
    expect((within(form).getByLabelText("Address name") as HTMLInputElement).value).toBe("northstar-labs");
    expect((within(form).getByLabelText("Employee ID prefix") as HTMLInputElement).value).toBe("NL");
    await user.clear(within(form).getByLabelText("Employee ID prefix"));
    await user.type(within(form).getByLabelText("Employee ID prefix"), "NSL");
    await user.type(within(form).getByLabelText("First administrator's name"), "Deepa Nair");
    await user.type(within(form).getByLabelText("First administrator's email"), "deepa@northstar.example");
    expect(within(form).getByText("The invitation is emailed. You never see its link.")).toBeTruthy();
    await user.click(within(form).getByRole("button", { name: "Add company" }));
    expect(a.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Northstar Labs", slug: "northstar-labs", employeeIdPrefix: "NSL", timezone: "Asia/Kolkata", adminEmail: "deepa@northstar.example" }),
    );
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    const status = await screen.findByRole("status", { name: "Northstar Labs created" });
    expect(status.textContent).toContain("invitation is emailed");
    expect(status.textContent).not.toContain("deepa@");
    expect(within(screen.getByRole("table", { name: "Companies" })).getByText("Northstar Labs")).toBeTruthy();
    // A new company's first administrator is invited, not active, until the overview says otherwise.
    await user.click(screen.getByRole("button", { name: "Open Northstar Labs" }));
    const sheet = screen.getByRole("dialog", { name: "Northstar Labs" });
    expect(sheet.textContent).toContain("Invited, not yet accepted");
    expect(within(sheet).getByRole("button", { name: "Re-issue invitation" })).toBeTruthy();
  });

  it("marks a company as Demo only when adding it, and shows Demo on its row, card and sheet (D-86)", async () => {
    const user = userEvent.setup();
    const a = actions();
    const companies = [...COMPANIES, t("4", "Sandbox Co", "active", "SBX", true)];
    const { container } = render(<CompaniesView companies={companies} health={OVERVIEW.companies} actions={a} />);
    const table = screen.getByRole("table", { name: "Companies" });
    const demoRow = within(table).getByText("Sandbox Co").closest("tr")!;
    expect(within(demoRow).getByText("Demo")).toBeTruthy();
    expect(within(within(table).getByText("Kestrel Labs").closest("tr")!).queryByText("Demo")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Open Sandbox Co" }));
    const sheet = screen.getByRole("dialog", { name: "Sandbox Co" });
    expect(sheet.textContent).toContain("Demo company");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("radio", { name: "Cards" }));
    const cards = screen.getByRole("list", { name: "Companies" });
    expect(within(within(cards).getByText("Sandbox Co").closest("li")!).getByText("Demo")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Add company" }));
    const form = screen.getByRole("dialog", { name: "Add company" });
    const box = within(form).getByRole("checkbox", { name: "Demo company" }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(within(form).getByText(/can receive demo data.*cannot be changed later/i)).toBeTruthy();
    await user.type(within(form).getByLabelText("Company name"), "Demo Labs");
    await user.type(within(form).getByLabelText("First administrator's name"), "Deepa Nair");
    await user.type(within(form).getByLabelText("First administrator's email"), "deepa@demo.example");
    await user.click(box);
    await user.click(within(form).getByRole("button", { name: "Add company" }));
    expect(a.create).toHaveBeenCalledWith(expect.objectContaining({ name: "Demo Labs", demo: true }));
    expect(await axeViolations(container)).toEqual([]);
  });

  it("puts a taken prefix on its field", async () => {
    const user = userEvent.setup();
    render(<CompaniesView companies={COMPANIES} health={OVERVIEW.companies} actions={actions({ create: vi.fn(async () => ({ kind: "taken" as const, field: "employeeIdPrefix" as const })) })} />);
    await user.click(screen.getByRole("button", { name: "Add company" }));
    const form = screen.getByRole("dialog", { name: "Add company" });
    await user.type(within(form).getByLabelText("Company name"), "Kestrel Two");
    await user.type(within(form).getByLabelText("First administrator's name"), "K R");
    await user.type(within(form).getByLabelText("First administrator's email"), "k@k.example");
    await user.click(within(form).getByRole("button", { name: "Add company" }));
    expect(within(form).getByText("Another company already uses this prefix.")).toBeTruthy();
  });

  it("opens a company's sheet, and suspends it only with a reason", async () => {
    const user = userEvent.setup();
    const a = actions();
    render(<CompaniesView companies={COMPANIES} health={OVERVIEW.companies} actions={a} />);
    await user.click(screen.getByRole("button", { name: "Open Kestrel Labs" }));
    const sheet = screen.getByRole("dialog", { name: "Kestrel Labs" });
    expect(within(sheet).getAllByRole("tab").map((x) => x.textContent)).toEqual(["Overview", "Settings"]);
    expect(within(sheet).queryByText(/view data|billing|branding/i)).toBeNull();
    await user.click(within(sheet).getByRole("button", { name: "Suspend company" }));
    const confirm = screen.getByRole("dialog", { name: "Suspend Kestrel Labs?" });
    expect(confirm.textContent).toContain("Everyone in the company is signed out and can't sign in. Their data is kept.");
    await user.click(within(confirm).getByRole("button", { name: "Suspend company" }));
    expect(within(confirm).getByText("Give a reason.")).toBeTruthy();
    expect(a.changeStatus).not.toHaveBeenCalled();
    await user.type(within(confirm).getByLabelText("Reason"), "Owner asked to pause");
    await user.click(within(confirm).getByRole("button", { name: "Suspend company" }));
    expect(a.changeStatus).toHaveBeenCalledWith("1", "suspend", "Owner asked to pause");
    expect((await screen.findByRole("status", { name: "Kestrel Labs suspended" })).textContent).toContain("Nobody can sign in. Data is kept.");
  });

  // Z-50a (D-33; IMP-359): the trial and seats, set by hand with a reason (no billing, X-24).
  it("shows a company's trial and seats, and changes them only with a reason", async () => {
    const user = userEvent.setup();
    const a = actions();
    render(<CompaniesView companies={COMPANIES} health={OVERVIEW.companies} actions={a} />);
    await user.click(screen.getByRole("button", { name: "Open Kestrel Labs" }));
    const sheet = screen.getByRole("dialog", { name: "Kestrel Labs" });
    const block = await within(sheet).findByRole("region", { name: "Trial and seats" });
    expect(a.getLimits).toHaveBeenCalledWith("1");
    expect(block.textContent).toContain("Trial until 5 Jan 2027");
    expect(block.textContent).toContain("42 of 50 seats used");
    await user.click(within(block).getByRole("button", { name: "Change trial and seats" }));
    const dialog = screen.getByRole("dialog", { name: "Trial and seats for Kestrel Labs" });
    expect((within(dialog).getByLabelText("Trial ends on") as HTMLInputElement).value).toBe("2027-01-05");
    await user.clear(within(dialog).getByLabelText("Trial ends on"));
    await user.clear(within(dialog).getByLabelText("Seat limit"));
    await user.type(within(dialog).getByLabelText("Seat limit"), "60");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Give a reason.")).toBeTruthy();
    expect(a.setLimits).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText("Reason"), "Converted to a paid plan");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(a.setLimits).toHaveBeenCalledWith("1", { trialEndsOn: null, seatLimit: 60, reason: "Converted to a paid plan" });
    expect(block.textContent).toContain("No trial");
    expect(block.textContent).toContain("42 of 60 seats used");
  });

  it("says when the trial is over: grace, then read-only", async () => {
    const user = userEvent.setup();
    const a = actions({ getLimits: vi.fn(async () => ({ kind: "ok" as const, limits: { state: "read_only" as const, trialEndsOn: "2026-11-01", graceEndsOn: "2026-11-15", seatLimit: null, seatsUsed: 3 } })) });
    render(<CompaniesView companies={COMPANIES} health={OVERVIEW.companies} actions={a} />);
    await user.click(screen.getByRole("button", { name: "Open Kestrel Labs" }));
    const block = await within(screen.getByRole("dialog", { name: "Kestrel Labs" })).findByRole("region", { name: "Trial and seats" });
    expect(block.textContent).toContain("Read-only since 16 Nov 2026");
    expect(block.textContent).toContain("3 seats used, no limit");
  });

  it("re-issues a pending first admin's invitation, and says when it can't", async () => {
    const user = userEvent.setup();
    const a = actions({ reissue: vi.fn(async () => ({ kind: "not_available" as const })) });
    render(<CompaniesView companies={COMPANIES} health={OVERVIEW.companies} actions={a} />);
    await user.click(screen.getByRole("button", { name: "Open Kestrel Labs" }));
    const sheet = screen.getByRole("dialog", { name: "Kestrel Labs" });
    expect(sheet.textContent).toContain("Invited, not yet accepted");
    await user.click(within(sheet).getByRole("button", { name: "Re-issue invitation" }));
    expect(a.reissue).toHaveBeenCalledWith("1");
    expect(within(sheet).getByRole("alert").textContent).toContain("Re-issue not available");
  });
});

describe("AuditView", () => {
  it("lists the platform's events with the admin, the action in words and the company", async () => {
    const { container } = render(
      <AuditView events={[ev("e1", "platform.tenant_created", "Kestrel Labs"), ev("e2", "platform.sign_in_failed", null)]} more={false} loadingMore={false} onMore={() => {}} />,
    );
    const table = screen.getByRole("table", { name: "Platform audit log" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[1]!.textContent).toContain("Ravi Menon");
    expect(rows[1]!.textContent).toContain("Company created");
    expect(rows[1]!.textContent).toContain("Kestrel Labs");
    expect(rows[2]!.textContent).toContain("Sign-in failed");
    expect(screen.getByText("Platform events never name a company's users.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
  it("offers more when there is another page", async () => {
    const user = userEvent.setup();
    const more = vi.fn();
    render(<AuditView events={[ev("e1", "platform.tenant_created", "K")]} more loadingMore={false} onMore={more} />);
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(more).toHaveBeenCalledOnce();
  });
});
