// The sidebar menu is the union of the user's permission codes
// (navigation-flows.md §2 and §4, candidate r1), limited to modules that are
// approved and in the contract (IMP-042). Menus never authorize: every API
// call checks again (Session.permissions, RBAC-004).
import { describe, expect, it } from "vitest";
import type { Schemas } from "@acube/api-client";
import { ALL_ROUTES, BUILT_ROUTES, buildMenu, MENU } from "./navigation";

type Grant = Schemas["PermissionGrant"];
const grant = (code: string): Grant =>
  ({ code, scope: "all", branchIds: [] }) as Grant;
// The permission rules are checked over the whole designed menu; which pages exist yet
// is a separate filter, tested below.
const shape = (codes: string[]) =>
  buildMenu(codes.map(grant), ALL_ROUTES).map((s) => [
    s.id,
    s.items.map((i) => i.id),
  ]);

describe("buildMenu", () => {
  it("gives every user the employee portal, dashboard first", () => {
    expect(shape([])).toEqual([
      [
        "my-workspace",
        [
          "dashboard",
          "attendance",
          "leave",
          "timesheets",
          "my-projects",
          "holidays",
        ],
      ],
      ["my-records", ["my-profile", "my-payroll", "my-loans", "my-reimbursements", "my-assets", "my-announcements", "my-policies"]],
      // Everyone raises tickets and follows their own (IMP-118; navigation-flows.md §4), and has an
      // appraisal (IMP-183).
      ["support", ["helpdesk", "appraisals"]],
    ]);
  });

  it("shows the help desk queue to any queue's handler and its settings to settings managers (IMP-118)", () => {
    for (const code of ["helpdesk.it.handle", "helpdesk.hr.handle", "helpdesk.payroll.handle", "helpdesk.facilities.handle", "helpdesk.reports.handle"])
      expect(shape([code])).toContainEqual(["support", ["helpdesk", "helpdesk-queue", "appraisals"]]);
    expect(shape(["organization.settings.manage"])).toContainEqual(["support", ["helpdesk", "helpdesk-settings", "appraisals"]]);
    expect(shape(["helpdesk.it.handle", "organization.settings.manage"])).toContainEqual(["support", ["helpdesk", "helpdesk-queue", "helpdesk-settings", "appraisals"]]);
    const items = MENU.flatMap((s) => s.items);
    expect(items.find((i) => i.id === "helpdesk")).toMatchObject({ label: "Help desk", href: "/helpdesk" });
    expect(items.find((i) => i.id === "helpdesk-queue")).toMatchObject({ label: "Ticket queue", href: "/helpdesk/queue" });
    expect(items.find((i) => i.id === "helpdesk-settings")).toMatchObject({ label: "Help desk settings", href: "/helpdesk/settings" });
    expect(MENU.find((s) => s.id === "support")?.label).toBe("Support & growth");
  });

  it("shows Integrations to settings managers, with the page built (IMP-151)", () => {
    expect(shape(["organization.settings.manage"]).find(([s]) => s === "administration")?.[1]).toContain("integrations");
    expect(shape(["organization.settings.view"])).toContainEqual(["administration", ["settings"]]);
    const items = MENU.flatMap((s) => s.items);
    expect(items.find((i) => i.id === "integrations")).toMatchObject({ label: "Integrations", href: "/admin/integrations" });
    expect(ALL_ROUTES.has("/admin/integrations")).toBe(true);
    // The page is for all-branch holders only (Codex, IMP-151): a branch-scoped grant does not show it.
    const branch = { code: "organization.settings.manage", scope: "branch", branchIds: ["b1"] } as Grant;
    expect(buildMenu([branch], ALL_ROUTES).flatMap((s) => s.items.map((i) => i.id))).not.toContain("integrations");
  });
  it("shows Policy settings to all-branch holders of a settings permission (IMP-152)", () => {
    // IMP-159: Admin › Approvals follows Policy settings for an org admin. Timesheet settings
    // (IMP-161) follows for a holder of timesheets.settings.manage: since Z-34b (D-23 (4)) its own
    // permission, which org admins hold by default, so organization.settings.manage alone no longer
    // shows it (the rule changed; this list was updated with it).
    expect(shape(["organization.settings.manage"])).toContainEqual([
      "administration",
      ["integrations", "policy-settings", "approval-settings"],
    ]);
    expect(shape(["organization.settings.manage", "timesheets.settings.manage"])).toContainEqual([
      "administration",
      ["integrations", "policy-settings", "approval-settings", "timesheet-settings"],
    ]);
    expect(shape(["attendance.manage"]).find(([s]) => s === "administration")?.[1]).toEqual(["policy-settings"]);
    expect(shape(["payroll.settings.manage"]).find(([s]) => s === "administration")?.[1]).toEqual(["policy-settings"]);
    // IMP-168: IT owns the assets area (accessory categories).
    expect(shape(["assets.manage"]).find(([s]) => s === "administration")?.[1]).toEqual(["policy-settings"]);
    const items = MENU.flatMap((s) => s.items);
    expect(items.find((i) => i.id === "policy-settings")).toMatchObject({ label: "Policy settings", href: "/admin/policy-settings" });
    expect(ALL_ROUTES.has("/admin/policy-settings")).toBe(true);
    const branch = { code: "attendance.manage", scope: "branch", branchIds: ["b1"] } as Grant;
    expect(buildMenu([branch], ALL_ROUTES).flatMap((s) => s.items.map((i) => i.id))).not.toContain("policy-settings");
    // IMP-159: Admin › Approvals for an org admin or all-branch HR, never branch HR.
    expect(shape(["leave.manage"]).find(([s]) => s === "administration")?.[1]).toContain("approval-settings");
    expect(items.find((i) => i.id === "approval-settings")).toMatchObject({ label: "Approval settings", href: "/admin/approvals" });
    expect(ALL_ROUTES.has("/admin/approvals")).toBe(true);
    const branchHr = { code: "leave.manage", scope: "branch", branchIds: ["b1"] } as Grant;
    expect(buildMenu([branchHr], ALL_ROUTES).flatMap((s) => s.items.map((i) => i.id))).not.toContain("approval-settings");
    // Z-34b (D-23 (4)): Timesheet settings for an all-branch holder of timesheets.settings.manage
    // (org admins and HR by default), never through leave.manage any more, never branch-scoped.
    expect(shape(["leave.manage"]).find(([s]) => s === "administration")?.[1]).not.toContain("timesheet-settings");
    expect(shape(["timesheets.settings.manage"]).find(([s]) => s === "administration")?.[1]).toEqual(["policy-settings", "timesheet-settings"]);
    const branchTs = { code: "timesheets.settings.manage", scope: "branch", branchIds: ["b1"] } as Grant;
    expect(buildMenu([branchTs], ALL_ROUTES).flatMap((s) => s.items.map((i) => i.id))).not.toContain("timesheet-settings");
    expect(items.find((i) => i.id === "timesheet-settings")).toMatchObject({ label: "Timesheet settings", href: "/timesheets/settings" });
    expect(ALL_ROUTES.has("/timesheets/settings")).toBe(true);
    expect(buildMenu([branchHr], ALL_ROUTES).flatMap((s) => s.items.map((i) => i.id))).not.toContain("timesheet-settings");
  });
  // The scope sweep of 2026-12-24: these pages' reads and writes need the code for every branch
  // (payroll needAll, announcements needManage, accessories, help desk settings), so a
  // branch-limited holder is not offered them; branch-scoped asset pages stay.
  it("offers all-branch pages only to all-branch holders", () => {
    const ids = (code: string, scope: "all" | "branch") =>
      buildMenu([{ code, scope, branchIds: scope === "branch" ? ["b1"] : [] } as Grant], ALL_ROUTES).flatMap((s) => s.items.map((i) => i.id));
    const pages: [string, string[]][] = [
      ["payroll.runs.view", ["payroll-runs", "payroll-reports"]],
      ["payroll.runs.manage", ["payroll-runs", "tax-declarations", "payroll-reimbursements", "payroll-reports"]],
      ["payroll.salary.view", ["salary-structures", "tax-declarations", "proof-verification", "payroll-loans", "payroll-reimbursements", "payroll-reports", "payroll-settings"]],
      ["payroll.settings.manage", ["payroll-settings"]],
      ["payroll.statutory.confirm", ["payroll-settings"]],
      ["announcements.manage", ["hr-announcements"]],
      ["organization.settings.manage", ["helpdesk-settings"]],
      ["assets.manage", ["asset-accessories"]],
      ["assets.view", ["asset-accessories"]],
    ];
    for (const [code, want] of pages) {
      for (const id of want) {
        expect(ids(code, "all"), `${code} all`).toContain(id);
        expect(ids(code, "branch"), `${code} branch`).not.toContain(id);
      }
    }
    for (const id of ["asset-inventory", "asset-requests", "asset-licences"]) expect(ids("assets.manage", "branch")).toContain(id);
  });
  it("adds a section only when the user may use one of its items", () => {
    expect(shape(["approvals.decide"]).map(([id]) => id)).toEqual([
      "my-workspace",
      "my-records",
      "support",
      "team",
    ]);
    // Leave (S10): HR's leave.manage shows Approvals (the fallback approver) and Leave policy.
    // Team leave (IMP-073) follows Approvals.
    // Z-32c (D-01, D-22b (8)): Team attendance follows Team leave, for the same people (updated
    // from the lists before Z-32c, which had no team attendance page).
    expect(shape(["leave.manage"])).toContainEqual(["team", ["approvals", "team-leave", "team-attendance"]]);
    // IMP-161: Team timesheets (reopening an approved week) follows for approvers only.
    expect(shape(["approvals.decide"])).toContainEqual(["team", ["approvals", "team-leave", "team-attendance", "team-timesheets"]]);
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "team-attendance")).toMatchObject({ label: "Team attendance", href: "/team/attendance" });
    expect(ALL_ROUTES.has("/team/attendance")).toBe(true);
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "team-timesheets")).toMatchObject({ label: "Team timesheets", href: "/team/timesheets" });
    expect(ALL_ROUTES.has("/team/timesheets")).toBe(true);
    expect(shape(["leave.view"])).toContainEqual(["people", ["leave-policy"]]);
    // Attendance (S9): attendance.view shows the corrections list under People.
    expect(shape(["attendance.view"])).toContainEqual([
      "people",
      ["attendance-corrections"],
    ]);
    // Timesheets (S12): timesheets.view shows everyone's weeks under People.
    expect(shape(["timesheets.view"])).toContainEqual([
      "people",
      ["timesheet-weeks"],
    ]);
    // Assets (S13): either asset code shows the inventory, requests and accessories (IMP-169) under Operations,
    // and software licences since Z-37b (D-27 (6)).
    expect(shape(["assets.view"])).toContainEqual([
      "operations",
      ["asset-inventory", "asset-requests", "asset-accessories", "asset-licences"],
    ]);
    expect(shape(["assets.manage"])).toContainEqual([
      "operations",
      ["asset-inventory", "asset-requests", "asset-accessories", "asset-licences"],
    ]);
    // Reports (S14): reports.view shows Reports first under Insights.
    // The people overview (IMP-072) comes first under People for the same code.
    expect(shape(["reports.view", "employees.directory.view"])).toContainEqual([
      "people",
      ["people-overview", "employees"],
    ]);
    // The overview page also needs the directory, so reports.view alone does not show it
    // (CL-OV-1 #8): the item carries an all-of rule beside its any-of rule.
    expect(shape(["reports.view"]).flat(2)).not.toContain("people-overview");
    expect(shape(["reports.view", "audit.view"])).toContainEqual([
      "insights",
      ["reports", "audit-log"],
    ]);
    for (const code of ["payroll.runs.view", "payroll.runs.approve"])
      expect(shape([code])).toContainEqual(["payroll", ["payroll-runs", "payroll-reports"]]);
    // Tax declarations (IMP-106): salary readers, and run managers, whose computing reads them.
    // Reimbursements (IMP-113): salary readers and run managers, the API's rule for the list.
    expect(shape(["payroll.runs.manage"])).toContainEqual(["payroll", ["payroll-runs", "tax-declarations", "payroll-reimbursements", "payroll-reports", "statutory-filings"]]);
    // Statutory filings (IMP-179; Statutory.dc.html): all-branch run managers only, the API's rule.
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "statutory-filings")).toMatchObject({ label: "Statutory filings", href: "/payroll/statutory", allBranches: true });
    // Loans and advances (IMP-109): salary readers, the API's rule.
    for (const code of ["payroll.salary.view", "payroll.salary.manage"])
      expect(shape([code])).toContainEqual(["payroll", ["salary-structures", "tax-declarations", "proof-verification", "payroll-loans", "payroll-reimbursements", "payroll-reports", "payroll-settings"]]);
    // Proof verification (IMP-138; ProofVerification.dc.html, sidebar "Proof verification"):
    // salary readers only; run managers read verified amounts in runs, never the proofs (IMP-137).
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "proof-verification")).toMatchObject({ label: "Proof verification", href: "/payroll/proofs", icon: "SquareCheck" });
    expect(shape(["payroll.settings.manage"])).toContainEqual(["payroll", ["payroll-settings"]]);
    // The project manager dashboard (IMP-132; PMDashboard.dc.html) first, then Projects.
    // Z-40c2 (D-24 (6)): Project utilisation joined after the dashboard, for the same codes.
    expect(shape(["projects.master.view"])).toContainEqual([
      "team",
      ["pm-dashboard", "project-utilisation", "projects"],
    ]);
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "pm-dashboard")).toMatchObject({ label: "Project dashboard", href: "/pm", icon: "ChartNoAxesCombined" });
    // The resource planner (IMP-141; Resources.dc.html, `"sliders`"): project readers who also read
    // assignments (a team-only holder of assignments.view is refused by the API, so not offered).
    expect(shape(["projects.master.view", "projects.assignments.view"])).toContainEqual(["team", ["pm-dashboard", "project-utilisation", "resource-planner", "projects"]]);
    expect(shape(["projects.assignments.view"])).not.toContainEqual(["team", ["resource-planner"]]);
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "resource-planner")).toMatchObject({ label: "Resource planner", href: "/team/resources", icon: "SlidersVertical" });
    // D-61 (d): HR who manage assignments answer project managers' staffing requests.
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "staffing-requests")).toMatchObject({ label: "Staffing requests", href: "/projects/staffing-requests", icon: "UserSearch" });
    expect(shape(["projects.assignments.manage"]).flatMap(([, ids]) => ids)).toContain("staffing-requests");
    expect(shape(["projects.master.view"]).flatMap(([, ids]) => ids)).not.toContain("staffing-requests");
    expect(BUILT_ROUTES).toContain("/projects/staffing-requests");
    // Announcements (IMP-116): HR writes them under Organisation with announcements.manage.
    expect(shape(["announcements.manage"])).toContainEqual(["organisation", ["hr-announcements"]]);
    expect(shape(["organization.structure.view", "holidays.calendar.manage", "announcements.manage"])).toContainEqual([
      "organisation",
      ["branches", "holiday-calendar", "hr-announcements"],
    ]);
    // Policies (IMP-177): HR publishes them under Organisation with policies.manage for every branch,
    // and the policy settings page shows the area to its owner; a branch-limited holder sees neither.
    expect(shape(["announcements.manage", "policies.manage"])).toContainEqual(["organisation", ["hr-announcements", "hr-policies"]]);
    expect(buildMenu(["policies.manage"].map(grant)).flatMap((s) => s.items.map((i) => i.id))).toContain("policy-settings");
    const branchPolicies = { code: "policies.manage", scope: "branch", branchIds: ["b1"] } as Grant;
    const ids = buildMenu([branchPolicies]).flatMap((s) => s.items.map((i) => i.id));
    expect(ids).not.toContain("hr-policies");
    expect(ids).not.toContain("policy-settings");
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "my-policies")).toMatchObject({ label: "Policies", href: "/policies", icon: "Book" }); // the design's handbook icon (UX-A-002)
  });

  it("shows Appraisals to everyone and HR's appraisals under People to appraisals.manage (IMP-183)", () => {
    const items = MENU.flatMap((s) => s.items);
    expect(items.find((i) => i.id === "appraisals")).toMatchObject({ label: "Appraisals", href: "/appraisals", icon: "Star" }); // the design's appraisal icon (UX-A-002)
    expect(items.find((i) => i.id === "appraisals")?.anyOf).toBeUndefined();
    expect(shape(["appraisals.manage"]).find(([id]) => id === "people")?.[1]).toContain("hr-appraisals");
    expect(shape([]).find(([id]) => id === "people")).toBeUndefined();
    // Branch HR signs off the people they cover, so the HR item shows for a branch grant too; the
    // policy settings page (the area's lock and versions) needs all branches.
    const branch = { code: "appraisals.manage", scope: "branch", branchIds: ["b1"] } as Grant;
    const ids = buildMenu([branch]).flatMap((s) => s.items.map((i) => i.id));
    expect(ids).toContain("hr-appraisals");
    expect(ids).not.toContain("policy-settings");
    expect(buildMenu(["appraisals.manage"].map(grant)).flatMap((s) => s.items.map((i) => i.id))).toContain("policy-settings");
    expect(BUILT_ROUTES).toContain("/appraisals");
    expect(BUILT_ROUTES).toContain("/hr/appraisals");
  });

  it("shows HR's Onboarding under People to each onboarding code (IMP-122)", () => {
    expect(shape(["employees.directory.view", "onboarding.manage"])).toContainEqual(["people", ["employees", "hr-onboarding"]]);
    // IT ticks IT's items and payroll reads the payroll items on the same page (IMP-121).
    for (const code of ["onboarding.it", "onboarding.view"]) expect(shape([code])).toContainEqual(["people", ["hr-onboarding"]]);
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "hr-onboarding")?.href).toBe("/hr/onboarding");
  });

  it("shows Exits & settlement under People after Onboarding to exit managers and the IT and finance clearers (IMP-126)", () => {
    expect(shape(["employees.directory.view", "onboarding.manage", "exits.manage"])).toContainEqual(["people", ["employees", "hr-onboarding", "hr-exits"]]);
    for (const code of ["exits.clear.it", "exits.clear.finance"]) expect(shape([code])).toContainEqual(["people", ["hr-exits"]]);
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "hr-exits")).toMatchObject({ label: "Exits & settlement", href: "/hr/exits", icon: "LogOut" });
    expect(buildMenu(["exits.manage"].map(grant)).flatMap((s) => s.items.map((i) => i.href))).toContain("/hr/exits");
  });

  it("shows the joiner's own Onboarding in My records only while they are joining (IMP-122)", () => {
    const records = (joining?: boolean) =>
      buildMenu([], ALL_ROUTES, joining === undefined ? undefined : { joining })
        .find((s) => s.id === "my-records")!
        .items.map((i) => i.id);
    expect(records()).not.toContain("my-onboarding");
    expect(records(false)).not.toContain("my-onboarding");
    expect(records(true)).toEqual(["my-onboarding", "my-profile", "my-payroll", "my-loans", "my-reimbursements", "my-assets", "my-announcements", "my-policies"]);
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "my-onboarding")?.href).toBe("/onboarding");
  });

  // Z-27f (owner decision D-14 (3)): a former employee's read-only access reaches their records and
  // payslips only; the API refuses everything else to such a session.
  it("gives a former employee their records and payroll only (Z-27f)", () => {
    const menu = buildMenu([], ALL_ROUTES, { former: true });
    expect(menu.map((s) => [s.id, s.items.map((i) => i.id)])).toEqual([["my-records", ["former-records", "my-payroll"]]]);
    expect(buildMenu([], ALL_ROUTES).flatMap((s) => s.items.map((i) => i.id))).not.toContain("former-records");
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "former-records")).toMatchObject({ label: "Your records", href: "/former", icon: "FolderArchive" });
    expect(BUILT_ROUTES).toContain("/former");
    // Grants a former employee may still hold add nothing.
    expect(buildMenu(["exits.manage", "approvals.decide"].map(grant), ALL_ROUTES, { former: true, managesTeam: true })).toEqual(menu);
  });

  it("shows My team in Team to a reporting manager only, with no grant (D-01, Z-11)", () => {
    const team = (managesTeam?: boolean) =>
      (buildMenu([], ALL_ROUTES, managesTeam === undefined ? undefined : { managesTeam }).find((s) => s.id === "team")?.items ?? []).map((i) => i.id);
    expect(team()).not.toContain("my-team");
    expect(team(false)).not.toContain("my-team");
    // Z-40c1 (D-24 (6)): Team reports joined My team as a manager's item with no grant.
    expect(team(true)).toEqual(["my-team", "team-reports"]);
    expect(MENU.flatMap((s) => s.items).find((i) => i.id === "my-team")).toMatchObject({ label: "My team", href: "/team/members", icon: "UsersRound" });
    // The item comes first in Team, before Approvals.
    expect(buildMenu(["approvals.decide"].map(grant), ALL_ROUTES, { managesTeam: true }).find((s) => s.id === "team")!.items[0]!.id).toBe("my-team");
  });

  it("counts unread announcements on the reader's item only (IMP-116)", () => {
    const items = MENU.flatMap((s) => s.items);
    expect(items.filter((i) => i.count).map((i) => [i.id, i.count])).toEqual([["my-announcements", "announcements"]]);
    expect(items.find((i) => i.id === "my-announcements")?.href).toBe("/announcements");
    expect(items.find((i) => i.id === "hr-announcements")?.href).toBe("/hr/announcements");
  });

  it("is the union of all grants, in the specified section order", () => {
    const all = MENU.flatMap((s) => s.items.flatMap((i) => i.anyOf ?? []));
    expect(shape(all).map(([id]) => id)).toEqual([
      "my-workspace",
      "my-records",
      "support",
      "team",
      "people",
      "organisation",
      "payroll",
      "operations",
      "insights",
      "administration",
    ]);
  });

  it("shows an item once, in the first section it belongs to", () => {
    const ids = buildMenu(
      MENU.flatMap((s) => s.items.flatMap((i) => i.anyOf ?? [])).map(grant),
    ).flatMap((s) => s.items.map((i) => i.href));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("counts a branch-scoped grant like any other", () => {
    const g = {
      code: "employees.directory.view",
      scope: "branch",
      branchIds: ["0190a0a0-0000-7000-8000-000000000001"],
    } as Grant;
    expect(buildMenu([g], ALL_ROUTES).map((s) => s.id)).toContain("people");
  });

  it("ignores codes it does not know", () => {
    expect(shape(["nonsense.code"])).toEqual(shape([]));
  });

  it("lists no reserved or unapproved module", () => {
    const hrefs = MENU.flatMap((s) => s.items.map((i) => i.href));
    // Attendance and timesheets left this list on 2026-12-11 (IMP-067, IMP-068), and assets on
    // 2026-12-12 (IMP-069), reports on 2026-12-12 (IMP-070), and payroll on 2026-12-12
    // (IMP-081), reimbursements on 2026-12-15 (IMP-113) and the help desk on 2026-12-15 (IMP-118,
    // BR-HELP-001), on provisional rules.
    for (const blocked of [
      "/wfh",
    ])
      expect(
        hrefs.some((h) => h === blocked || h.startsWith(blocked + "/")),
      ).toBe(false);
  });

  it("uses only permission codes from the contract catalogue, and a unique icon per item", async () => {
    const { readFileSync } = await import("node:fs");
    const contract = JSON.parse(
      readFileSync(
        `${process.cwd()}/../api/internal/contract/openapi.json`,
        "utf8",
      ), // vitest runs in apps/web
    ) as { "x-acube-permission-catalogue": Record<string, unknown> };
    const catalogue = new Set(
      Object.keys(contract["x-acube-permission-catalogue"]),
    );
    const items = MENU.flatMap((s) => s.items);
    for (const i of items)
      for (const c of [...(i.anyOf ?? []), ...(i.allOf ?? [])])
        expect(catalogue.has(c), c).toBe(true);
    expect(new Set(items.map((i) => i.icon)).size).toBe(items.length);
  });

  it("links only to pages that exist, so no link leads to a missing page (KL-69)", () => {
    const every = MENU.flatMap((s) =>
      s.items.flatMap((i) => i.anyOf ?? []),
    ).map(grant);
    const hrefs = buildMenu(every, new Set(["/", "/admin/settings"])).flatMap(
      (s) => s.items.map((i) => i.href),
    );
    expect(hrefs).toEqual(["/", "/admin/settings"]);
    // The default is the routes built today.
    const built = buildMenu(every).flatMap((s) => s.items.map((i) => i.href));
    expect(built).toContain("/team/approvals");
    expect(built).toContain("/leave");
    expect(built).toContain("/hr/leave");
    expect(built).toContain("/me/projects");
    expect(built).toContain("/pm");
    expect(built).toContain("/team/resources");
    expect(built).toContain("/organisation/structure");
    expect(built).toContain("/announcements");
    expect(built).toContain("/hr/announcements");
    expect(built).toContain("/hr/onboarding");
    expect(built).toContain("/helpdesk");
    expect(built).toContain("/helpdesk/queue");
    expect(built).toContain("/helpdesk/settings");
    expect(buildMenu(every, undefined, { joining: true }).flatMap((s) => s.items.map((i) => i.href))).toContain("/onboarding");
  });
});
