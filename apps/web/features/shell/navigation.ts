// The sidebar menu (navigation-flows.md §4, candidate r1; icons from the design export of
// 2026-12-12, Main.dc.html NAVSETS, where it names one (UX-A-002); otherwise
// 04-components/nav-icons.csv). Only modules that are approved and in the
// contract are listed (IMP-042). Reserved modules (work from home and the rest) are
// absent until their business rules are approved; payroll joined on provisional rules
// on 2026-12-12 (IMP-081), and claims (IMP-113) and the help desk (IMP-118) on
// 2026-12-15. Platform administration is a separate
// zone with its own shell.
//
// The menu is a convenience, never authorization: the API checks every call.
import type { Schemas } from "@acube/api-client";

export type IconName =
  | "AppWindow"
  | "FolderArchive"
  | "LayoutDashboard"
  | "TrendingUp"
  | "Calendar"
  | "CalendarCheck"
  | "FolderKanban"
  | "TreePalm"
  | "CircleUser"
  | "ListChecks"
  | "Briefcase"
  | "Users"
  | "Network"
  | "CalendarDays"
  | "ScrollText"
  | "ShieldUser"
  | "Settings"
  | "Plug"
  | "Clock"
  | "History"
  | "FileSpreadsheet"
  | "ClipboardCheck"
  | "MonitorSmartphone"
  | "Wallet"
  | "HandCoins"
  | "Receipt"
  | "ReceiptIndianRupee"
  | "Megaphone"
  | "Newspaper"
  | "BookOpen"
  | "BookOpenCheck"
  | "Package"
  | "Mouse"
  | "RefreshCw"
  | "ChartColumn"
  | "ChartColumnBig"
  | "Percent"
  | "Gauge"
  | "CalendarRange"
  | "FileText"
  | "IndianRupee"
  | "Layers"
  | "ReceiptText"
  | "Scale"
  | "UserPlus"
  | "UserSearch"
  | "ListTodo"
  | "LifeBuoy"
  | "Inbox"
  | "SlidersHorizontal"
  | "SlidersVertical"
  | "Timer"
  | "UserRoundCheck"
  | "FileClock"
  | "CalendarClock"
  | "LogOut"
  | "SquareCheck"
  | "ChartNoAxesCombined"
  | "FileSliders"
  | "FileCheck"
  | "Award"
  | "Star"
  | "Eraser"
  | "UsersRound"
  | "ClipboardList"
  | "SquareKanban"
  | "Ticket"
  | "Book"
  | "CircleCheckBig"
  | "Building2"
  | "Stamp"
  | "ShieldCheck";

export interface MenuItem {
  id: string;
  label: string;
  href: string;
  icon: IconName;
  /** Permission codes, any of which shows the item. Absent: every signed-in user. */
  anyOf?: string[];
  /** Permission codes the item needs as well, every one of them. Absent: none. */
  allOf?: string[];
  /** The item's codes count only when held for all branches (the page needs scope `all`). */
  allBranches?: true;
  /** A count the sidebar shows beside the label (IMP-116: unread announcements). */
  count?: "announcements";
  /**
   * Shown only while the signed-in person's own record is joining (IMP-122: the joiner's
   * Onboarding). The session carries no employee status, so the sidebar asks the API
   * (features/onboarding/joining.ts) and builds the menu with `joining`.
   * "manager": shown to someone with a current direct report (the session's managesTeam; D-01).
   */
  when?: "joining" | "manager" | "former";
  /**
   * Z-27f (owner decision D-14 (3)): also in a former employee's menu, whose read-only access
   * reaches only their own records; `when: "former"` items are in that menu alone.
   */
  former?: true;
}

export interface MenuSection {
  id: string;
  label: string;
  items: MenuItem[];
}

export const MENU: MenuSection[] = [
  {
    id: "my-workspace",
    label: "My workspace",
    items: [
      {
        id: "dashboard",
        label: "Dashboard",
        href: "/",
        icon: "LayoutDashboard",
      },
      {
        id: "attendance",
        label: "Attendance",
        href: "/attendance",
        icon: "Clock",
      },
      {
        id: "leave",
        label: "Leave",
        href: "/leave",
        icon: "Calendar",
      },
      {
        id: "timesheets",
        label: "Timesheets",
        href: "/timesheets",
        icon: "ClipboardList",
      },
      {
        id: "my-projects",
        label: "My projects",
        href: "/me/projects",
        icon: "SquareKanban",
      },
      {
        id: "holidays",
        label: "Holidays",
        href: "/holidays",
        icon: "TreePalm",
      },
    ],
  },
  {
    id: "my-records",
    label: "My records",
    items: [
      {
        // Z-27f: a former employee's landing page: their exit documents and where their payslips are.
        id: "former-records",
        label: "Your records",
        href: "/former",
        icon: "FolderArchive",
        when: "former",
      },
      {
        // The joiner's own checklist (Onboarding.dc.html "New joiner's view"; IMP-122), only
        // while they are joining. One icon per item: HR's Onboarding keeps the design's user-plus.
        id: "my-onboarding",
        label: "Onboarding",
        href: "/onboarding",
        icon: "ListTodo",
        when: "joining",
      },
      {
        id: "my-profile",
        label: "My profile",
        href: "/me/profile",
        icon: "CircleUser",
      },
      {
        id: "my-payroll",
        label: "Payroll",
        href: "/me/payroll",
        icon: "FileText",
        former: true,
      },
      {
        id: "my-loans",
        label: "Loans & gratuity",
        href: "/loans",
        icon: "Wallet",
      },
      {
        id: "my-reimbursements",
        label: "Reimbursements",
        href: "/reimbursements",
        icon: "Ticket",
      },
      {
        id: "my-assets",
        label: "My assets",
        href: "/me/assets",
        icon: "MonitorSmartphone",
      },
      {
        // Everyone's reader (IMP-116, a project addition), with the unread count. The design's
        // megaphone stays with HR's item, one icon per item.
        id: "my-announcements",
        label: "Announcements",
        href: "/announcements",
        icon: "Newspaper",
        count: "announcements",
      },
      {
        // Everyone's policies (Handbook.dc.html, "Employee handbook" in My records; IMP-177): the handbook and
        // policies as PDFs, and the acknowledgement of each new version.
        id: "my-policies",
        label: "Policies",
        href: "/policies",
        icon: "Book",
      },
    ],
  },
  {
    // Support & growth (navigation-flows.md §4; Tickets.dc.html nav L1754): the help desk for
    // everyone (IMP-118). The design puts each queue in its role's section (Operations, Organisation,
    // People); one person may handle several queues and has their own tickets too, so the queue and
    // its settings sit here beside "Help desk" (recorded).
    id: "support",
    label: "Support & growth",
    items: [
      {
        id: "helpdesk",
        label: "Help desk",
        href: "/helpdesk",
        icon: "LifeBuoy",
      },
      {
        id: "helpdesk-queue",
        label: "Ticket queue",
        href: "/helpdesk/queue",
        icon: "Inbox",
        anyOf: ["helpdesk.it.handle", "helpdesk.hr.handle", "helpdesk.payroll.handle", "helpdesk.facilities.handle", "helpdesk.reports.handle"],
      },
      {
        id: "helpdesk-settings",
        label: "Help desk settings",
        href: "/helpdesk/settings",
        icon: "SlidersHorizontal",
        anyOf: ["organization.settings.manage"],
        // Scope sweep 2026-12-24: the API needs the code for every branch.
        allBranches: true,
      },
      {
        // Everyone's appraisal (Appraisals.dc.html; IMP-183; owner decision 2026-12-16 item 23): their own
        // self-review and rating, and the ratings they give as an appraiser.
        id: "appraisals",
        label: "Appraisals",
        href: "/appraisals",
        icon: "Star",
      },
    ],
  },
  {
    id: "team",
    label: "Team",
    items: [
      {
        // The manager's team view (D-01, Z-11): direct reports, no grant needed.
        id: "my-team",
        label: "My team",
        href: "/team/members",
        icon: "UsersRound",
        when: "manager",
      },
      {
        // Z-40c1 (owner decision D-24 (6)): leave, attendance and timesheet hours for the direct
        // reports, as the company reports count them. No grant; the design draws no such page.
        id: "team-reports",
        label: "Team reports",
        href: "/team/reports",
        icon: "ChartColumnBig",
        when: "manager",
      },
      {
        id: "approvals",
        label: "Approvals",
        href: "/team/approvals",
        icon: "CircleCheckBig",
        anyOf: ["approvals.decide", "leave.manage"],
      },
      {
        id: "team-leave",
        label: "Team leave",
        href: "/team/leave",
        icon: "CalendarRange",
        anyOf: ["approvals.decide", "leave.manage"],
      },
      {
        // Z-32c (owner decisions D-01, D-22b (8)): direct reports' month in counts. The design draws
        // no such page; it follows Team leave, for the same people.
        id: "team-attendance",
        label: "Team attendance",
        href: "/team/attendance",
        icon: "UserRoundCheck",
        anyOf: ["approvals.decide", "leave.manage"],
      },
      {
        // IMP-161: direct reports' timesheet weeks, late and overdue marks, and reopening an approved
        // week with a reason. The design draws no such page (recorded in DECISIONS).
        id: "team-timesheets",
        label: "Team timesheets",
        href: "/team/timesheets",
        icon: "FileClock",
        anyOf: ["approvals.decide"],
      },
      {
        // The project manager dashboard (PMDashboard.dc.html; IMP-132): a week of the projects the
        // caller covers. The design puts it as a manager's "Dashboard"; here it sits with Projects.
        id: "pm-dashboard",
        label: "Project dashboard",
        href: "/pm",
        icon: "ChartNoAxesCombined",
        anyOf: ["projects.master.view"],
      },
      {
        // Z-40c2 (owner decision D-24 (6)): utilisation and hours for the people on the projects the
        // viewer manages. The design draws no such page; it follows the Reports page's utilisation.
        id: "project-utilisation",
        label: "Project utilisation",
        href: "/pm/utilisation",
        icon: "Percent",
        anyOf: ["projects.master.view", "projects.master.manage"],
      },
      {
        // The resource planner (Resources.dc.html, sliders; IMP-141): project readers who read
        // assignments. A holder of assignments.view alone (team scope) is refused by the API.
        id: "resource-planner",
        label: "Resource planner",
        href: "/team/resources",
        icon: "SlidersVertical",
        anyOf: ["projects.assignments.view"],
        allOf: ["projects.master.view"],
      },
      {
        // D-61 (d) (KL-87): project managers' "Request a person", answered by HR who manage
        // project assignments. The design draws only the request; the queue follows its cards.
        id: "staffing-requests",
        label: "Staffing requests",
        href: "/projects/staffing-requests",
        icon: "UserSearch",
        anyOf: ["projects.assignments.manage"],
      },
      {
        id: "projects",
        label: "Projects",
        href: "/projects",
        icon: "Briefcase",
        anyOf: ["projects.master.view"],
      },
    ],
  },
  {
    id: "people",
    label: "People",
    items: [
      {
        id: "people-overview",
        label: "People overview",
        href: "/hr",
        icon: "Gauge",
        anyOf: ["reports.view"],
        allOf: ["employees.directory.view"],
      },
      {
        id: "employees",
        label: "Employees",
        href: "/hr/employees",
        icon: "Users",
        anyOf: ["employees.directory.view", "employees.records.view"],
      },
      {
        // HR's pipeline (Onboarding.dc.html, hr nav L1580, "userplus"; IMP-122). IT ticks IT's
        // items and payroll reads the payroll items on the same page (IMP-121).
        id: "hr-onboarding",
        label: "Onboarding",
        href: "/hr/onboarding",
        icon: "UserPlus",
        anyOf: ["onboarding.manage", "onboarding.it", "onboarding.view"],
      },
      {
        // Exits and settlement (Exits.dc.html, hr nav L1816, "logout"; IMP-126). IT and finance
        // clearers work their team's item on the same page (IMP-124). A leaver's manager clears
        // the manager item there too, through the link on the inbox's Resignations tab; the menu
        // item would show to every manager, so it stays with the exit codes (recorded).
        id: "hr-exits",
        label: "Exits & settlement",
        href: "/hr/exits",
        icon: "LogOut",
        anyOf: ["exits.manage", "exits.clear.it", "exits.clear.finance"],
      },
      {
        // HR's appraisals (Appraisals.dc.html, HR view; IMP-183): the cycles, their progress and the
        // sign-off. Branch HR signs off the people they cover; opening a cycle needs all branches (the
        // API checks again).
        id: "hr-appraisals",
        label: "Appraisals",
        href: "/hr/appraisals",
        icon: "Award",
        anyOf: ["appraisals.manage"],
      },
      {
        // HR's data erasure (IMP-186; owner decision 2026-12-16 F7): a former employee's personal data,
        // erased once another HR person approves. All branches only (the page and the API check again).
        id: "hr-erasure",
        label: "Data erasure",
        href: "/hr/erasure",
        icon: "Eraser",
        anyOf: ["employees.erasure.manage"],
      },
      {
        id: "leave-policy",
        label: "Leave policy",
        href: "/hr/leave",
        icon: "CalendarCheck",
        anyOf: ["leave.view", "leave.manage"],
      },
      {
        id: "attendance-corrections",
        label: "Attendance corrections",
        href: "/hr/attendance",
        icon: "History",
        anyOf: ["attendance.view", "attendance.manage"],
      },
      {
        id: "timesheet-weeks",
        label: "Timesheet weeks",
        href: "/hr/timesheets",
        icon: "ClipboardCheck",
        anyOf: ["timesheets.view"],
      },
    ],
  },
  {
    id: "organisation",
    label: "Organisation",
    items: [
      {
        id: "branches",
        label: "Branches & departments",
        href: "/organisation/structure",
        icon: "Building2",
        anyOf: ["organization.structure.view"],
      },
      {
        id: "holiday-calendar",
        label: "Holiday calendar",
        href: "/organisation/holidays",
        icon: "CalendarDays",
        anyOf: ["holidays.calendar.manage"],
      },
      {
        // HR's announcements (Announcements.dc.html, hr nav L1445; IMP-116).
        id: "hr-announcements",
        label: "Announcements",
        href: "/hr/announcements",
        icon: "Megaphone",
        anyOf: ["announcements.manage"],
        // Scope sweep 2026-12-24: the API needs the code for every branch.
        allBranches: true,
      },
      {
        // HR's policies (Handbook.dc.html, "Employee handbook" under Organisation; IMP-177): publish versions, who has
        // not acknowledged, reminders. All branches; the API checks again.
        id: "hr-policies",
        label: "Policies",
        href: "/hr/policies",
        icon: "BookOpenCheck",
        anyOf: ["policies.manage"],
        allBranches: true,
      },
    ],
  },
  {
    id: "payroll",
    label: "Payroll",
    items: [
      {
        id: "payroll-runs",
        label: "Payroll runs",
        href: "/payroll",
        icon: "IndianRupee",
        anyOf: ["payroll.runs.view", "payroll.runs.manage", "payroll.runs.approve"],
        // Scope sweep 2026-12-24: the API needs the code for every branch.
        allBranches: true,
      },
      {
        id: "salary-structures",
        label: "Salary structures",
        href: "/payroll/salary",
        icon: "Layers",
        // Not settings alone: salaries are readable with salary codes only (employee_salaries policy).
        anyOf: ["payroll.salary.view", "payroll.salary.manage"],
        // Scope sweep 2026-12-24: the API needs the code for every branch.
        allBranches: true,
      },
      {
        id: "tax-declarations",
        label: "Tax declarations",
        href: "/payroll/declarations",
        icon: "Receipt",
        // Salary readers, and run managers, whose computing reads submissions (00046).
        anyOf: ["payroll.salary.view", "payroll.salary.manage", "payroll.runs.manage"],
        // Scope sweep 2026-12-24: the API needs the code for every branch.
        allBranches: true,
      },
      {
        // ProofVerification.dc.html (sidebar "Proof verification", checksq; IMP-138). Salary
        // readers only: run managers read verified amounts in runs, never the proofs (IMP-137).
        id: "proof-verification",
        label: "Proof verification",
        href: "/payroll/proofs",
        icon: "SquareCheck",
        anyOf: ["payroll.salary.view", "payroll.salary.manage"],
        // Scope sweep 2026-12-24: the API needs the code for every branch.
        allBranches: true,
      },
      {
        id: "payroll-loans",
        label: "Loans & advances",
        href: "/payroll/loans",
        // The design uses its wallet for both views; one icon per item here (IMP-109).
        icon: "HandCoins",
        // Salary readers read them; salary managers decide (IMP-108).
        anyOf: ["payroll.salary.view", "payroll.salary.manage"],
        // Scope sweep 2026-12-24: the API needs the code for every branch.
        allBranches: true,
      },
      {
        id: "payroll-reimbursements",
        label: "Reimbursements",
        href: "/payroll/reimbursements",
        // One icon per item: the employee's view keeps the receipt (IMP-113).
        icon: "ReceiptIndianRupee",
        // Salary readers and run managers read the claims; salary managers verify (IMP-111).
        anyOf: ["payroll.salary.view", "payroll.salary.manage", "payroll.runs.manage"],
        // Scope sweep 2026-12-24: the API needs the code for every branch.
        allBranches: true,
      },
      {
        id: "payroll-reports",
        label: "Payroll reports",
        href: "/payroll/reports",
        icon: "TrendingUp",
        anyOf: ["payroll.runs.view", "payroll.runs.manage", "payroll.runs.approve", "payroll.salary.view", "payroll.salary.manage"],
        // Scope sweep 2026-12-24: the API needs the code for every branch.
        allBranches: true,
      },
      {
        // Statutory.dc.html ("Statutory filings"; IMP-179): the ECR, ESI and PT registers and the Form
        // 130 draft. All-branch run managers only, the API's rule (IMP-178).
        id: "statutory-filings",
        label: "Statutory filings",
        href: "/payroll/statutory",
        icon: "Stamp",
        anyOf: ["payroll.runs.manage"],
        allBranches: true,
      },
      {
        id: "payroll-settings",
        label: "Payroll settings",
        href: "/payroll/settings",
        icon: "Scale",
        // Z-20 (D-10): a payroll adviser reaches the statutory rules from here.
        anyOf: ["payroll.settings.manage", "payroll.salary.view", "payroll.salary.manage", "payroll.statutory.confirm"],
        // Scope sweep 2026-12-24: the API needs the code for every branch.
        allBranches: true,
      },
    ],
  },
  {
    id: "operations",
    label: "Operations",
    items: [
      {
        id: "asset-inventory",
        label: "Asset inventory",
        href: "/assets",
        icon: "Package",
        anyOf: ["assets.view", "assets.manage"],
      },
      {
        id: "asset-requests",
        label: "Asset requests",
        href: "/assets/requests",
        icon: "RefreshCw",
        anyOf: ["assets.view", "assets.manage"],
      },
      {
        // IMP-169: accessories kept as countable stock, with their settings.
        id: "asset-accessories",
        label: "Accessories",
        href: "/assets/accessories",
        icon: "Mouse",
        anyOf: ["assets.view", "assets.manage"],
        // Scope sweep 2026-12-24: the API needs the code for every branch.
        allBranches: true,
      },
      {
        // Z-37b (D-27 (6)): software licences with seats and an expiry warning.
        id: "asset-licences",
        label: "Software licences",
        href: "/assets/licences",
        icon: "AppWindow",
        anyOf: ["assets.view", "assets.manage"],
      },
    ],
  },
  {
    id: "insights",
    label: "Insights",
    items: [
      {
        id: "reports",
        label: "Reports",
        href: "/reports",
        icon: "ChartColumn",
        anyOf: ["reports.view"],
      },
      {
        id: "audit-log",
        label: "Audit log",
        href: "/audit",
        icon: "ScrollText",
        anyOf: ["audit.view"],
      },
    ],
  },
  {
    id: "administration",
    label: "Administration",
    items: [
      {
        id: "users-roles",
        label: "Users & roles",
        href: "/admin/users",
        icon: "ShieldCheck",
        anyOf: ["access.roles.view", "users.view"],
      },
      {
        id: "settings",
        label: "Settings",
        href: "/admin/settings",
        icon: "Settings",
        anyOf: ["organization.settings.view"],
      },      {
        // IMP-151 (ADM-001): the page itself is for all-branch settings managers; the API checks again.
        id: "integrations",
        label: "Integrations",
        href: "/admin/integrations",
        icon: "Plug",
        anyOf: ["organization.settings.manage"],
        allBranches: true,
      },
      {
        // IMP-152: every settings area with its version, source and lock. An org admin sees them
        // all; an area's owner (all branches) sees that area. The API checks again.
        id: "policy-settings",
        label: "Policy settings",
        href: "/admin/policy-settings",
        icon: "FileSliders",
        anyOf: [
          "organization.settings.manage",
          "attendance.manage",
          "leave.manage",
          "payroll.settings.manage",
          "exits.manage",
          "onboarding.manage",
          "projects.master.manage",
          "assets.manage",
          // Z-34b (D-23 (4)): owns the timesheets area.
          "timesheets.settings.manage",
          "policies.manage",
          "appraisals.manage",
        ],
        allBranches: true,
      },
      {
        // IMP-159: the working days before an approval reminder and before escalation to HR, and
        // whether approvers may delegate (owner decision 2026-12-16 item 14). An org admin or HR,
        // all branches; the API checks again.
        id: "approval-settings",
        label: "Approval settings",
        href: "/admin/approvals",
        icon: "Timer",
        anyOf: ["organization.settings.manage", "leave.manage"],
        allBranches: true,
      },
      {
        // IMP-161: Timesheets › Settings, the deadline, reminders, daily note, reopening and Done %
        // (owner decision 2026-12-16 item 15). Z-34b (D-23 (4)): its own permission,
        // timesheets.settings.manage (org admins and HR by default), all branches; the API checks again.
        id: "timesheet-settings",
        label: "Timesheet settings",
        href: "/timesheets/settings",
        icon: "CalendarClock",
        anyOf: ["timesheets.settings.manage"],
        allBranches: true,
      },
    ],
  },
];

/**
 * The routes that have a page today. An item stays hidden until its page exists: a link to
 * a missing page is a dead end, and the router's prefetch of one held a browser connection
 * without an answer, so enough of them stalled the page's own API calls (KL-69). Add a
 * route here with its page.
 */
export const BUILT_ROUTES: ReadonlySet<string> = new Set([
  "/",
  "/former",
  "/team/members",
  "/team/reports",
  "/holidays",
  "/me/profile",
  "/organisation/structure",
  "/organisation/holidays",
  "/admin/settings",
  "/admin/integrations",
  "/admin/policy-settings",
  "/admin/approvals",
  "/admin/users",
  "/hr/employees",
  "/projects",
  "/me/projects",
  "/pm",
  "/pm/utilisation",
  "/team/resources",
  "/projects/staffing-requests",
  "/audit",
  "/leave",
  "/team/approvals",
  "/hr/leave",
  "/attendance",
  "/hr/attendance",
  "/timesheets",
  "/timesheets/settings",
  "/hr/timesheets",
  "/me/assets",
  "/assets",
  "/assets/requests",
  "/assets/accessories",
  "/assets/licences",
  "/reports",
  "/hr",
  "/team/leave",
  "/team/attendance",
  "/team/timesheets",
  "/me/payroll",
  "/loans",
  "/reimbursements",
  "/payroll",
  "/payroll/salary",
  "/payroll/declarations",
  "/payroll/proofs",
  "/payroll/loans",
  "/payroll/reimbursements",
  "/payroll/reports",
  "/payroll/statutory",
  "/payroll/settings",
  "/announcements",
  "/hr/announcements",
  "/policies",
  "/hr/policies",
  "/hr/onboarding",
  "/hr/exits",
  "/onboarding",
  "/helpdesk",
  "/helpdesk/queue",
  "/helpdesk/settings",
  "/appraisals",
  "/hr/appraisals",
  "/hr/erasure",
]);

/** Every designed route, for checking the permission rules over the whole menu. */
export const ALL_ROUTES: ReadonlySet<string> = new Set(
  MENU.flatMap((s) => s.items.map((i) => i.href)),
);

/**
 * The menu for a user's effective grants: sections in order, empty ones dropped. Items for a
 * joiner (`when: "joining"`) are in it only with `joining`.
 */
export function buildMenu(
  grants: readonly Schemas["PermissionGrant"][],
  built: ReadonlySet<string> = BUILT_ROUTES,
  { joining = false, managesTeam = false, former = false }: { joining?: boolean; managesTeam?: boolean; former?: boolean } = {},
): MenuSection[] {
  const codes = new Set(grants.map((g) => g.code));
  const allCodes = new Set(grants.filter((g) => g.scope === "all").map((g) => g.code));
  const seen = new Set<string>();
  const out: MenuSection[] = [];
  for (const section of MENU) {
    const items = section.items.filter((i) => {
      if (seen.has(i.href) || !built.has(i.href)) return false;
      // Z-27f: a former employee's menu is their records alone, whatever grants remain.
      if (former) {
        if (i.when === "former" || i.former) seen.add(i.href);
        return i.when === "former" || !!i.former;
      }
      if (i.when === "former") return false;
      if (i.when === "joining" && !joining) return false;
      if (i.when === "manager" && !managesTeam) return false;
      const held = i.allBranches ? allCodes : codes;
      const allowed =
        (!i.anyOf || i.anyOf.some((c) => held.has(c))) &&
        (!i.allOf || i.allOf.every((c) => held.has(c)));
      if (allowed) seen.add(i.href);
      return allowed;
    });
    if (items.length) out.push({ ...section, items });
  }
  return out;
}
