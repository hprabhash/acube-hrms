// A stand-in for the Go API in the layout and accessibility browser tests
// (behaviour runs against the real API: playwright.real-api.config.ts). It
// answers GET /api/v1/auth/session, /me/sessions, /me/trusted-devices and the
// Organisation lists and settings, and POST
// /auth/invitations/inspect, with
// contract-shaped fixtures (synthetic people, @ats.example), chosen by the
// session cookie; anything else is a 404 problem. Test infrastructure only: production
// code talks to the real API through ACUBE_API_INTERNAL_URL.
import { createServer } from "node:http";
import process from "node:process";

// IMP-171: the owner's default Aadhaar notice (migration 00081), as the API answers it.
const FAMILY_MEMBER = (id_, fullName, relation, birthDate, over = {}, nominatedFor = []) => ({
  id: id_, fullName, relation, birthDate, gender: null, bloodGroup: null, profession: null, nationality: null, mobile: null, address: null, minor: false, nominatedFor, version: 1, ...over,
});
const NOMINEE = (familyMemberId, fullName, relation, sharePercent) => ({ familyMemberId, fullName, relation, sharePercent, minor: false, guardianName: null, guardianRelation: null });
const AADHAAR_NOTICE = {
  text: "Why we ask: payroll and statutory identity checks. Your UAN carries the link to your PF account. Giving it is voluntary. If you prefer not to, HR records another identity document instead.\n\nWhat we keep: only the last 4 digits of your Aadhaar number, and a copy of the card only if HR needs one. The full number is never stored.\n\nHow long: until one year after you leave the company; then it is deleted.\n\nWho sees it: HR with access to employee records. Never your manager, and never in exports, notifications or search.",
  version: 1,
  source: "Owner decision 2026-12-16 (F6): the last 4 digits only, with consent; provisional default, legal adviser to confirm (BR-DATA-002)",
  effectiveFrom: "2026-12-16",
};
// IMP-177: a policy version, document and reader item (fictional).
const POLICY_VERSION = (n, acks) => ({
  id: `0190a0a0-0000-7000-8000-000000000e0${n}`,
  versionNumber: n,
  effectiveFrom: n > 1 ? "2027-01-01" : "2026-06-01",
  changeSummary: n > 1 ? "Leave section rewritten; new travel rules." : null,
  publishedAt: n > 1 ? "2026-12-15T05:30:00Z" : "2026-06-01T05:30:00Z",
  publishedBy: "Priya Venkatesh",
  // Z-38a (D-29 (1)): version 2 was due on 31 Dec 2026; version 1 on 1 Jul 2026.
  dueOn: n === 2 ? "2026-12-31" : "2026-07-01",
  // Z-38b (D-29 (3)): version 2 is for two branches; version 1 was for everyone.
  audience:
    n === 2
      ? { kind: "branches", targets: [{ id: "0190a0a0-0000-7000-8000-0000000b0001", name: "Chennai head office" }, { id: "0190a0a0-0000-7000-8000-0000000b0002", name: "Bengaluru" }] }
      : { kind: "everyone", targets: [] },
  file: { id: `0190a0a0-0000-7000-8000-000000000f0${n}`, purpose: "policy_document", originalName: `Employee-handbook-v${n}.pdf`, contentType: "application/pdf", sizeBytes: 182044, status: "ready", rejectionReason: null, createdAt: "2026-12-15T05:30:00Z" },
  // D-66: a label and title per version, and its chapters; these are PDF-only versions.
  label: null,
  title: "Employee handbook",
  chapterCount: 0,
  acknowledgements: acks,
});
// D-66: a PDF-only version's text, as the reader and HR's Read tab ask for it.
const POLICY_TEXT = (n, status) => ({
  documentId: "0190a0a0-0000-7000-8000-000000000d01",
  documentTitle: "Employee handbook",
  acknowledgementRequired: true,
  acknowledgedAt: null,
  version: { ...POLICY_VERSION(n), status },
  chapters: [],
  readCount: 0,
  changedUnread: 0,
});
const POLICY_DOC = (id, title, category, versions, acknowledged) => ({
  id,
  title,
  category,
  description: null,
  acknowledgementRequired: true,
  archived: false,
  current: POLICY_VERSION(versions, acknowledged),
  versions,
  audience: 3,
  acknowledged,
  overdue: 0,
  createdAt: "2026-06-01T05:30:00Z",
  updatedAt: "2026-12-15T05:30:00Z",
  version: '"2"',
});
const POLICY_FEED = (id, title, category, n, acknowledgedAt, last) => ({
  id,
  title,
  category,
  description: category === "handbook" ? "How we work, our policies and your benefits." : null,
  acknowledgementRequired: true,
  // Z-38b (D-29 (4)): version 2 takes effect on 1 Jan 2027, so version 1 stays in force until then.
  current: POLICY_VERSION(n === 2 ? 1 : n),
  upcoming: n === 2 ? POLICY_VERSION(2) : null,
  acknowledgedAt,
  lastAcknowledgedVersion: last,
});
// IMP-183: an appraisal cycle and appraisals (fictional), worst-case names and a long self-review.
const APPRAISAL_LABELS = ["Not met", "Partly met", "Met", "Exceeded", "Far exceeded"];
const APPRAISAL_CYCLE = {
  id: "0190a0a0-0000-7000-8000-00000000a7c1",
  year: 2026,
  periodStart: "2026-01-01",
  periodEnd: "2026-12-31",
  selfReviewEnabled: true,
  selfReviewDue: "2027-01-15",
  managerReviewDue: "2027-01-31",
  ratingLabels: APPRAISAL_LABELS,
  // Z-39a (D-31 (1)): the minimum service the cycle copied.
  minServiceDays: 90,
  status: "open",
  openedAt: "2026-12-16T05:30:00Z",
  closedAt: null,
  version: '"1"',
};
const APPRAISAL_PERSON = (n, name, department) => ({ employeeId: `01937000-0000-7000-8000-0000000d0${n}`, employeeCode: `ATS-000${n}`, name, department });
const APPRAISAL = (id, employee, stage, over = {}) => ({
  id,
  cycle: APPRAISAL_CYCLE,
  employee,
  appraiser: APPRAISAL_PERSON("110", "Meena Subramaniam", "Engineering"),
  stage,
  selfReview: null,
  selfScore: null, // UX-E-409 (D-80 (14))
  selfSubmittedAt: null,
  rating: null,
  signedOffAt: null,
  signedOffBy: null,
  canSelfReview: false,
  canRate: false,
  canSignOff: false,
  canChangeAppraiser: false,
  appraiserCannotSignIn: false,
  onProbation: false,
  ...over,
});
// Z-39a (D-31 (2), (3), (7)): what HR's row shows about who is in the cycle.
const ELIGIBLE = { onProbation: false, onNotice: false, addedReason: null, removed: null, canRemove: false };
const LONG_SELF_REVIEW =
  "Led the move of the leave module to the new approvals flow, mentored two new joiners, and cut the monthly payroll checks from three days to one. Next year I would plan the hand-overs earlier.";
const APPRAISAL_COUNTS = { total: 3, selfReview: 1, managerReview: 1, hrReview: 1, signedOff: 0 };
const port =Number(process.argv[2] ?? 3199); // node e2e/mock-api.mjs <port>
const grant = (code) => ({ code, scope: "all", branchIds: [] });
const base = (name, email) => ({
  user: {
    id: "0190a0a0-0000-7000-8000-0000000000a1",
    email,
    displayName: name,
  },
  employee: null,
  organization: { name: "ATS Technologies", timezone: "Asia/Kolkata" },
  twoStepEnabled: false,
  idleExpiresAt: "2026-12-10T12:00:00Z",
  absoluteExpiresAt: "2026-12-10T20:00:00Z",
  csrfToken: "e2e-csrf-token",
  managesTeam: false,
  twoStepRequired: false,
});
export const SESSIONS = {
  // Z-13 (KL-68): an HR person whose role requires two-step, not yet set up: no permission
  // until then, and a prompt on every page.
  "e2e-unenrolled": {
    ...base("Lakshmi Iyer", "lakshmi@ats.example"),
    permissions: ["employees.directory.view"].map(grant),
    twoStepRequired: true,
  },
  // A line manager with an employee record (Team leave needs both; IMP-073).
  "e2e-manager": {
    ...base("Meena Subramaniam", "meena@ats.example"),
    employee: { id: "01937000-0000-7000-8000-0000000d0110", employeeCode: "ATS-000110", displayName: "Meena Subramaniam" },
    permissions: ["approvals.decide"].map(grant),
    // D-01 (Z-11): she has direct reports, so My team shows.
    managesTeam: true,
  },
  // Z-27f (owner decision D-14 (3)): a former employee's read-only access, after her last working
  // day: no permission, and the access closes at the start of 21 Nov 2027 (India time).
  "e2e-former": {
    ...base("Divya Natarajan", "divya.personal@ats.example"),
    employee: { id: "01937000-0000-7000-8000-0000000d0102", employeeCode: "ATS-000102", displayName: "Divya Natarajan" },
    permissions: [],
    formerAccessUntil: "2027-11-20T18:30:00Z",
  },
  "e2e-employee": {
    ...base("Divya Natarajan", "divya@ats.example"),
    // Linked to her employee record, as the real API does; the dashboard's cards need it.
    employee: { id: "01937000-0000-7000-8000-0000000d0102", employeeCode: "ATS-000102", displayName: "Divya Natarajan" },
    permissions: [],
  },
  // Payroll staff with an employee record of their own (IMP-081).
  "e2e-payroll": {
    ...base("Lakshmi Sundaram", "lakshmi@ats.example"),
    employee: { id: "01937000-0000-7000-8000-0000000d0163", employeeCode: "ATS-000063", displayName: "Lakshmi Sundaram" },
    // The payroll role's defaults, with its export codes (D-08, 00114 and 00116).
    permissions: [
      "payroll.runs.view",
      "payroll.runs.manage",
      "payroll.runs.approve",
      "payroll.salary.manage",
      "payroll.settings.manage",
      "payroll.bank_advice.export",
      "payroll.filings.export",
      "payroll.reports.export",
      "employees.bank.view",
    ].map(grant),
  },
  // HR who writes announcements (IMP-116), with an employee record of their own.
  "e2e-hr": {
    ...base("Priya Venkatesh", "priya@ats.example"),
    employee: { id: "01937000-0000-7000-8000-0000000d0107", employeeCode: "ATS-000107", displayName: "Priya Venkatesh" },
    permissions: ["announcements.manage", "organization.structure.view", "policies.manage", "appraisals.manage", "employees.erasure.manage"].map(grant),
  },
  // HR who runs onboarding (IMP-122), with an employee record of their own.
  "e2e-onb": {
    ...base("Priya Venkatesh", "priya@ats.example"),
    employee: { id: "01937000-0000-7000-8000-0000000d0107", employeeCode: "ATS-000107", displayName: "Priya Venkatesh" },
    permissions: ["onboarding.manage", "employees.directory.view", "organization.structure.view"].map(grant),
  },
  // A joiner before day one (IMP-122): their own Onboarding shows in My records.
  "e2e-joiner": {
    ...base("Rahul Menon", "rahul.menon@ats.example"),
    employee: { id: "01937000-0000-7000-8000-0000000d0113", employeeCode: "ATS-000113", displayName: "Rahul Menon" },
    permissions: [],
  },
  // An IT and facilities help desk handler who also manages settings (IMP-118).
  "e2e-itdesk": {
    ...base("Irfan Qureshi", "irfan@ats.example"),
    employee: { id: "01937000-0000-7000-8000-0000000d0120", employeeCode: "ATS-000120", displayName: "Irfan Qureshi" },
    permissions: ["helpdesk.it.handle", "helpdesk.facilities.handle", "organization.settings.manage"].map(grant),
  },
  // HR who runs exits (IMP-126), with an employee record of their own.
  "e2e-exits": {
    ...base("Priya Venkatesh", "priya@ats.example"),
    employee: { id: "01937000-0000-7000-8000-0000000d0107", employeeCode: "ATS-000107", displayName: "Priya Venkatesh" },
    permissions: ["exits.manage", "employees.directory.view", "employees.records.view"].map(grant),
  },
  // The IT clearer (IMP-126): confirmed exits only, their own item to change.
  "e2e-clearer": {
    ...base("Ravi Shankar", "ravi@ats.example"),
    employee: { id: "01937000-0000-7000-8000-0000000d0121", employeeCode: "ATS-000121", displayName: "Ravi Shankar" },
    permissions: ["exits.clear.it"].map(grant),
  },
  "e2e-admin": {
    ...base("Karthik Raman", "karthik@ats.example"),
    twoStepEnabled: true,
    permissions: [
      "approvals.decide",
      "projects.master.view",
      "employees.directory.view",
      "organization.structure.view",
      "organization.structure.manage",
      "recruitment.manage",
      "organization.settings.manage",
      "holidays.calendar.manage",
      "holidays.view",
      "audit.view",
      "access.roles.view",
      "access.roles.assign",
      "users.view",
      "users.manage",
      "employees.records.view",
      "employees.records.manage",
      "employees.invitations.create",
      "employees.bank.view",
      "employees.bank.manage",
      "employees.documents.view",
      "employees.documents.manage",
      "organization.settings.view",
      "projects.master.manage",
      "projects.assignments.view",
      "projects.assignments.manage",
      "projects.billing.view",
      "projects.billing.manage",
      "leave.view",
      "leave.manage",
      "attendance.view",
      "attendance.manage",
      // Z-32d (D-08): the attendance export.
      "attendance.export",
      "timesheets.view",
      // Z-34b (D-23 (4)): the timesheet settings; Z-34c (D-23 (5), D-08): the hours export.
      "timesheets.settings.manage",
      "timesheets.export",
      "assets.view",
      "assets.manage",
      "reports.view",
    ].map(grant),
  },
};

function documents(reviewer) {
  const file = (n, name, size) => ({
    id: id(870 + n),
    purpose: "employee_document",
    originalName: name,
    contentType: "application/pdf",
    sizeBytes: size,
    status: "ready",
    createdAt: "2026-11-26T05:00:00Z",
  });
  const by = { userId: id(901), name: "Meenakshi Sundaram Ramachandran Venkataraghavan" };
  const hr = { userId: id(902), name: "Priya Venkatesh" };
  const doc = (n, documentType, status, f, extra = {}) => ({
    id: id(880 + n),
    employeeId: id(802),
    documentType,
    status,
    file: f,
    uploadedBy: by,
    createdAt: "2026-11-26T05:01:00Z",
    actions: reviewer && status === "pending_review" ? ["verify", "reject"] : [],
    ...extra,
  });
  return [
    doc(1, "address_proof", "pending_review", file(1, "Address proof (current), rental agreement and electricity bill, Velachery.pdf", 2_310_000)),
    doc(2, "pan_card", "verified", file(2, "pan-card.pdf", 180_000), { reviewedBy: hr, reviewedAt: "2026-07-01T05:00:00Z" }),
    doc(3, "degree_certificate", "rejected", file(3, "btech-degree.pdf", 1_200_000), {
      reviewedBy: hr,
      reviewedAt: "2026-11-27T05:00:00Z",
      reviewNote: "The scan is cut off at the bottom and the university seal is not readable; upload all pages of the certificate as one PDF.",
    }),
  ];
}

const LISTS = {
  // IMP-149: the caller's Google link (the subject is never sent).
  "/api/v1/me/google-identity": {
    linked: true,
    emailAtLink: "divya.natarajan@ats.example",
    linkedAt: "2026-12-10T05:30:00Z",
    available: true,
    hasPassword: true,
  },
  "/api/v1/me/sessions": {
    data: [
      {
        id: "0190a0a0-0000-7000-8000-0000000000c1",
        createdAt: "2026-12-08T03:32:00Z",
        lastSeenAt: "2026-12-08T04:00:00Z",
        keepSignedIn: false,
        current: true,
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
      },
      {
        id: "0190a0a0-0000-7000-8000-0000000000c2",
        createdAt: "2026-12-01T14:45:00Z",
        lastSeenAt: "2026-12-07T16:10:00Z",
        keepSignedIn: true,
        current: false,
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      },
    ],
  },
  "/api/v1/me/trusted-devices": {
    data: [
      {
        id: "0190a0a0-0000-7000-8000-0000000000d1",
        createdAt: "2026-12-01T04:00:00Z",
        expiresAt: "2026-12-31T04:00:00Z",
      },
    ],
  },
};

// Organisation (02-02, 02-03, 03-08, 15-01-c1, 01-06), with long names for layout checks.
const id = (n) => `0190a0a0-0000-7000-8000-${String(n).padStart(12, "0")}`;
const TEAM_MEMBERS = [
  { id: id(802), employeeCode: "ATS-000802", displayName: "Meenakshi Sundaram Venkataraman Iyer", jobTitle: "Senior Software Engineer", department: "Platform Engineering", branch: "Chennai HQ", workEmail: "meenakshi.iyer@ats.example", workPhone: "+91 98410 00802", joiningDate: "2021-07-12", status: "active" },
  { id: id(803), employeeCode: "ATS-000103", displayName: "Arjun Subramanian", jobTitle: "QA Engineer", department: "Quality Engineering", branch: "Coimbatore", workEmail: "arjun@ats.example", workPhone: null, joiningDate: "2026-09-01", status: "probation" },
];
// Data retention and erasure (IMP-186): every category off, the statutory ones kept, the Aadhaar rule
// fixed; one pending erasure request with a long name. Fictional.
const RETENTION_SOURCE = "Owner decision 2026-12-16 (F7, amending item 18): keep indefinitely by default; provisional, legal adviser to confirm";
const retentionCategory = (key, kind, title, covers, legalBasis) => ({ key, kind, title, covers, countsFrom: kind === "setting" ? "The record's own date" : null, legalBasis, source: RETENTION_SOURCE, months: null, recommendedMonths: null, customised: false });
const RETENTION_SETTINGS = {
  categories: [
    retentionCategory("attendance", "setting", "Attendance", "Punches and decided corrections.", "No period set by the owner; the legal adviser to confirm."),
    retentionCategory("leave", "setting", "Leave requests", "Decided leave requests and refusals.", "No period set by the owner; the legal adviser to confirm."),
    retentionCategory("timesheets", "setting", "Timesheets", "Timesheet weeks not waiting for approval.", "No period set by the owner; the legal adviser to confirm."),
    retentionCategory("helpdesk", "setting", "Help desk tickets", "Closed tickets with their messages.", "No period set by the owner; the legal adviser to confirm."),
    retentionCategory("notifications", "setting", "Notifications", "In-app notifications whose email has gone.", "No period set by the owner; the legal adviser to confirm."),
    retentionCategory("documents", "setting", "Former employees' documents", "Personal documents of people who have left.", "No period set by the owner; the legal adviser to confirm."),
    retentionCategory("former_employee_details", "setting", "Former employees' contact details", "Personal email, phone, addresses, emergency contact.", "No period set by the owner; the legal adviser to confirm."),
    retentionCategory("payroll", "kept", "Payroll and wage records", "Runs, payslips, salaries, bank accounts.", "Statutory wage records; the CA to confirm the period."),
    retentionCategory("tax", "kept", "Tax records", "PAN, declarations, proofs, TDS.", "Statutory tax records; the CA to confirm the period."),
    retentionCategory("pf_esi", "kept", "PF and ESI records", "UAN, ESI numbers, contributions.", "Statutory records; the CA to confirm the period."),
    retentionCategory("settlements", "kept", "Exits and settlements", "Exit cases and full and final settlements.", "Statutory records; the legal adviser to confirm."),
    retentionCategory("audit", "kept", "Audit log", "Who did what and when.", "Kept for accountability; the legal adviser to confirm."),
    retentionCategory("aadhaar", "fixed", "Aadhaar last 4 digits and card", "The last 4 digits and the card upload.", "Deleted a year after exit (F6); the legal adviser to confirm."),
  ],
  safetyDelayDays: 7,
  source: RETENTION_SOURCE,
  version: '"1765965600000000"',
  runs: [{ runOn: "2026-12-17", lastRanAt: "2026-12-17T00:30:00Z", complete: true, counts: { aadhaar: 1 } }],
  objectsWaiting: 0,
  objectsStuck: 0,
  // Z-42 (D-19): awaiting the legal adviser; the demo admin may edit the terms.
  terms: {
    termsSha: "5d2a0c0e8f3c1b7a9e4d6f8a0b2c4e6f8a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d",
    erasureDocumentTypes: ["pan_card", "passport", "degree_certificate", "experience_letter", "address_proof", "bank_proof", "other"],
    erasableDocumentTypes: ["offer_letter", "appointment_letter", "pan_card", "passport", "degree_certificate", "experience_letter", "relieving_letter", "address_proof", "bank_proof", "other"],
    confirmedBy: null,
    confirmedAt: null,
    canEdit: true,
    canConfirm: false,
  },
};
const ERASURE_PERSON = { id: id(18501), employeeCode: "ATS-000302", name: "Meenakshi Sundaram Ramachandran Venkataraghavan", exitDate: "2026-10-18" };
const ERASURE_ITEMS = [
  { key: "contact_details", action: "erase", title: "Contact details", count: 7, reason: "Personal email, mobile, addresses and the emergency contact." },
  { key: "aadhaar", action: "erase", title: "Aadhaar", count: 1, reason: "The last 4 digits and the card." },
  { key: "personal_documents", action: "erase", title: "Personal documents", count: 2, reason: "PAN card, passport and other uploads, with their files." },
  { key: "payroll", action: "keep", title: "Payroll and wage records", count: 14, reason: "Statutory: kept with no erase option." },
  { key: "audit", action: "keep", title: "Audit log", count: 31, reason: "Kept for accountability." },
];
const ERASURE_REQUEST = {
  id: id(18503),
  employee: ERASURE_PERSON,
  reason: "Asked by the former employee in writing on 2 December 2026.",
  status: "pending",
  requestedBy: "Ravi Kumar",
  requestedAt: "2026-12-17T09:00:00Z",
  mine: false,
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  preview: ERASURE_ITEMS,
  result: null,
  version: '"1"',
};
// Saved reports (IMP-181): one owned and scheduled, one shared with a long name.
const SAVED_HEADCOUNT_ROWS = [
  { branch: { id: id(2), name: "Chennai head office" }, department: { id: id(101), name: "Engineering" }, total: 6 },
  { branch: { id: id(3), name: "Coimbatore Technology Park, Saravanampatti, Phase II" }, department: { id: id(103), name: "Quality Assurance" }, total: 4 },
  { branch: { id: id(4), name: "Pune" }, department: null, total: 1 },
];
const SAVED_REPORT = {
  id: id(1801), name: "Monthly headcount", reportKey: "headcount", period: "last_month", from: null, to: null,
  branch: null, department: null, owner: { id: id(1), displayName: "Karthik Raman" }, mine: true,
  sharedWith: [{ id: id(1802), name: "Regional reporting leads, South and West" }],
  schedule: { cadence: "monthly", weekday: null, dayOfMonth: 1, sendTime: "09:00", nextRunOn: "2027-01-01", lastSentAt: null, attachFormat: "pdf",
    recipients: [{ id: id(1), displayName: "Karthik Raman" }, { id: id(1803), displayName: "Divya Natarajan" }] },
  createdAt: "2026-12-16T05:00:00Z", updatedAt: "2026-12-16T05:00:00Z", version: '"1"',
};// ---- Notifications (IMP-136) ----
const LONGEST = "Meenakshi Sundaram Ramachandran Venkataraghavan";
// Dated from today at 12:30 local, worked out per request, so Today, Yesterday and Earlier hold
// whatever the hour of the run (a run after midnight broke them, found by checkpoint cp9); the
// notifications spec fixes the browser's clock at the same moment.
const notesNoon = () => {
  const d = new Date();
  d.setHours(12, 30, 0, 0);
  return d.getTime();
};
let noteAnchor = notesNoon();
const ago = (minutes) => new Date(noteAnchor - minutes * 60000).toISOString();
const note = (n, category, type, title, linkPath, minutes, read, body = null) => ({
  id: id(3100 + n), type, category, title, body, linkPath, createdAt: ago(minutes), readAt: read ? ago(minutes - 1) : null, deliveries: [{ channel: "email", status: "queued" }],
});
const notes = () => [
  note(1, "approvals", "leave.requested", "A leave request is waiting for your decision", "/team/approvals", 5, false),
  note(2, "payroll", "payroll.payslip_ready", "Your payslip for November 2026 is ready", "/me/payroll", 40, false),
  note(3, "helpdesk", "helpdesk.ticket_replied", "There is a new reply on your ticket HD-2026-0001", "/helpdesk", 70, false),
  note(4, "system", "security.approval_requested", `A security change needs approval: grant Payroll administrator to ${LONGEST} for the Chennai head office and Coimbatore branches`, "/admin/users", 95, false, `Requested by ${LONGEST} for the Chennai head office, Coimbatore and Madurai branches.`),
  note(5, "announcements", "announcement.published", "A new announcement is published", "/announcements", 120, true),
  note(6, "approvals", "timesheet.approved", "Your timesheet for the week of 30 Nov 2026 was approved", "/timesheets", 26 * 60, true),
  note(7, "system", "exit.resignation_submitted", "A resignation was submitted", "/hr/exits", 27 * 60, false),
  note(8, "helpdesk", "helpdesk.ticket_resolved", "Your ticket HD-2026-0042 was resolved", "/helpdesk", 30 * 60, true),
  note(9, "system", "security.action_refused", "A restricted security action was refused", "//evil.example/steal", 3 * 24 * 60, false),
  note(10, "payroll", "tax.declarations_open", "Tax declarations for the tax year starting 2026 are open", "/me/payroll", 5 * 24 * 60, true),
  note(11, "system", "holiday_calendar.published", "The 2027 holiday calendar is published", "/holidays", 9 * 24 * 60, true),
  note(12, "approvals", "claim.manager_approved", "Your reimbursement claim was approved by your manager", "/reimbursements", 20 * 24 * 60, true),
];
const tpl = (notificationType, category, group, name, trigger, subject, intro, over = {}) => ({
  notificationType, category, group, name, trigger, subject, intro, defaultSubject: subject, defaultIntro: intro, enabled: true, mandatory: false, edited: false, ...over,
});
const NOTE_SETTINGS = {
  categories: ["approvals", "payroll", "system", "announcements", "helpdesk"].map((category) => ({ category, enabled: category !== "helpdesk" })),
  templates: [
    tpl("leave.requested", "approvals", "Leave & attendance", "Leave request", "To the approver when someone applies for leave or work from home", "A leave request is waiting for you", "Hi {first_name}, a leave request at {company} is waiting for your decision."),
    tpl("leave.approved", "approvals", "Leave & attendance", "Leave approved", "When an approver approves leave", "Your leave request was approved", "Hi {first_name}, your leave request was approved."),
    tpl("timesheet.rejected", "approvals", "Timesheets", "Timesheet sent back", "When an approver sends a week back", "Your timesheet needs changes", "Hi {first_name}, your timesheet was sent back for changes. Sign in to see the details."),
    tpl("payroll.payslip_ready", "payroll", "Payroll", "Payslip ready", "When a payroll run is marked paid", "Your payslip is ready", "Hi {first_name}, your new payslip is ready.", { subject: "Your payslip from {company} is ready, {first_name}", intro: `Hi {first_name}, your new payslip from {company} is ready. Open it from My payroll; for questions, raise a help desk ticket and ${LONGEST} in payroll will answer. {link}`, edited: true }),
    tpl("loan.approved", "payroll", "Payroll", "Loan approved", "When payroll approves a loan or advance", "Your loan request was approved", "Hi {first_name}, your loan request was approved.", { enabled: false, edited: true }),
    tpl("exit.confirmed", "system", "Onboarding & exit", "Exit confirmed", "When HR confirms an exit case", "Your exit was confirmed", "Hi {first_name}, your exit at {company} was confirmed.", { mandatory: true }),
    tpl("onboarding.welcome", "system", "Onboarding & exit", "Joiner welcome", "When HR sends the welcome to a joiner with an account", "Welcome to {company}, {first_name}!", "Hi {first_name}, welcome to {company}. Your joining checklist is ready."),
    tpl("helpdesk.ticket_resolved", "helpdesk", "Assets & help desk", "Ticket resolved", "When the help desk resolves a ticket", "Your help desk ticket was resolved", "Hi {first_name}, your help desk ticket was resolved."),
    tpl("announcement.published", "announcements", "Company", "Announcement", "When HR publishes an announcement (email only when HR asks for it)", "A new announcement from {company}", "Hi {first_name}, {company} published a new announcement."),
  ],
  placeholders: ["{first_name}", "{company}", "{link}"],
  outgoingEmail: { delivery: "console" },
  reportAttachments: true,
};

/** The inbox for a query: one category, or the unread ones only. */
function notificationsFor(url, body) {
  const q = new URL(url, "http://mock").searchParams;
  const category = q.get("category");
  const unread = q.get("unreadOnly") === "true";
  noteAnchor = notesNoon();
  return { ...body, data: notes().filter((n) => (!category || n.category === category) && (!unread || !n.readAt)) };
}
const LOAN_RULE = {
  version: 2, effectiveFrom: "2026-12-16", source: "Company setting", advanceNetPercent: 100, advanceMonths: { min: 2, max: 6 }, loanMonths: { min: 2, max: 24 },
  loanLimit: "300000.00", loanMinServiceYears: 1, interestFreeUpTo: "20000.00", annualRateBp: 600, shareGuidelinePct: 40, perquisiteThreshold: "20000.00",
};
const LOAN = (over) => ({
  id: id(1790), number: "LN-2026-001", kind: "advance", status: "pending", principal: "30000.00", instalment: "10000.00", interest: "0.00",
  totalRepayable: "30000.00", recovered: "0.00", outstanding: "0.00", months: 3, annualRateBp: 0, recoveries: 0, startPeriod: null, endPeriod: null,
  settleReason: null, decisionReason: null, purpose: "Medical expense", requestedAt: "2026-11-02T05:30:00Z", decidedAt: null,
  // Z-25a: the schedule (an interest-free advance of three months).
  schedule: [
    { month: 1, period: null, opening: "30000.00", interest: "0.00", principal: "10000.00", instalment: "10000.00", closing: "20000.00" },
    { month: 2, period: null, opening: "20000.00", interest: "0.00", principal: "10000.00", instalment: "10000.00", closing: "10000.00" },
    { month: 3, period: null, opening: "10000.00", interest: "0.00", principal: "10000.00", instalment: "10000.00", closing: "0.00" },
  ],
  perquisiteTerms: null, // Z-25d
  ...over,
});
// Reimbursements (IMP-113): the suggested types' shape, claims in every status.
const CLAIM_TYPE = (over) => ({
  id: id(1801), code: "FUEL", name: "Fuel & vehicle upkeep", group: "benefit", limit: "1600.00", period: "month", limitNote: "₹1,600 / month",
  proof: "Fuel or service bills", billRequired: true, managerStep: false, taxTreatment: "exempt", active: true, sortOrder: 1, businessLimit: null, billThreshold: null, journeyBlock: null, payUnused: false,
  source: "Provisional default (owner directive 2026-12-12, BR-CLM-001 and BR-APR-001 open)", version: '"1"', ...over,
});
const CLAIM_TYPES = [
  CLAIM_TYPE(),
  CLAIM_TYPE({ id: id(1802), code: "PHONE", name: "Phone & internet", limit: "1000.00", limitNote: "₹1,000 / month", proof: "Bill in employee's name", sortOrder: 2 }),
  CLAIM_TYPE({ id: id(1803), code: "LTA", name: "Leave travel (LTA)", limit: "30000.00", period: "year", limitNote: "₹30,000 / year · 2 trips in 4 years", proof: "Tickets and boarding passes", taxTreatment: "old_regime", sortOrder: 3 }),
  CLAIM_TYPE({ id: id(1804), code: "BOOKS", name: "Books & learning", limit: "6000.00", period: "year", limitNote: "₹6,000 / year", proof: "Invoice", taxTreatment: "taxable", sortOrder: 4 }),
  CLAIM_TYPE({ id: id(1805), code: "TRAVEL", name: "Client travel", group: "business", limit: null, period: "none", limitNote: "Actuals · economy air above 500 km", proof: "Tickets, cab receipts", billRequired: false, managerStep: true, sortOrder: 5 }),
  CLAIM_TYPE({ id: id(1806), code: "HOTEL", name: "Hotel stay", group: "business", limit: null, period: "none", limitNote: "₹4,500 / night metro · ₹3,000 others", proof: "Hotel invoice", billRequired: false, managerStep: true, sortOrder: 7 }),
];
const typeRef = (t) => ({ id: t.id, code: t.code, name: t.name, group: t.group });
const CLAIM = (over) => ({
  id: id(1811), number: "RC-2026-011", type: typeRef(CLAIM_TYPES[4]), expenseDate: "2026-11-24", value: "6840.00",
  purpose: "Train and cab from Chennai to Bengaluru and back for the fleet tracking workshop with the client's operations team",
  project: { id: id(953), name: "Fleet tracking app" }, billKept: true, status: "submitted", approver: "Priya Venkatesh", submittedAt: "2026-11-25T05:30:00Z",
  managerDecidedAt: null, verifiedAt: null, rejectedAt: null, rejectReason: null, withdrawnAt: null, paidPeriod: null, businessLimit: null,
  bills: [],
  ...over,
});
// IMP-166: a bill uploaded with a claim.
const CLAIM_BILL = { id: id(1816), purpose: "claim_bill", originalName: "Train and cab receipts, Chennai to Bengaluru, November 2026.pdf", contentType: "application/pdf", sizeBytes: 284672, status: "ready", createdAt: "2026-11-25T05:28:00Z" };
const PAY_PEOPLE = [
  { id: id(1761), code: "ATS-000041", name: "Venkataraghavan Srinivasaraghavan Iyengar" },
  { id: id(1762), code: "ATS-000052", name: "Ravi Shankar" },
  { id: id(1763), code: "ATS-000118", name: "Nithya Raman" },
];
const DZ = "0.00";
const DECL_VALUES = {
  regime: "old",
  section80C: { fixedDeposit: DZ, tuition: "60000.00", nsc: DZ, nss: DZ, postOffice: DZ, infraBonds: DZ, nscInterest: DZ, lifeInsurance: "25000.00", elss: DZ, nhb: DZ, homePrincipal: DZ, ppf: "50000.00", pension80ccc: DZ },
  otherDeductions: { d80dd: DZ, d80ddb: DZ, d80e: "40000.00", d80g: DZ, d80dSelf: "25000.00", d80dParents: DZ, nps: DZ, d80dParentsSenior: false, d80ddSevere: false, d80ddbSenior: false },
  rent: { monthly: "18000.00", metro: true, landlordName: "Kamala Natarajan Subramaniam", landlordAddress: "14 Fictional Street, Chennai 600001",
    landlordRelation: "None", landlordPan: null, landlordPanMasked: "•••••4321K" },
  homeLoan: { interest: "160000.00", lender: "Fictional Home Finance", lenderAddress: null, lenderPan: null, lenderPanMasked: null },
  otherIncome: { savings: "4000.00", deposits: "12000.00", rental: DZ, other: DZ },
  previousEmployer: { employed: false, salary: DZ, pf: DZ, pt: DZ, tds: DZ },
};const PAY_RUN = {
  id: id(1701),
  reference: "PR-2026-11-01",
  kind: "regular",
  label: null,
  period: "2026-11",
  payDate: "2026-11-30",
  status: "computed",
  computedAt: "2026-11-27T08:00:00Z",
  computedBy: id(1790),
  approvedAt: null,
  approvedBy: null,
  disbursedAt: null,
  disbursedBy: null,
  youComputed: false,
  totals: {
    employees: 3,
    gross: "361666.00",
    deductions: "37363.00",
    net: "324303.00",
    employerContributions: "16688.00",
    held: 1,
    heldNet: "96333.00",
    released: 0,
    releasedNet: "0.00",
  },
};
const NAMES = {
  101: "Chennai head office",
  102: "Coimbatore",
  103: "Bengaluru Koramangala innovation and delivery centre",
  201: "Engineering",
  202: "Quality Assurance and Release Management",
  203: "Human Resources",
  250: "Engineer",
  251: "Senior Engineer",
  252: "HR Executive",
  253: "Principal Engineer, Platform Reliability and Developer Experience",
};
const pos = (b, d, g, manager) => ({
  branch: { id: id(b), name: NAMES[b] },
  department: { id: id(d), name: NAMES[d] },
  designation: { id: id(g), name: NAMES[g] },
  reportingManager: manager
    ? { id: id(800), employeeCode: "ATS-000002", displayName: "Karthik Raman" }
    : null,
});
const emp = (n, code, first, last, status, b, d, g, manager) => ({
  id: id(n),
  employeeCode: code,
  firstName: first,
  lastName: last,
  preferredName: null,
  displayName: `${first} ${last}`,
  workEmail: `${first.toLowerCase().replace(/\s+/g, ".")}.${last.toLowerCase().replace(/\s+/g, ".")}@ats-technologies-private-limited.example`,
  status,
  position: pos(b, d, g, manager),
});
const branch = (n, code, name, city, state, status = "active") => ({
  id: id(100 + n),
  code,
  name,
  city,
  state,
  stateCode: { "Tamil Nadu": "IN-TN", Karnataka: "IN-KA" }[state] ?? null,
  defaultShiftId: n <= 2 ? id(1501) : null,
  status,
  // UX-B-026 (D-79): the company's head office.
  headOffice: n === 1,
  version: `"${n}"`,
  // Z-51b (IMP-347): the card's head and figures; D-80 (5) the open positions.
  head: n === 1 ? { id: id(1), employeeCode: "ATS-000001", displayName: "Divya Natarajan" } : null,
  summary: {
    activePeople: [0, 128, 42, 64, 0][n] ?? 0,
    holidaysThisYear: status === "active" ? 14 : null,
    geofenceRadiusM: n === 1 ? 150 : null,
    ptRegistered: n <= 2,
    openPositions: [0, 3, 1, 0, 0][n] ?? 0,
  },
});
// Z-35a (D-25): each holiday has a type; festival dates may be tentative.
const holidays = [
  ["2026-01-01", "New Year's Day", "national", false],
  ["2026-01-15", "Pongal", "festival", false],
  ["2026-01-26", "Republic Day", "national", false],
  [
    "2026-04-14",
    "Tamil New Year and Dr Ambedkar Jayanti (observed by every branch)",
    "regional",
    false,
  ],
  ["2026-08-15", "Independence Day", "national", false],
  ["2026-11-08", "Deepavali", "festival", true],
  // Z-35b (D-25 (2)): an optional holiday, chosen by employees within the yearly limit.
  ["2026-02-15", "Maha Shivaratri", "festival", false, true],
].map(([date, name, type, tentative, optional = false], i) => ({ id: id(300 + i), date, name, type, tentative, optional }))
  .sort((a, b) => a.date.localeCompare(b.date));
// Clients & projects (S11), with worst-case names.
const PROJECT = {
  id: id(951),
  code: "NW-PORTAL-REBUILD",
  name: "Customer self-service portal rebuild for the retail and wholesale divisions",
  description:
    "Rebuild of the self-service portal, with order tracking, returns and invoices for every region.",
  client: {
    id: id(941),
    code: "NORTHWIND-GLOBAL-01",
    name: "Northwind Retail and Wholesale Distribution Private Limited",
  },
  manager: {
    id: id(801),
    employeeCode: "ATS-000101",
    displayName: "Karthik Raman",
  },
  billable: true,
  estimatedHours: "2400.00",
  startDate: "2026-04-01",
  endDate: null,
  status: "active",
  // IMP-133: the budget warning from 80% (2,112.5 of 2,400 h is 88%) and a Jira key.
  warnAtPercent: 80,
  externalKey: "NWP",
  approvedHours: "2112.50",
  version: '"7"',
};
// Z-36: an income report with a long client and project name, two currencies and a claim.
const INCOME = (months) => {
  const client = { id: id(971), code: "NORTHWIND", name: "Northwind Retail and Wholesale Distribution Private Limited" };
  const project = { id: id(951), code: "NW-PORTAL", name: "Customer self-service portal rebuild and data migration programme" };
  return {
    from: "2026-04-01",
    to: "2027-03-31",
    rows: months.flatMap((month, i) => [
      { month, client, project, currency: "INR", approvedHours: 120 + i, approvedAmount: "288000.00", pendingHours: i === 1 ? 40 : 0, pendingAmount: i === 1 ? "96000.00" : "0.00" },
      ...(i === 1 ? [{ month, client, project: { ...project, id: id(952), code: "NW-US", name: "Northwind US storefront" }, currency: "USD", approvedHours: 12.5, approvedAmount: "625.00", pendingHours: 0, pendingAmount: "0.00" }] : []),
    ]),
    expenses: [{ client, project, verified: "18250.00", waiting: "4200.50", claims: 7, people: 3 }],
  };
};
const ASSIGNMENT = {
  id: id(961),
  project: { id: id(951), code: "NW-PORTAL-REBUILD", name: PROJECT.name, client: PROJECT.client },
  employee: {
    id: id(802),
    employeeCode: "ATS-000291",
    displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan",
  },
  startDate: "2026-04-01",
  endDate: null,
  allocationPercent: "60.00",
  billable: true,
  roleOnProject: "Technical lead for payments, invoicing and returns",
  version: '"8"',
};

const LEAVE_TYPES = [
  {
    id: id(1001),
    code: "CL",
    name: "Casual leave",
    paid: true,
    annualDays: "12",
    status: "active",
    version: '"1"',
  },
  {
    id: id(1002),
    code: "SL",
    name: "Sick leave",
    paid: true,
    annualDays: "12",
    status: "active",
    version: '"1"',
  },
  {
    id: id(1003),
    code: "EL",
    name: "Earned leave, including leave carried over by policy decision",
    paid: true,
    annualDays: "15",
    status: "active",
    version: '"1"',
  },
  {
    id: id(1004),
    code: "LOP",
    name: "Loss of pay",
    paid: false,
    annualDays: null,
    status: "active",
    version: '"1"',
  },
  {
    id: id(1005),
    code: "OLD_CO",
    name: "Compensatory off (retired)",
    paid: true,
    annualDays: "2",
    status: "inactive",
    version: '"1"',
  },
  {
    id: id(1006),
    code: "ML",
    name: "Maternity leave (birth, adoption or commissioning)",
    paid: true,
    annualDays: null,
    status: "active",
    version: '"1"',
    kind: "maternity",
    accrual: "none",
  },
].map((t) => ({
  // IMP-154: how each type gives its days; earned leave accrues monthly and carries forward.
  kind: t.paid ? "regular" : "unpaid",
  accrual: t.code === "EL" ? "monthly" : t.annualDays == null ? "none" : "yearly_upfront",
  accrualPerMonth: t.code === "EL" ? "1.25" : null,
  carryForwardCap: null,
  lapseAtYearEnd: t.code !== "EL",
  encashOnExit: t.code === "EL",
  ...t,
}));
const ref = (t) => ({ id: t.id, code: t.code, name: t.name, paid: t.paid });
const LEAVE_BALANCES = [
  {
    leaveType: ref(LEAVE_TYPES[0]),
    year: 2026,
    allowance: "12",
    carriedForward: "0",
    adjusted: "-0.5",
    taken: "6.5",
    pending: "2",
    available: "3",
  },
  {
    leaveType: ref(LEAVE_TYPES[1]),
    year: 2026,
    allowance: "12",
    carriedForward: "0",
    adjusted: "0",
    taken: "1",
    pending: "0",
    available: "11",
  },
  {
    leaveType: ref(LEAVE_TYPES[2]),
    year: 2026,
    allowance: "15",
    carriedForward: "28.5",
    adjusted: "2",
    taken: "4",
    pending: "5",
    available: "8",
  },
  {
    leaveType: ref(LEAVE_TYPES[3]),
    year: 2026,
    allowance: null,
    carriedForward: "0",
    adjusted: "0",
    taken: "3",
    pending: "0",
    available: null,
  },
];
// Shifts and attendance policy (IMP-147; BR-ATT-001 provisional defaults), worst-case names.
const SHIFT_SRC = "Provisional default (BR-ATT-001): research 2026-12-15 items 3 and 17";
const SHIFT_REF = { id: id(1501), name: "General", startTime: "09:00", endTime: "18:00" };
const SHIFT = (n, name, kind, startTime, endTime, extra = {}) => ({
  id: id(1500 + n),
  name,
  kind,
  startTime,
  endTime,
  breakMinutes: 60,
  weekdays: [1, 2, 3, 4, 5],
  coreStart: null,
  coreEnd: null,
  netMinutes: 480,
  crossesMidnight: endTime <= startTime,
  active: true,
  source: null,
  branches: [],
  version: `"${n}"`,
  ...extra,
});
const SHIFTS = [
  SHIFT(1, "General", "fixed", "09:00", "18:00", { source: "Provisional default (BR-ATT-001)", branches: [{ id: id(101), name: "Chennai head office" }, { id: id(102), name: "Coimbatore" }] }),
  SHIFT(2, "Flexi", "flexi", "08:00", "20:00", { breakMinutes: 0, coreStart: "11:00", coreEnd: "16:00" }),
  SHIFT(3, "US support for the North American enterprise customers", "fixed", "18:30", "03:30", { weekdays: [1, 2, 3, 4, 5, 6] }),
  SHIFT(4, "Old early shift", "fixed", "07:00", "16:00", { active: false }),
];
const STATE_RULES = [
  { stateCode: "IN-KA", name: "Karnataka", dailyCapMinutes: 540, nightStart: "19:00", nightEnd: "06:00", source: SHIFT_SRC },
  { stateCode: "IN-MH", name: "Maharashtra", dailyCapMinutes: 600, nightStart: "21:30", nightEnd: "07:00", source: SHIFT_SRC },
  { stateCode: "IN-TG", name: "Telangana", dailyCapMinutes: 600, nightStart: "20:30", nightEnd: "06:00", source: SHIFT_SRC },
  { stateCode: "IN-TN", name: "Tamil Nadu", dailyCapMinutes: 480, nightStart: "20:00", nightEnd: "06:00", source: SHIFT_SRC },
  { stateCode: "*", name: "State not set", dailyCapMinutes: 480, nightStart: "19:00", nightEnd: "07:00", source: SHIFT_SRC },
];
const ATT_SETTINGS = {
  // UX-C-032 (D-82): the attendance policy HR linked.
  policyDocument: { id: "0190a0a0-0000-7000-8000-000000000d02", title: "Leave policy", archived: false, published: true },
  graceMinutes: 15,
  // IMP-156/157: the half-day threshold and the "Absent?" flag (owner decision 2026-12-16 items 2, 3).
  halfDayMinutes: 270,
  absentFlagEnabled: true,
  earlyLeaveMinutes: 15,
  missedCheckOutFlagDays: 3,
  correctionDays: 60,
  flagReviewDay: 1,
  overtimeWeeklyMinutes: 2880,
  overtimeRatePercent: 200,
  overtimeDayDivisor: 26,
  overtimeDailyMinutes: 480,
  devicesEnabled: true,
  source: "Owner decision 2026-12-16 (items 2, 3); provisional default (BR-ATT-001)",
  safeguards: {
    items: ["transport", "gps", "cctv"],
    complete: false,
    confirmedAt: "2026-12-15T05:00:00Z",
    confirmedBy: "Lakshmi Sundaram from People Operations and Employee Experience",
    rule: "Women may work in the state's night hours only with their written consent and these safeguards in place (OSH Code s.43). Recorded, not judged.",
  },
  rules: STATE_RULES,
  version: '"3"',
};
// Attendance (S9): December 2026 with every kind of day, a long holiday name and leave name.
const at = (d, hm) => new Date(`${d}T${hm}:00+05:30`).toISOString();
const ATT_DAYS = Array.from({ length: 31 }, (_, i) => {
  const date = `2026-12-${String(i + 1).padStart(2, "0")}`;
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  const blank = {
    date,
    kind: "upcoming",
    punches: [],
    firstIn: null,
    lastOut: null,
    workedMinutes: 0,
    leave: null,
    holiday: null,
    correction: null,
    shift: null,
    marks: [],
    workFromHome: false,
    flag: null,
  };
  if (dow === 0 || dow === 6) return { ...blank, kind: "weekly_off" };
  if (i === 2)
    return {
      ...blank,
      kind: "holiday",
      holiday:
        "Karthigai Deepam and the regional festival of lights (Chennai head office)",
    };
  if (i === 3)
    return {
      ...blank,
      kind: "leave",
      leave: "Earned leave, including leave carried over by policy decision",
    };
  if (i === 7) return { ...blank, kind: "no_record", correction: "pending" };
  // IMP-157: a past working day without a check-in or leave, flagged for HR.
  if (i === 8) return { ...blank, kind: "no_record", flag: { id: id(1531), kind: "absent", status: "open" } };
  // Z-51c: an upcoming working day has its scheduled shift, as the API gives it.
  if (i > 10) return { ...blank, shift: SHIFT_REF };
  const ps = [
    {
      id: id(1300 + i * 4),
      punchedAt: at(date, "09:12"),
      direction: "in",
      source: "web",
    },
    {
      id: id(1301 + i * 4),
      punchedAt: at(date, "13:02"),
      direction: "out",
      source: "web",
    },
    {
      id: id(1302 + i * 4),
      punchedAt: at(date, "13:48"),
      direction: "in",
      source: "web",
    },
    {
      id: id(1303 + i * 4),
      punchedAt: at(date, "18:41"),
      direction: "out",
      source: "web",
    },
  ];
  return {
    ...blank,
    kind: "worked",
    punches: ps,
    firstIn: ps[0].punchedAt,
    lastOut: ps[3].punchedAt,
    workedMinutes: 523,
    correction: i === 1 ? "approved" : null,
    // IMP-154: an approved work-from-home day counts as present (item 21).
    workFromHome: i === 1,
    shift: SHIFT_REF,
    // IMP-147: late marks, recorded only; one day also over the state's daily limit.
    marks: i === 9 ? ["late"] : i === 10 ? ["late", "over_daily_limit"] : [],
  };
});
// Z-51c: today's check-in two hours ago, so the dashboard's ring and timeline show a real day.
const CHECKED_IN_AT = new Date(Date.now() - 2 * 3600_000);
const ATT_TODAY = {
  date: CHECKED_IN_AT.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
  checkedIn: true,
  locationRequested: false,
  punches: [
    {
      id: id(1399),
      punchedAt: CHECKED_IN_AT.toISOString(),
      direction: "in",
      source: "web",
    },
  ],
};
const correctionOf = (n, over) => ({
  id: id(1400 + n),
  employee: {
    id: id(802),
    employeeCode: "ATS-000102",
    displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan",
  },
  workDate: "2026-12-08",
  checkIn: "09:15",
  checkOut: "18:45",
  checkOutNextDay: false,
  reason:
    "Biometric gate was down and the web check-in page would not load on the client site's guest network all morning",
  status: "pending",
  approvalRequestId: id(1450 + n),
  decisionComment: null,
  createdAt: "2026-12-09T05:00:00Z",
  ...over,
});
const CORRECTIONS = [
  correctionOf(1, {}),
  correctionOf(2, {
    employee: {
      id: id(804),
      employeeCode: "ATS-000104",
      displayName: "Meena Krishnan",
    },
    workDate: "2026-12-07",
    reason: "Forgot to check out",
    checkIn: "10:00",
    checkOut: "19:30",
  }),
  correctionOf(3, {
    status: "approved",
    workDate: "2026-12-02",
    reason: "Client visit all day",
    // Z-32b (D-22b (7)): a night shift's correction ends the next day.
    checkIn: "22:00",
    checkOut: "06:00",
    checkOutNextDay: true,
  }),
  correctionOf(4, {
    status: "rejected",
    workDate: "2026-11-27",
    reason: "Worked from home",
    decisionComment:
      "Work from home is not available until the policy is decided; please apply for leave instead",
  }),
];

// Timesheets (S12): any week, built from its Monday, with worst-case names, a returned week
// with a long reason and a 12-hour day.
const plusDays = (d, n) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000)
    .toISOString()
    .slice(0, 10);
const TS_ASHA = {
  id: id(802),
  employeeCode: "ATS-000102",
  displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan",
};
const TS_CLIENT_A = {
  id: id(1501),
  code: "KAV",
  name: "Kaveri Retail and Consumer Distribution Private Limited",
};
const TS_CLIENT_B = { id: id(1502), code: "MER", name: "Meridian Health" };
const TS_POS = {
  id: id(1511),
  code: "POS",
  name: "Point of Sale Modernisation and Store Systems Consolidation",
};
const TS_CLM = { id: id(1512), code: "CLM", name: "Claims Portal" };
const tsEntry = (n, workDate, over) => ({
  id: id(1520 + n),
  workDate,
  project: TS_POS,
  client: TS_CLIENT_A,
  jiraRef: "KRTPOSMODERNISATION-104251",
  title:
    "Refactor tender reconciliation for split payments across card, UPI and store credit with partial refunds",
  estimatedHours: 6,
  actualHours: 7.5,
  ...over,
});
const tsWeek = (ws) => ({
  id: id(1530),
  employee: TS_ASHA,
  weekStart: ws,
  status: "rejected",
  approvalRequestId: id(1531),
  decisionComment:
    "Please split Wednesday's twelve hours by task and add the Jira keys for the store systems work, so the client invoice can show each change request separately",
  submittedAt: `${plusDays(ws, 4)}T12:30:00Z`,
  updatedAt: `${plusDays(ws, 5)}T04:10:00Z`,
  approver: "Karthik Raman Subramanian Iyer",
  dailyLimitHours: 12,
  // UX-C-009 (D-78 (3)): the shift's 5 days of 8 hours.
  targetHours: 40,
  // IMP-161: the week's rules (due the next Monday 12:00 IST), submitted late, not reopened.
  rules: { version: 1, deadlineAt: `${plusDays(ws, 7)}T06:30:00Z`, noteAboveHours: 9, donePercentEnabled: false, reopenEnabled: true },
  late: true,
  overdue: false,
  reopened: null,
  canReopen: false,
  // Z-34a (D-23 (1), (3)): one long question from a project manager.
  canWithdraw: false,
  queries: [
    {
      id: id(1571),
      entryId: id(1572),
      project: { id: id(1573), code: "POS", name: "Point-of-sale modernisation for the southern region stores" },
      note: "Which ticket does Monday's three-hour review belong to? It reads like the reconciliation fix, but the Jira reference points at the release checklist instead.",
      askedBy: "Karthik Raman Subramanian Iyer",
      at: `${plusDays(ws, 4)}T05:00:00Z`,
      sentBack: false,
    },
  ],
  entries: [
    tsEntry(1, ws),
    tsEntry(2, ws, {
      project: TS_CLM,
      client: TS_CLIENT_B,
      jiraRef: "MHC-311",
      title: "Claims status API",
      estimatedHours: 1,
      actualHours: 0.75,
    }),
    tsEntry(3, plusDays(ws, 1), {
      jiraRef: null,
      title: "Sprint review",
      estimatedHours: 1,
      actualHours: 1,
    }),
    tsEntry(4, plusDays(ws, 2), {
      estimatedHours: 8,
      actualHours: 12,
      note: "Store cut-over night with the payment gateway vendor: reconciliation reran twice after the UPI settlement file arrived late, and the rollback rehearsal took the last three hours",
    }),
    tsEntry(5, plusDays(ws, 3), {
      project: TS_CLM,
      client: TS_CLIENT_B,
      jiraRef: "MHC-318",
      title: "Pre-authorisation workflow, including the insurer callbacks",
      estimatedHours: 8,
      actualHours: 8.25,
    }),
  ],
});
const tsProjects = (ws) => ({
  data: [
    { project: TS_POS, client: TS_CLIENT_A, from: ws, to: plusDays(ws, 6) },
    { project: TS_CLM, client: TS_CLIENT_B, from: ws, to: plusDays(ws, 4) },
  ],
});
const tsSummary = (n, ws, status) => ({
  id: id(1540 + n),
  employee: TS_ASHA,
  weekStart: ws,
  status,
  actualHours: 41.5,
  estimatedHours: 40,
  entryCount: 9,
  submittedAt: `${plusDays(ws, 4)}T12:30:00Z`,
  late: null,
  overdue: false,
});
const TS_WEEKS = [
  tsSummary(1, "2026-11-30", "submitted"),
  // IMP-161: an approved week submitted late, and a returned week past its deadline.
  { ...tsSummary(2, "2026-11-23", "approved"), late: true },
  { ...tsSummary(3, "2026-11-16", "rejected"), late: false, overdue: true },
  {
    ...tsSummary(4, "2026-11-09", "submitted"),
    employee: {
      id: id(804),
      employeeCode: "ATS-000104",
      displayName: "Meena Krishnan",
    },
    actualHours: 8,
    entryCount: 1,
  },
];

// Assets (S13): an inventory, Asha's devices and requests to IT at each stage.
const AS_HOLDER = {
  id: id(1400),
  employeeCode: "ATS-000001",
  displayName: "Asha Raman",
};
const AS_ARJUN = {
  id: id(1401),
  employeeCode: "ATS-000003",
  displayName: "Arjun Subramanian",
};
const asset = (n, tag, category, name, status, holder, over = {}) => ({
  id: id(n),
  tag,
  category,
  name,
  serialNumber: `SN${n}X${tag.slice(-3)}`,
  purchaseDate: "2025-06-10",
  purchaseValue: "98500.00",
  vendor: "Redington",
  warrantyEnd: "2028-06-09",
  // Z-37c (D-27 (8)): when the device is due to be replaced.
  refreshOn: "2029-06-10",
  status,
  notes: null,
  holder,
  // Z-37a: the branch that keeps it (id 101 is the Chennai head office in /api/v1/branches).
  branch: { id: id(101), name: "Chennai head office" },
  updatedAt: "2026-12-01T08:00:00Z",
  ...over,
});
// IMP-169: accessories (e2e/accessories.spec.ts).
const ACC_ITEM = "0198b000-0000-7000-8000-00000000f001";
const ACC_MOUSE = "0198b000-0000-7000-8000-00000000c001";
const ACC_HEADSET = "0198b000-0000-7000-8000-00000000c002";
const ACC_CHARGER = "0198b000-0000-7000-8000-00000000c003";
const ASSETS = [
  asset(
    1601,
    "LAP-0101",
    "laptop",
    "Lenovo ThinkPad T14 Gen 4",
    "assigned",
    AS_HOLDER,
  ),
  asset(
    1602,
    "LAP-0102",
    "laptop",
    "Dell Latitude 5440",
    "assigned",
    AS_ARJUN,
    { purchaseValue: "84000.00", warrantyEnd: "2027-02-14" },
  ),
  asset(
    1603,
    "MON-0201",
    "monitor",
    "Dell P2422H 24-inch",
    "assigned",
    AS_HOLDER,
    { purchaseValue: "16500.00" },
  ),
  asset(1604, "PHN-0301", "phone", "Samsung Galaxy A54", "in_stock", null, {
    purchaseValue: "38999.00",
    warrantyEnd: "2026-03-04",
    vendor: "Samsung Store",
  }),
  asset(
    1605,
    "LAP-0104",
    "laptop",
    "HP EliteBook 840 G10 with a deliberately long model name for wrapping",
    "in_stock",
    null,
    { serialNumber: null },
  ),
  asset(1606, "LAP-0105", "laptop", "Lenovo ThinkPad E14", "in_repair", null, {
    warrantyEnd: "2026-07-11",
    branch: null,
  }),
  asset(1607, "LAP-0090", "laptop", "Dell Vostro 3500", "retired", null, {
    warrantyEnd: "2023-09-30",
    notes: "Battery swollen; disposed",
  }),
];
const AS_CUSTODY = [
  {
    id: id(1611),
    employee: AS_HOLDER,
    assignedOn: "2026-01-05",
    conditionOut: "new",
    acknowledgedAt: null,
    returnedOn: null,
    conditionIn: null,
    returnNote: null,
    dueOn: "2026-12-31",
  },
  {
    id: id(1612),
    dueOn: null,
    employee: AS_ARJUN,
    assignedOn: "2025-07-01",
    conditionOut: "good",
    acknowledgedAt: "2025-07-01T05:00:00Z",
    returnedOn: "2025-12-20",
    conditionIn: "fair",
    returnNote: "Scratched lid; keyboard cleaned",
  },
];
const assetRef = (a) => ({ id: a.id, tag: a.tag, name: a.name });
const assetRequest = (
  n,
  employee,
  kind,
  a,
  details,
  urgency,
  status,
  note,
  day,
) => ({
  id: id(n),
  employee,
  kind,
  asset: a ? assetRef(a) : null,
  details,
  urgency,
  status,
  resolutionNote: note,
  createdAt: `2026-12-${day}T04:30:00Z`,
  updatedAt: `2026-12-${day}T04:30:00Z`,
  // D-78 (9), D-80 (12): when it closed, its last SLA day, and a loaner asked for with a repair.
  closedAt: status === "closed" ? `2026-12-${day}T09:30:00Z` : null,
  dueOn: kind === "return" ? null : `2026-12-${String(Math.min(31, Number(day) + (kind === "repair" ? 3 : 5))).padStart(2, "0")}`,
  loanerWanted: kind === "repair",
  loaner: null,
});
const ASSET_REQUESTS = [
  assetRequest(
    1621,
    AS_ARJUN,
    "repair",
    ASSETS[1],
    "The battery drains in about two hours, even on light work",
    "high",
    "submitted",
    null,
    "11",
  ),
  assetRequest(
    1622,
    AS_HOLDER,
    "new_item",
    null,
    "A USB-C hub with HDMI for client demos",
    "normal",
    "approved",
    "Ordered; arriving this week",
    "08",
  ),
  assetRequest(
    1623,
    AS_ARJUN,
    "replacement",
    ASSETS[1],
    "The screen cracked after a fall; touch works only on the left half of the panel",
    "high",
    "with_vendor",
    "With the service centre, Anna Nagar",
    "06",
  ),
  assetRequest(
    1624,
    AS_HOLDER,
    "repair",
    ASSETS[2],
    "Flickers when the laptop wakes",
    "low",
    "closed",
    "Cable replaced",
    "01",
  ),
];

const leaveReq = (n, over) => ({
  id: id(1100 + n),
  employee: {
    id: id(802),
    employeeCode: "ATS-000291",
    displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan",
  },
  leaveType: ref(LEAVE_TYPES[0]),
  startDate: "2026-12-21",
  endDate: "2026-12-23",
  startHalf: "full",
  endHalf: "full",
  days: "3",
  reason:
    "Travelling home to Madurai for my sister's wedding and the family functions around it",
  status: "pending",
  approvalRequestId: id(1150 + n),
  decisionComment: null,
  createdAt: "2026-12-09T04:30:00Z",
  version: '"1"',
  shortNotice: false,
  certificateMissing: false,
  documents: [],
  ...over,
});
const LEAVE_REQUESTS = [
  // Z-30a2 (D-20 (2)): a request with its certificate attached.
  leaveReq(1, {
    documents: [{ id: id(1199), purpose: "leave_document", originalName: "Medical certificate.pdf", contentType: "application/pdf", sizeBytes: 48211, status: "ready", createdAt: "2026-12-09T04:31:00Z" }],
  }),
  leaveReq(2, {
    leaveType: ref(LEAVE_TYPES[2]),
    startDate: "2027-01-04",
    endDate: "2027-01-08",
    days: "5",
    reason: null,
    // Z-30a1 (D-20): flagged for the approver.
    shortNotice: true,
    certificateMissing: true,
    employee: {
      id: id(804),
      employeeCode: "ATS-000104",
      displayName: "Meena Krishnan",
    },
  }),
  leaveReq(3, {
    status: "approved",
    startDate: "2026-11-12",
    endDate: "2026-11-13",
    days: "2",
    reason: "Family function",
    decisionComment: "Approved",
  }),
  leaveReq(4, {
    status: "rejected",
    leaveType: ref(LEAVE_TYPES[1]),
    startDate: "2026-12-14",
    endDate: "2026-12-14",
    endHalf: "first_half",
    days: "0.5",
    decisionComment:
      "Release day for the Northwind portal; please move it to the following week if you can",
  }),
  leaveReq(5, {
    status: "cancelled",
    leaveType: ref(LEAVE_TYPES[3]),
    startDate: "2026-10-05",
    endDate: "2026-10-09",
    days: "5",
  }),
];

// Announcements (IMP-116): posts in every state, two pinned, one for a branch with a very long
// name, one for a department, with a very long title and a multi-line body. The list answers the
// same for every status filter. Fictional content.
const ANN_ALL = { kind: "all", id: null, name: null };
const ANN = (n, over) => ({
  id: id(1900 + n), title: "2027 holiday calendar is out", body: "Each branch has its own list. Open Holidays to see yours and add every holiday to your calendar.",
  audience: ANN_ALL, pinned: false, emailRequested: false, status: "published", publishAt: null, publishedAt: "2026-12-07T04:30:00Z", archivedAt: null,
  reads: 9, audienceSize: 14, updatedAt: "2026-12-07T04:30:00Z", version: '"1"', ...over,
});
const ANN_POSTS = [
  ANN(1, { pinned: true, emailRequested: true }),
  ANN(2, {
    title: "Updated work-from-home guidelines for every team across the Bengaluru Koramangala innovation and delivery centre and the head office",
    body: "From January, teams agree their office days with their manager.\nBook a desk at least a day ahead, and keep your status current in chat.",
    pinned: true, publishedAt: "2026-12-01T05:00:00Z", reads: 12,
  }),
  ANN(3, {
    title: "Power maintenance on Saturday", body: "The building switches to generator power from 9 am to 1 pm. Shut down desktops on Friday evening.",
    audience: { kind: "branch", id: id(103), name: "Bengaluru Koramangala innovation and delivery centre" }, publishedAt: "2026-12-05T05:00:00Z", reads: 2, audienceSize: 4,
  }),
  ANN(4, { title: "Health insurance top-up: enrolment opens", body: "You can add a top-up to the group health cover for yourself and your family.", status: "scheduled", publishedAt: null, publishAt: "2027-01-04T03:30:00Z", reads: 0 }),
  ANN(5, {
    title: "Engineering all-hands in January", body: "Agenda: the platform roadmap, the release calendar and the on-call rota.", status: "draft", publishedAt: null, reads: 0,
    audience: { kind: "department", id: id(201), name: "Engineering" },
  }),
];
const FEED_ITEM = (p, read) => ({ id: p.id, title: p.title, body: p.body, audience: p.audience, pinned: p.pinned, publishedAt: p.publishedAt, read, readAt: read ? p.publishedAt : null });

Object.assign(LISTS, {
  "/api/v1/hr/announcements": { kpis: { publishedLast30Days: 3, scheduled: 1, drafts: 1, readRate: 64 }, data: ANN_POSTS },
  "/api/v1/announcements": { unread: 2, data: [FEED_ITEM(ANN_POSTS[0], false), FEED_ITEM(ANN_POSTS[1], true), FEED_ITEM(ANN_POSTS[2], false)] },
  // UX-B-026 (D-80 (5)): job openings (open ones; the list ignores the query).
  "/api/v1/job-openings": {
    data: [
      { id: id(1801), title: "Senior Engineer", department: { id: id(201), name: "Engineering" }, branch: { id: id(101), name: "Chennai head office" }, designation: null, positions: 2, status: "open", targetDate: "2027-02-01", createdAt: "2026-12-20T05:30:00Z", closedAt: null, version: '"1801"' },
      { id: id(1802), title: "HR Executive", department: { id: id(203), name: "Human Resources" }, branch: { id: id(101), name: "Chennai head office" }, designation: null, positions: 1, status: "open", targetDate: null, createdAt: "2026-12-18T05:30:00Z", closedAt: null, version: '"1802"' },
      { id: id(1803), title: "Field Technician", department: { id: id(201), name: "Engineering" }, branch: { id: id(102), name: "Coimbatore" }, designation: null, positions: 1, status: "open", targetDate: "2027-01-15", createdAt: "2026-12-15T05:30:00Z", closedAt: null, version: '"1803"' },
    ],
  },
  "/api/v1/branches": {
    data: [
      branch(1, "CHN", "Chennai head office", "Chennai", "Tamil Nadu"),
      branch(2, "CBE", "Coimbatore", "Coimbatore", "Tamil Nadu"),
      branch(
        3,
        "BLR-KORAMANGALA",
        "Bengaluru Koramangala innovation and delivery centre",
        "Bengaluru",
        "Karnataka",
      ),
      branch(4, "PUN", "Pune", null, null, "inactive"),
    ],
  },
  "/api/v1/departments": {
    data: [
      {
        id: id(201),
        name: "Engineering",
        parentDepartmentId: null,
        status: "active",
        version: '"1"',
      },
      {
        id: id(202),
        name: "Quality Assurance and Release Management",
        parentDepartmentId: id(201),
        status: "active",
        version: '"2"',
      },
      {
        id: id(203),
        name: "Human Resources",
        parentDepartmentId: null,
        status: "active",
        version: '"3"',
      },
      {
        id: id(204),
        name: "Legacy Support",
        parentDepartmentId: null,
        status: "inactive",
        version: '"4"',
      },
    ],
  },
  "/api/v1/designations": {
    data: [
      "Engineer",
      "Senior Engineer",
      "Principal Engineer, Platform Reliability and Developer Experience",
      "HR Executive",
    ].map((name, i) => ({
      id: id(250 + i),
      name,
      status: "active",
      // IMP-145: the first three sit in grades; the last has none.
      gradeId: i < 3 ? id(270 + i) : null,
      version: `"${i + 1}"`,
    })),
  },
  // IMP-145: grades and master data, with long names; bands are pay data on Payroll settings (Z-41b).
  "/api/v1/grades": {
    data: [
      { code: "G1", name: "Associate", level: 1, people: 12 },
      { code: "G2", name: "Engineer I", level: 2, people: 1 },
      { code: "PRINCIPAL-ENGINEER", name: "Principal engineering and architecture leadership band", level: 9, people: 1234 },
      { code: "G0", name: "Retired band", level: 0, people: 0, status: "inactive" },
    ].map((g, i) => ({
      id: id(270 + i),
      status: "active",
      designations: i < 3 ? [{ id: id(250 + i), name: ["Engineer", "Senior Engineer", "Principal Engineer, Platform Reliability and Developer Experience"][i] }] : [],
      version: `"${i + 1}"`,
      ...g,
    })),
    ctcBand: { status: "payroll_only", note: "Pay data · set in Payroll settings" },
  },
  "/api/v1/master-lists": {
    data: [
      ["employee_statuses", "People & HR", "Employee statuses", "Shown on profiles and used in filters", false, 4, 0, "Set by the system: the employee lifecycle drives probation, notice and exit."],
      ["family_relations", "People & HR", "Family relations", "For nominees and emergency contacts", true, 6, 0, null],
      ["banks", "Payroll & banking", "Banks", "For salary accounts and the bank file", true, 3, 1, null],
      ["countries", "Travel & immigration", "Countries", "For passports, visas and client locations", true, 0, 0, null],
      ["helpdesk_categories", "Help desk", "Help desk categories", "The queues a ticket goes to", false, 4, 0, "Set by the system: each category is a queue handled through Roles."],
    ].map(([key, group, name, description, editable, values, hidden, fixedNote]) => ({ key, group, name, description, editable, values, hidden, fixedNote })),
    routing: [
      { queue: "it", category: "IT", handlers: [{ userId: id(601), name: LONGEST, allBranches: true }] },
      { queue: "hr", category: "HR", handlers: [] },
      { queue: "payroll", category: "Payroll", handlers: [{ userId: id(602), name: "Lakshmi Sundaram", allBranches: false }] },
      { queue: "facilities", category: "Facilities", handlers: [] },
    ],
  },
  "/api/v1/master-lists/banks/values": {
    list: { key: "banks", group: "Payroll & banking", name: "Banks", description: "For salary accounts and the bank file", editable: true, values: 3, hidden: 1, fixedNote: null },
    data: [
      ["Canara Bank", true],
      ["The Karur Vysya Co-operative Urban Development and Savings Bank Limited", true],
      ["Old Bank", false],
    ].map(([label, active], i) => ({ id: id(280 + i), code: null, label, active, sortOrder: i, usedBy: null, version: `"${i + 1}"` })),
    suggested: { source: "Provisional default (design Organisation.dc.html, sample values)", values: ["HDFC Bank", "ICICI Bank", "Canara Bank"], missing: 2 },
  },
  "/api/v1/master-lists/employee_statuses/values": {
    list: { key: "employee_statuses", group: "People & HR", name: "Employee statuses", description: "Shown on profiles and used in filters", editable: false, values: 4, hidden: 0, fixedNote: "Set by the system: the employee lifecycle drives probation, notice and exit." },
    data: [
      ["probation", "Probation"],
      ["active", "Active"],
      ["on_notice", "On notice"],
      ["exited", "Exited"],
    ].map(([code, label], i) => ({ id: null, code, label, active: true, sortOrder: i, usedBy: null, version: null })),
    suggested: null,
  },
  "/api/v1/holiday-calendars": {
    data: [
      {
        id: id(401),
        year: 2026,
        status: "draft",
        publishedAt: null,
        branch: null,
        holidays,
      },
      {
        id: id(402),
        year: 2025,
        status: "published",
        publishedAt: "2025-01-02T04:00:00Z",
        branch: null,
        holidays: [],
      },
    ],
  },
  "/api/v1/me/holidays": {
    data: holidays.map((h) => (h.optional ? { ...h, choice: null } : h)),
    optionalHolidays: { leaveTypeId: id(960), limit: 2, chosen: 0 },
  },
  // Users & roles (04-01 to 04-03): worst-case names, a Tamil name, a long email.
  "/api/v1/permissions": {
    data: [
      ["employees.directory.view", "See the employee directory", false],
      ["employees.records.view", "View employee records", true],
      ["employees.records.manage", "Edit employee records", true],
      ["employees.invitations.create", "Invite employees to sign in", false],
      ["holidays.view", "View published holiday calendars", false],
      [
        "organization.structure.view",
        "View branches, departments and designations",
        false,
      ],
      ["projects.assignments.view", "View project assignments", false],
    ].map(([code, description, sensitive]) => ({
      code,
      description,
      sensitive,
      scopes: ["all", "branch"],
    })),
  },
  "/api/v1/roles": {
    data: [
      {
        key: "employee",
        name: "Employee",
        use: [
          "employees.directory.view",
          "holidays.view",
          "organization.structure.view",
        ],
        may: [],
      },
      {
        key: "hr",
        name: "HR",
        use: [
          "employees.directory.view",
          "employees.records.view",
          "employees.records.manage",
          "employees.invitations.create",
          "holidays.view",
        ],
        may: ["holidays.view", "projects.assignments.view"],
      },
      {
        key: "project_manager",
        name: "Project manager and delivery lead for client engagements",
        use: ["projects.assignments.view"],
        may: [],
      },
      // Custom roles (D-02b, Z-12): one in use, one retired.
      {
        key: "custom_abcdefghabcdefghabcdefghabcdefgh",
        name: "Delivery lead, Chennai",
        description: "Leads client delivery for the Chennai accounts, with the project views they need.",
        custom: true,
        two: true,
        use: ["projects.assignments.view", "holidays.view"],
        may: [],
      },
      {
        key: "custom_hgfedcbahgfedcbahgfedcbahgfedcba",
        name: "Contract recruiter",
        description: "Retired when the recruiting contract ended.",
        custom: true,
        retired: true,
        use: ["employees.directory.view"],
        may: [],
      },
    ].map((r, i) => ({
      id: id(601 + i),
      key: r.key,
      name: r.name,
      description: r.description ?? null,
      isSystem: !r.custom,
      status: r.retired ? "retired" : "active",
      requiresTwoStep: r.key === "hr" || !!r.two,
      twoStepSetting: r.key === "hr" || !!r.two,
      version: i + 1,
      holders: [2, 1, 38, 3, 0][i] ?? 1,
      mayAssign: r.may,
      permissions: r.use.map((code) => ({ code, scope: "all", branchIds: [] })),
    })),
  },
  "/api/v1/users": {
    data: [
      {
        n: 701,
        name: "Karthik Raman",
        email: "karthik@ats.example",
        status: "active",
        two: true,
        code: "ATS-000087",
      },
      {
        n: 702,
        name: "Meenakshi Sundaram Ramachandran Venkataraghavan",
        email:
          "meenakshi.sundaram.ramachandran.venkataraghavan@ats-technologies-private-limited.example",
        status: "active",
        two: false,
        code: "ATS-000112",
      },
      {
        n: 703,
        name: "சுப்பிரமணியம் கார்த்திகேயன்",
        email: "subramaniam@ats.example",
        status: "invited",
        two: false,
        code: null,
      },
      {
        n: 704,
        name: "Ravi Kumar",
        email: "ravi@ats.example",
        status: "disabled",
        two: false,
        code: "ATS-000044",
      },
    ].map((u) => ({
      id: id(u.n),
      email: u.email,
      displayName: u.name,
      status: u.status,
      disabledAt: u.status === "disabled" ? "2026-12-01T10:00:00Z" : null,
      twoStepEnabled: u.two,
      employee: u.code
        ? { id: id(u.n + 100), employeeCode: u.code, displayName: u.name }
        : null,
    })),
    page: { limit: 25, nextCursor: "next-page" },
  },
  [`/api/v1/users/${id(702)}/roles`]: {
    data: [
      {
        id: id(751),
        role: { id: id(601), key: "employee", name: "Employee" },
        allBranches: true,
        branchIds: [],
      },
      {
        id: id(752),
        role: { id: id(602), key: "hr", name: "HR" },
        allBranches: false,
        branchIds: [id(101), id(103)],
      },
    ],
  },
  // Employees (03-02, 01-02): worst-case names, a Tamil name, a long email, no position.
  "/api/v1/employees": {
    data: [
      emp(
        801,
        "ATS-000418",
        "Divya",
        "Natarajan",
        "active",
        101,
        201,
        251,
        true,
      ),
      emp(
        802,
        "ATS-000291",
        "Meenakshi Sundaram",
        "Ramachandran Venkataraghavan",
        "probation",
        103,
        202,
        253,
        true,
      ),
      emp(
        803,
        "ATS-000688",
        "சுப்பிரமணியம்",
        "கார்த்திகேயன்",
        "on_notice",
        102,
        203,
        252,
        false,
      ),
      {
        ...emp(
          804,
          "ATS-000700",
          "Ravi",
          "Shankar",
          "active",
          101,
          201,
          251,
          false,
        ),
        position: null,
        workEmail: null,
      },
      emp(805, "ATS-000044", "Kavya", "Iyer", "exited", 102, 201, 250, true),
    ],
    page: { limit: 25, nextCursor: "next-page" },
  },
  [`/api/v1/employees/${id(802)}`]: {
    ...emp(
      802,
      "ATS-000291",
      "Meenakshi Sundaram",
      "Ramachandran Venkataraghavan",
      "probation",
      103,
      202,
      253,
      true,
    ),
    middleName: null,
    mobilePhone: "+91 98401 23456",
    birthDate: "1994-03-14",
    joiningDate: "2026-09-02",
    exitDate: null,
    employmentType: "full_time",
    contractEnds: null,
    workPercent: 100,
    hasSignIn: true,
    signInStatus: "active",
  },
  // The resource planner (IMP-140/141; Resources.dc.html): a month in project scope with an
  // over-allocated worst-case name, a bench row, an unnamed other-projects share, a joiner and a
  // leaver, and every project tone.
  "/api/v1/resource-planner": (() => {
    const p = (n, code, name) => ({ id: id(n), employeeCode: code, displayName: name });
    const seg = (n, name, client, percent, billable = true) => ({ projectId: n ? id(n) : null, projectCode: n ? `P-${n}` : null, projectName: name, clientName: client, billable: n ? billable : null, percent });
    const row = (person, designation, segments, total, extra = {}) => ({
      employee: person,
      designation,
      joiningDate: "2024-04-01",
      exitDate: null,
      workingDays: 23,
      workPercent: 100,
      segments,
      totalPercent: total,
      overAllocated: total > 100,
      bench: total < 50,
      ...extra,
    });
    return {
      month: { month: "2026-12", start: "2026-12-01", end: "2026-12-31", workingDays: 23 },
      scope: "project",
      settings: { targetPercent: 85, overAllocatedAbovePercent: 100, benchBelowPercent: 50, isDefault: true, source: "Provisional default (design Resources.dc.html, illustrative)", version: '"0"' },
      kpis: { plannedUtilisationPercent: 76, overAllocatedCount: 1, benchCount: 2, people: 6 },
      rows: [
        row(p(803, "ATS-000103", "Arjun Subramanian"), "Senior Software Engineer", [seg(951, PROJECT.name, PROJECT.client.name, 80), seg(null, null, null, 40)], 120),
        row(p(806, "ATS-000106", "Divya Natarajan"), "QA Engineer", [seg(952, "Internal HR system", "Acubetech internal", 30, false)], 30),
        row(p(966, "ATS-000109", "Venkatanarasimharajuvaripeta Subrahmanyam Farhan"), "Principal Solutions Architect, Enterprise Integration and Platform Engineering", [seg(951, PROJECT.name, PROJECT.client.name, 50), seg(953, "Claims Portal", "Meridian Health", 25), seg(954, "Warehouse Tracker", "Kaveri Retail", 25)], 100),
        row(p(805, "ATS-000105", "Vignesh Murugan"), null, [seg(951, PROJECT.name, PROJECT.client.name, 50)], 50, { exitDate: "2026-12-19" }),
        // Z-92e (D-47): a branch holiday gives Sneha one working day fewer than the company.
        row(p(807, "ATS-000107", "Sneha Pillai"), "Software Engineer", [seg(955, "Payments Gateway", "Northwind Bank", 60), seg(956, "Mobile Banking", "Northwind Bank", 40)], 100, { workingDays: 22 }),
        row(p(808, "ATS-000108", "Rahul Verma"), "Software Engineer", [], 0, { joiningDate: "2026-12-07" }),
      ],
    };
  })(),
  // D-61 (d): HR's queue of staffing requests, one open (a worst-case profile) and one closed.
  "/api/v1/staffing-requests": {
    data: [
      { id: id(991), project: { id: id(971), code: "KRT-POS", name: "POS Modernisation" }, requestedBy: "Karthik Raman", profile: "React engineer with payments-gateway and offline-first point-of-sale experience", percent: 100, fromMonth: "2027-01", note: "For the checkout rebuild", status: "open", decidedBy: null, decidedAt: null, decisionNote: null, createdAt: "2026-12-20T10:00:00Z" },
      { id: id(992), project: { id: id(972), code: "MH-CLAIMS", name: "Claims Portal" }, requestedBy: "Priya Venkatesh", profile: "QA lead", percent: 50, fromMonth: "2026-12", note: null, status: "declined", decidedBy: "Meena Subramaniam", decidedAt: "2026-12-18T09:00:00Z", decisionNote: "No budget this quarter", createdAt: "2026-12-15T10:00:00Z" },
    ],
  },
  // The project manager dashboard (IMP-132; PMDashboard.dc.html): the design's week with fictional
  // people, one worst-case name, every flag kind and a queue.
  "/api/v1/pm/dashboard": (() => {
    const p = (n, code, name) => ({ id: id(n), employeeCode: code, displayName: name });
    const row = (person, status, logged, available, leaveDays, pct) => ({ employee: person, timesheetStatus: status, loggedHours: logged, availableHours: available, leaveDays, utilisationPercent: pct, workPercent: 100 });
    const flag = (kind, name, extra) => ({ kind, name, employeeId: null, projectId: null, requestId: null, percent: null, days: null, weeksInARow: null, ...extra });
    const wk = (weekStart, s, a, pend) => ({ weekStart, submittedHours: s, approvedHours: a, pendingHours: pend });
    return {
      week: { isoWeek: "2026-W48", start: "2026-11-23", end: "2026-11-29", ended: true },
      settings: { weeklyHours: 40, leaveDayHours: 8, underUtilisationPercent: 60, overUtilisationPercent: 110, approvalWaitDays: 2, isDefault: true, source: "Provisional default (IMP-131, owner directive 2026-12-13)", version: '"0"' },
      kpis: { teamSize: 8, projectCount: 2, submittedCount: 6, notSubmittedCount: 2, teamUtilisationPercent: 102, loggedHours: "228.50", availableHours: "224.00", pendingApprovals: 5, projectsAtWarn: 1 },
      people: [
        row(p(961, "ATS-000102", "Divya Natarajan"), "submitted", "41.50", "40.00", 0, 104),
        row(p(962, "ATS-000103", "Arjun Subramanian"), "submitted", "40.00", "40.00", 0, 100),
        row(p(963, "ATS-000104", "Meena Krishnan"), "submitted", "38.50", "40.00", 0, 96),
        row(p(964, "ATS-000105", "Vignesh Murugan"), "approved", "44.50", "40.00", 0, 111),
        row(p(965, "ATS-000106", "Sneha Pillai"), "submitted", "24.00", "24.00", 2, 100),
        row(p(966, "ATS-000109", "Venkatanarasimharajuvaripeta Subrahmanyam Farhan"), "approved", "40.00", "40.00", 0, 100),
        row(p(967, "ATS-000113", "Ravi Shankar"), "draft", null, "40.00", 0, null),
        row(p(968, "ATS-000110", "Karan Mehta"), "none", null, "40.00", 0, null),
      ],
      flags: [
        flag("missing_timesheet", "Karan Mehta", { employeeId: id(968) }),
        flag("missing_timesheet", "Ravi Shankar", { employeeId: id(967) }),
        // D-61 (a): the design's "Second week in a row".
        flag("over_utilised", "Vignesh Murugan", { employeeId: id(964), percent: 111, weeksInARow: 2 }),
        flag("budget", "Claims Portal", { projectId: id(972), percent: 88 }),
        flag("approval_waiting", "Sneha Pillai", { requestId: id(981), days: 4 }),
      ],
      trend: [wk("2026-10-19", "216.00", "212.00", "4.00"), wk("2026-10-26", "234.00", "230.00", "4.00"), wk("2026-11-02", "230.00", "224.00", "6.00"), wk("2026-11-09", "240.00", "238.00", "2.00"), wk("2026-11-16", "228.00", "226.00", "2.00"), wk("2026-11-23", "228.50", "84.50", "144.00")],
      projects: [
        { id: id(971), code: "KRT-POS", name: "POS Modernisation", client: { id: id(975), code: "KAVERI", name: "Kaveri Retail" }, status: "active", approvedHours: "3120.00", estimatedHours: "4800.00", usedPercent: 65, warnAtPercent: 80, atWarn: false, endDate: "2027-03-31", monthApprovedHours: "812.00", managedByMe: true },
        { id: id(972), code: "MH-CLAIMS", name: "Claims Portal", client: { id: id(976), code: "MERIDIAN", name: "Meridian Health" }, status: "active", approvedHours: "1410.00", estimatedHours: "1600.00", usedPercent: 88, warnAtPercent: 85, atWarn: true, endDate: "2027-01-15", monthApprovedHours: "286.00", managedByMe: false },
      ],
      month: { start: "2026-11-01", approvedHours: "1098.00", billableHours: "1098.00" },
      queue: [
        { requestId: id(981), kind: "timesheet_week", requestedBy: "Sneha Pillai", weekStart: "2026-11-23", hours: "24.00", startDate: null, endDate: null, days: null, submittedAt: "2026-11-30T09:00:00Z", waitingDays: 4 },
        { requestId: id(982), kind: "timesheet_week", requestedBy: "Arjun Subramanian", weekStart: "2026-11-23", hours: "40.00", startDate: null, endDate: null, days: null, submittedAt: "2026-11-30T10:00:00Z", waitingDays: 2 },
        { requestId: id(983), kind: "timesheet_week", requestedBy: "Meena Krishnan", weekStart: "2026-11-23", hours: "38.50", startDate: null, endDate: null, days: null, submittedAt: "2026-12-01T09:00:00Z", waitingDays: 1 },
        // D-61 (b): a work-from-home request, as the design's queue shows.
        { requestId: id(985), kind: "work_from_home", requestedBy: "Divya Natarajan", weekStart: null, hours: null, startDate: "2026-12-04", endDate: "2026-12-04", days: 1, submittedAt: "2026-12-01T10:30:00Z", waitingDays: 1 },
        { requestId: id(984), kind: "timesheet_week", requestedBy: "Divya Natarajan", weekStart: "2026-11-23", hours: "41.50", startDate: null, endDate: null, days: null, submittedAt: "2026-12-01T11:00:00Z", waitingDays: 1 },
      ],
    };
  })(),
  "/api/v1/projects": {
    data: [
      PROJECT,
      {
        ...PROJECT,
        id: id(952),
        code: "INT-HRMS",
        name: "Internal HR system",
        billable: false,
        manager: null,
        status: "on_hold",
        estimatedHours: null,
        externalKey: null,
        approvedHours: "0.00",
        client: { id: id(942), code: "INTERNAL", name: "Acubetech internal" },
      },
      {
        ...PROJECT,
        id: id(953),
        code: "BP-TRACK",
        name: "Fleet tracking app",
        startDate: "2025-06-01",
        endDate: "2026-11-27",
        status: "closed",
        externalKey: null,
        estimatedHours: "1600.00",
        approvedHours: "1712.00",
      },
    ],
    page: { limit: 50, nextCursor: null },
  },
  "/api/v1/clients": {
    data: [
      {
        id: id(941),
        code: "NORTHWIND-GLOBAL-01",
        name: "Northwind Retail and Wholesale Distribution Private Limited",
        status: "active",
        industry: "Retail",
        city: "Thiruvananthapuram",
        contactName: "Sunita Raghavendra Ramaswamy Iyengar",
        contactRole: "Director of Information Technology and Digital Transformation",
        contactEmail: "sunita.ramaswamy.iyengar@northwind-retail-and-wholesale.example",
        contactPhone: "+91 44 2811 4500",
        billingAddress: "14 Cathedral Road, Gopalapuram, Chennai 600086",
        approvedHours: "3824.50",
        version: '"1"',
      },
      {
        id: id(942),
        code: "INTERNAL",
        name: "Acubetech internal",
        status: "inactive",
        industry: null,
        city: null,
        contactName: null,
        contactRole: null,
        contactEmail: null,
        contactPhone: null,
        billingAddress: null,
        approvedHours: "0.00",
        version: '"1"',
      },
    ],
    page: { limit: 100, nextCursor: null },
  },
  [`/api/v1/projects/${id(951)}`]: PROJECT,
  // Z-34a (D-23 (1)): the hours booked, one queryable entry with a long title.
  [`/api/v1/projects/${id(951)}/timesheet-entries`]: {
    data: [
      { id: id(1574), employee: { id: id(1575), employeeCode: "ATS-000117", displayName: "Arjun Subramanian" }, workDate: "2026-12-01",
        title: "Reconcile split-tender GST rounding across the southern region stores before the quarter close", jiraRef: "KRT-1051",
        actualHours: 3.5, donePercent: 60, note: "Paired with the payments team for the afternoon", weekId: id(1576), weekStatus: "submitted", canQuery: true },
      { id: id(1577), employee: { id: id(1575), employeeCode: "ATS-000117", displayName: "Arjun Subramanian" }, workDate: "2026-12-02",
        title: "Release notes", jiraRef: null, actualHours: 1, donePercent: null, note: null, weekId: id(1576), weekStatus: "approved", canQuery: false },
    ],
    totalHours: 4.5,
  },
  [`/api/v1/projects/${id(951)}/assignments`]: {
    data: [
      ASSIGNMENT,
      {
        ...ASSIGNMENT,
        id: id(962),
        employee: {
          id: id(803),
          employeeCode: "ATS-000103",
          displayName: "Arjun Subramanian",
        },
        allocationPercent: "100.00",
        billable: false,
        roleOnProject: null,
        endDate: "2027-01-31",
      },
    ],
    page: { limit: 100, nextCursor: null },
  },
  // IMP-133/134: every assignment the caller may read, in each state.
  "/api/v1/assignments": {
    data: [
      ASSIGNMENT,
      {
        ...ASSIGNMENT,
        id: id(962),
        employee: { id: id(803), employeeCode: "ATS-000103", displayName: "Arjun Subramanian" },
        allocationPercent: "100.00",
        billable: false,
        roleOnProject: null,
        endDate: "2027-01-31",
      },
      {
        ...ASSIGNMENT,
        id: id(966),
        employee: { id: id(805), employeeCode: "ATS-000105", displayName: "Vignesh Murugan" },
        allocationPercent: "50.00",
        roleOnProject: "QA lead",
        startDate: "2026-06-01",
        endDate: "2026-12-31",
      },
      {
        ...ASSIGNMENT,
        id: id(967),
        project: { id: id(952), code: "INT-HRMS", name: "Internal HR system", client: { id: id(942), code: "INTERNAL", name: "Acubetech internal" } },
        employee: { id: id(806), employeeCode: "ATS-000106", displayName: "Divya Natarajan" },
        allocationPercent: "25.00",
        billable: false,
        roleOnProject: "Designer",
        startDate: "2027-01-04",
        endDate: null,
      },
      {
        ...ASSIGNMENT,
        id: id(968),
        project: { id: id(953), code: "BP-TRACK", name: "Fleet tracking app", client: PROJECT.client },
        employee: { id: id(804), employeeCode: "ATS-000104", displayName: "Meena Krishnan" },
        allocationPercent: "75.00",
        roleOnProject: "Developer",
        startDate: "2025-06-01",
        endDate: "2026-11-27",
      },
    ],
    page: { limit: 100, nextCursor: null },
  },
  [`/api/v1/projects/${id(951)}/billing/rates`]: {
    onDate: "2026-12-11",
    data: [
      {
        assignmentId: id(961),
        employee: ASSIGNMENT.employee,
        hourlyRate: { amount: "2400.00", currency: "INR" },
      },
      {
        assignmentId: id(963),
        employee: {
          id: id(804),
          employeeCode: "ATS-000104",
          displayName: "Meena Krishnan",
        },
        hourlyRate: null,
      },
    ],
  },
  // Z-36 (D-26): income from approved hours, pending apart, per currency, claims beside.
  [`/api/v1/projects/${id(951)}/billing/income`]: INCOME([`2026-05`, `2026-06`]),
  "/api/v1/billing/income": INCOME([`2026-05`, `2026-06`, `2026-07`]),
  "/api/v1/billing/assignments-without-rate": { onDate: "2026-12-11", data: [{ assignmentId: id(963), projectId: id(951), employeeId: id(804) }] },
  // Notifications (IMP-136): every category, many unread, the longest titles and bodies, a link
  // that would leave the site, and Today, Yesterday and Earlier in the company's time zone.
  "/api/v1/me/notifications/unread-count": { unread: 128 },
  "/api/v1/me/notifications": { data: [], page: { limit: 25, nextCursor: null } },
  "/api/v1/me/notification-preferences": {
    data: ["leave.approved", "payroll.payslip_ready", "security.access_removed"].map((t) => ({ notificationType: t, channel: "in_app", enabled: true, mandatory: true })),
    email: ["approvals", "payroll", "system", "announcements", "helpdesk"].map((category) => ({ category, enabled: category !== "announcements" })),
  },
  "/api/v1/notification-settings": NOTE_SETTINGS,
  // IMP-152: the policy settings areas (e2e/policy-settings-page.spec.ts): one locked, one
  // statutory, one never changed, and long sources for the layout.
  "/api/v1/policy-settings": { data: [
    { area: "attendance", title: "Attendance rules and shifts", statutory: false, version: 4, effectiveFrom: "2026-12-01", source: "Company setting",
      changedBy: "Meenakshi Sundaram Ramachandran Venkataraghavan", changedAt: "2026-12-16T04:00:00Z", closedThrough: "2026-11-30",
      lock: { reason: "Fixed for the statutory audit of the 2026-27 year; ask the finance head before any change", lockedBy: "Karthik Raman", lockedAt: "2026-12-16T05:00:00Z" },
      canEdit: false, canLock: true, schedulable: true, screenPath: "/hr/attendance?tab=shifts" },
    { area: "leave", title: "Leave settings and types", statutory: false, version: 1, effectiveFrom: null, source: "Owner decision 2026-12-16 (items 1, 4); provisional default (BR-LEAVE-001)",
      changedBy: null, changedAt: "2026-12-10T00:00:00Z", closedThrough: "2026-11-30", canEdit: true, canLock: true, schedulable: true, screenPath: "/hr/leave" },
    { area: "payroll", title: "Payroll settings and salary components", statutory: true, version: 2, effectiveFrom: "2026-12-01", source: "Company setting",
      changedBy: "Karthik Raman", changedAt: "2026-12-12T09:30:00Z", closedThrough: "2026-11-30", canEdit: true, canLock: true, schedulable: true, screenPath: "/payroll/settings" },
    { area: "projects", title: "Project dashboard and planner", statutory: false, version: 0, effectiveFrom: null, source: "Provisional default (IMP-131 and IMP-140, owner directive 2026-12-13)",
      changedBy: null, changedAt: null, closedThrough: null, canEdit: true, canLock: true, schedulable: false, screenPath: "/projects/settings" },
    { area: "leave_policy", title: "Leave policy", statutory: true, version: 3, effectiveFrom: "2026-12-16", source: "Company setting",
      changedBy: "Karthik Raman", changedAt: "2026-12-16T06:00:00Z", closedThrough: "2026-11-30", canEdit: true, canLock: true, schedulable: true, screenPath: "/hr/leave?tab=policy" },
  ] },
  // Z-52a (KL-121): the attendance area's changes dated ahead, one blocked by the lock.
  "/api/v1/policy-settings/attendance/scheduled-changes": { data: [
    { id: "00000000-0000-7000-8000-0000000052a1", area: "attendance", applyOn: "2027-01-01", changes: { grace_minutes: 20, half_day_hours: 5 }, state: "pending", outcome: null,
      createdBy: "Meenakshi Sundaram Ramachandran Venkataraghavan", createdAt: "2026-12-15T04:00:00Z", decidedAt: null, canCancel: true },
    { id: "00000000-0000-7000-8000-0000000052a2", area: "attendance", applyOn: "2026-12-17", changes: { grace_minutes: 25 }, state: "blocked",
      outcome: "The settings were locked on the day. Unlock them and make the change again.", createdBy: "Karthik Raman", createdAt: "2026-12-10T04:00:00Z", decidedAt: "2026-12-17T00:30:00Z", canCancel: false },
  ] },
  "/api/v1/policy-settings/attendance/versions": { data: [
    { version: 4, effectiveFrom: "2026-12-01", source: "Company setting", changedBy: "Meenakshi Sundaram Ramachandran Venkataraghavan", changedAt: "2026-12-16T04:00:00Z",
      values: { grace_minutes: 10, half_day_hours: 4, safeguards: ["late_mark_needs_two_punches", "geo_fence_off"], weekly_off_days: [6, 7] } },
    { version: 1, effectiveFrom: null, source: "Owner decision 2026-12-16 (items 2, 3); provisional default (BR-ATT-001)", changedBy: null, changedAt: "2026-12-10T00:00:00Z",
      values: { grace_minutes: 15, half_day_hours: 4, safeguards: [], weekly_off_days: [7] } },
  ] },
  // IMP-151: the Integrations catalogue in its true state (e2e/integrations-page.spec.ts), with
  // four-digit counts for the layout.
  "/api/v1/integrations": { data: [
    { key: "google_sign_in", name: "Google sign-in", category: "sign_in", status: "available", reason: "in_use", source: "AUTH-002", google: { configured: true, allowed: true, linkedUsers: 1248, domains: ["acubetech.example"] } },
    { key: "email_delivery", name: "Email delivery", category: "notifications", status: "available", reason: "console_demo", source: "KL-28",
      email: { delivery: "console", days: 7, deliveries: { queued: 3, accepted: 1284, delivered: 0, bounced: 0, failed: 12, suppressed: 407, suppressedBy: { companySwitch: 0, templateSwitch: 18, preference: 389, notConfigured: 0, sendingOff: 0, userDisabled: 0, companySuspended: 0 } } } },
    { key: "bank_advice", name: "Bank advice file", category: "payroll", status: "available", reason: "generic_export", source: "PAY-011", bankAdvice: { format: "generic", canOpenRuns: true } },
    { key: "microsoft_sign_in", name: "Microsoft 365 sign-in", category: "sign_in", status: "not_available", reason: "deferred", source: "AUTH-015" },
    { key: "microsoft_teams", name: "Microsoft Teams", category: "notifications", status: "not_available", reason: "not_in_first_release", source: "Owner decision 2026-12-16 (item 20)" },
    { key: "slack", name: "Slack", category: "notifications", status: "not_available", reason: "not_in_first_release", source: "Owner decision 2026-12-16 (item 20)" },
    { key: "essl_biometric", name: "eSSL biometric devices", category: "attendance", status: "not_available", reason: "not_in_first_release", source: "Owner decision 2026-12-16 (item 20)" },
    { key: "hdfc_salary_file", name: "HDFC salary file", category: "payroll", status: "not_available", reason: "not_in_first_release", source: "Owner decision 2026-12-16 (item 20)" },
    { key: "traces", name: "TRACES", category: "compliance", status: "not_available", reason: "blocked", source: "BR-INT-001" },
    { key: "jira_cloud", name: "Jira Cloud", category: "work", status: "not_available", reason: "not_planned", source: "TIME-002" },
  ] },
  // IMP-172: Email sending (e2e/email-sending.spec.ts): SMTP set up and tested, sending off, a long sender.
  "/api/v1/email-sending": { smtpConfigured: true, verified: true, sendingEnabled: false, fromName: "Tidewater Coastal Engineering People Operations and Payroll Team",
    fromAddress: "people.operations.and.payroll.team@mail.tidewater-coastal-engineering.example", replyTo: "people-desk@tidewater-coastal-engineering.example",
    companyName: "Tidewater Coastal Engineering and Consulting Private Limited", deploymentFrom: "hr-portal@mail.tidewater-coastal-engineering.example",
    fromDomains: ["mail.tidewater-coastal-engineering.example"], lastTest: { status: "accepted", requestedAt: "2026-12-17T05:30:00Z" },
    source: "Company setting", settingsVersion: 3, version: '"3"' },
  "/api/v1/audit-events": {
    data: [
      {
        id: id(981),
        occurredAt: "2026-12-08T04:42:04Z",
        actor: {
          type: "user",
          user: {
            id: id(901),
            displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan",
          },
        },
        action: "project.assignment_updated",
        entityType: "project_assignment",
        entityId: id(961),
        requestId: "01JEXAMPLE0000000000000011",
        details: {
          fields: ["allocationPercent", "endDate", "billable", "roleOnProject"],
        },
        result: "success",
        ip: "203.0.113.10",
        client: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
        sensitive: null,
        changes: null,
      },
      {
        id: id(982),
        occurredAt: "2026-12-08T04:28:41Z",
        actor: { type: "system", user: null },
        action: "user.sessions_revoked",
        entityType: "user",
        entityId: id(902),
        requestId: null,
        details: { count: 3 },
        result: "success",
        ip: null,
        client: null,
        sensitive: null,
        changes: null,
      },
      {
        id: id(983),
        occurredAt: "2026-12-06T06:17:30Z",
        actor: {
          type: "user",
          user: { id: id(903), displayName: "Divya Natarajan" },
        },
        action: "branch.created",
        entityType: "branch",
        entityId: id(101),
        requestId: "01JEXAMPLE0000000000000012",
        details: {},
        result: "success",
        ip: "203.0.113.24",
        client: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_2)",
        sensitive: null,
        changes: null,
      },
      // D-80 (4): a read of someone else's Aadhaar, and a settings change with its values (UX-B-042).
      {
        id: id(984),
        occurredAt: "2026-12-06T05:02:11Z",
        actor: { type: "user", user: { id: id(903), displayName: "Divya Natarajan" } },
        action: "employee.aadhaar_viewed",
        entityType: "employee",
        entityId: id(1),
        requestId: "01JEXAMPLE0000000000000013",
        details: {},
        result: "success",
        ip: "203.0.113.24",
        client: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_2)",
        sensitive: "aadhaar",
        changes: null,
      },
      {
        id: id(985),
        occurredAt: "2026-12-05T11:40:00Z",
        actor: { type: "user", user: { id: id(903), displayName: "Divya Natarajan" } },
        action: "helpdesk.settings_updated",
        entityType: "helpdesk_settings",
        entityId: null,
        requestId: "01JEXAMPLE0000000000000014",
        details: {},
        result: "success",
        ip: "203.0.113.24",
        client: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_2)",
        sensitive: null,
        changes: [
          { field: "due_soon_percent", before: 85, after: 80 },
          { field: "reopen_days", before: 7, after: 5 },
        ],
      },
      {
        id: id(986),
        occurredAt: "2026-12-05T09:12:45Z",
        actor: { type: "unauthenticated", user: null },
        action: "auth.sign_in_failed",
        entityType: "user",
        entityId: null,
        requestId: "01JEXAMPLE0000000000000015",
        details: {},
        result: "failure",
        ip: "198.51.100.40",
        client: "Mozilla/5.0 (Linux; Android 14)",
        sensitive: null,
        changes: null,
      },
    ],
    page: { limit: 50, nextCursor: null },
    total: 1284,
    totalCapped: false,
  },
  // UX-B-039: today's figures beside the audit log, a request of their own.
  "/api/v1/audit-events/summary": { date: "2026-12-08", eventsToday: 1412, failedSignInsToday: 3, sensitiveViewsToday: 6 },
  // Z-52c (KL-121): Projects › Settings, the dashboard and planner cards (one record).
  "/api/v1/project-settings": { weeklyHours: 40, leaveDayHours: 8, underUtilisationPercent: 70, overUtilisationPercent: 110, approvalWaitDays: 3, isDefault: true, source: "Provisional default (IMP-131, owner directive 2026-12-13)", version: '"0"' },
  "/api/v1/resource-planner/settings": { targetPercent: 85, overAllocatedAbovePercent: 100, benchBelowPercent: 50, isDefault: true, source: "Provisional default (IMP-140)", version: '"0"' },
  // Z-91c (PRJ-004): the person's own hours by project, all time and this month.
  "/api/v1/me/project-hours": {
    month: "2026-12",
    data: [
      { project: { id: id(951), code: "NW-PORTAL-REBUILD", name: PROJECT.name }, client: { id: PROJECT.client.id, code: PROJECT.client.code, name: PROJECT.client.name }, totalHours: 3402.5, monthHours: 41.5 },
      { project: { id: id(953), code: "BP-TRACK", name: "Fleet tracking app" }, client: { id: PROJECT.client.id, code: PROJECT.client.code, name: PROJECT.client.name }, totalHours: 286, monthHours: 12 },
      { project: { id: id(952), code: "INT-HRMS", name: "Internal HR system" }, client: { id: id(942), code: "INTERNAL", name: "Acubetech internal" }, totalHours: 802, monthHours: 0 },
    ],
  },
  "/api/v1/me/assignments": {
    data: [
      ASSIGNMENT,
      {
        ...ASSIGNMENT,
        id: id(964),
        project: { id: id(953), code: "BP-TRACK", name: "Fleet tracking app", client: PROJECT.client },
        allocationPercent: "50.00",
        roleOnProject: null,
      },
      {
        ...ASSIGNMENT,
        id: id(965),
        project: { id: id(952), code: "INT-HRMS", name: "Internal HR system", client: { id: id(942), code: "INTERNAL", name: "Acubetech internal" } },
        startDate: "2025-01-06",
        endDate: "2025-12-31",
        billable: false,
      },
    ],
    page: { limit: 100, nextCursor: null },
  },
  "/api/v1/me/profile": {
    user: {
      id: id(901),
      email:
        "meenakshi.sundaram.ramachandran.venkataraghavan@ats-technologies-private-limited.example",
      displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan",
    },
    employee: emp(
      802,
      "ATS-000291",
      "Meenakshi Sundaram",
      "Ramachandran Venkataraghavan",
      "probation",
      103,
      202,
      253,
      true,
    ),
  },
  "/api/v1/me/bank-accounts": {
    data: [
      {
        id: id(861),
        accountHolderName: "Meenakshi Sundaram Ramachandran Venkataraghavan",
        accountNumberLast4: "6789",
        ifsc: "HDFC0001234",
        isPrimary: true,
        verifiedAt: null,
        closedAt: null,
        closeReason: null,
      },
    ],
  },
  // Documents (IMP-120): every status, a long file name and a long review note.
  "/api/v1/me/documents": { data: documents(false) },
  // UX-B-013: a document HR asked for from the directory's bulk bar.
  "/api/v1/me/document-requests": { data: [{ id: "0190a0a0-0000-7000-8000-00000000d0r1", documentType: "address_proof", note: "Your current address, for the branch move", requestedAt: "2026-12-14T05:00:00Z" }] },
  [`/api/v1/employees/${id(802)}/documents`]: { data: documents(true) },
  [`/api/v1/employees/${id(802)}/pan`]: { status: "operative", masked: "•••••3412K", updatedAt: "2026-10-01T05:00:00Z" },
  [`/api/v1/employees/${id(802)}/pt-exemption`]: { class: null, updatedAt: null },
  // IMP-179: the UAN recorded, no ESI number (fictional).
  [`/api/v1/employees/${id(802)}/statutory-numbers`]: { uan: "100100100101", esiIpNumber: null, epsMember: true, epsExclusion: null, epfFirstJoinedOn: null, pfHigherWages: "none", epsHigherPension: false, epsDeferred: false, updatedAt: "2026-12-17T05:00:00Z" },
  // Z-22c: family members and nominations (e2e/family.spec.ts). HR's view of the long-named person has
  // a long-named member, a minor with a guardian and a filed nomination to verify; the caller's own
  // family has one member and no nomination yet. Fictional people only.
  [`/api/v1/employees/${id(802)}/family`]: {
    employeeId: id(802),
    members: [
      FAMILY_MEMBER("0190a0a0-0000-7000-8000-000000000f01", "Venkatanarasimharajuvaripeta Lakshmi Narayanan", "spouse", "1988-04-12", { bloodGroup: "B+", profession: "Civil engineer", nationality: "Indian", mobile: "+91 98400 11223" }, ["epf", "gratuity"]),
      FAMILY_MEMBER("0190a0a0-0000-7000-8000-000000000f02", "Anika Lakshmi", "child", "2017-09-30", { minor: true }, ["gratuity"]),
    ],
    nominations: [
      { purpose: "epf", nominees: [NOMINEE("0190a0a0-0000-7000-8000-000000000f01", "Venkatanarasimharajuvaripeta Lakshmi Narayanan", "spouse", "100.00")], submittedAt: "2026-12-18T05:00:00Z", submittedBy: "Meenakshi Sundaram Ramachandran Venkataraghavan", verifiedAt: "2026-12-19T05:00:00Z", verifiedBy: "Hema HR", verifyBy: null },
      {
        purpose: "gratuity",
        nominees: [
          NOMINEE("0190a0a0-0000-7000-8000-000000000f01", "Venkatanarasimharajuvaripeta Lakshmi Narayanan", "spouse", "60.00"),
          { ...NOMINEE("0190a0a0-0000-7000-8000-000000000f02", "Anika Lakshmi", "child", "40.00"), minor: true, guardianName: "Venkatanarasimharajuvaripeta Lakshmi Narayanan", guardianRelation: "Father" },
        ],
        submittedAt: "2026-12-19T05:00:00Z",
        submittedBy: "Meenakshi Sundaram Ramachandran Venkataraghavan",
        verifiedAt: null,
        verifiedBy: null,
        verifyBy: "2027-01-18",
      },
      { purpose: "group_insurance", nominees: [], submittedAt: null, submittedBy: null, verifiedAt: null, verifiedBy: null, verifyBy: null },
    ],
    canVerify: true,
  },
  // HR-016 (IMP-383): education and previous employment, kept by HR; a long employer name.
  "/api/v1/me/education": {
    employeeId: id(1),
    qualifications: [
      { id: id(3831), qualification: "B.E. Computer Science", institution: "College of Engineering, Guindy", place: "Chennai", yearCompleted: 2015, version: 1 },
      { id: id(3832), qualification: "Higher secondary", institution: "State board", place: null, yearCompleted: null, version: 1 },
    ],
    previousEmployment: [
      {
        id: id(3833),
        designation: "Software Engineer",
        employer: "Zentrix Systems and Telecommunication Billing Services Private Limited",
        city: "Chennai",
        address: "Ascendas IT Park, Taramani, Chennai 600113",
        startedOn: "2015-06-01",
        endedOn: "2021-06-30",
        duty: "Built and maintained Java billing services for telecom clients; on-call for production",
        reasonForLeaving: "Career growth",
        version: 1,
      },
    ],
    previousExperienceMonths: 73,
    totalExperienceMonths: 137,
    canEdit: false,
  },
  [`/api/v1/employees/${id(802)}/education`]: {
    employeeId: id(802),
    qualifications: [{ id: id(3834), qualification: "MCA", institution: "Anna University", place: "Chennai", yearCompleted: 2012, version: 1 }],
    previousEmployment: [],
    previousExperienceMonths: 0,
    totalExperienceMonths: 70,
    canEdit: true,
  },
  // Z-41c1 (IMP-341): skills and certifications, with a long name, an endorsement and an expiring one.
  "/api/v1/me/skills": {
    employeeId: id(1),
    skills: [
      { id: id(4111), name: "Kubernetes", category: "cloud_devops", proficiency: 3, years: 4, endorsedBy: "Karthik Raman", endorsedAt: "2026-12-20T10:00:00Z", version: 2 },
      { id: id(4112), name: "Distributed systems design and large-scale event-driven architectures", category: "languages_frameworks", proficiency: 4, years: null, endorsedBy: null, endorsedAt: null, version: 1 },
    ],
    certifications: [
      { id: id(4113), name: "Certified Kubernetes Application Developer", issuer: "The Linux Foundation", issuedOn: "2025-01-15", expiresOn: "2027-01-15", credentialId: "LF-12345", documentId: null, status: "expiring", verifiedBy: null, verifiedAt: null, version: 1 },
    ],
    canEdit: true,
    canEndorse: false,
    canVerify: false,
    reminderDays: 60,
  },
  // UX-B-016, UX-B-019 (D-80 (1)-(3)): online, Verified by HR and Profile strength (7 of 10).
  [`/api/v1/employees/${id(802)}/profile-status`]: {
    online: true,
    verified: { at: "2026-12-20T05:30:00Z", by: "Meena Krishnan" },
    cleared: null,
    strength: {
      items: ["personal_email", "mobile", "current_address", "emergency_contact", "bank_account", "pan", "aadhaar_consent", "education", "family", "document"].map((key, i) => ({ key, done: i < 7 })),
      done: 7,
      total: 10,
    },
    canVerify: false,
  },
  "/api/v1/me/profile-status": {
    online: true,
    verified: null,
    cleared: { at: "2026-12-22T05:30:00Z", reason: "bank_account" },
    strength: {
      items: ["personal_email", "mobile", "current_address", "emergency_contact", "bank_account", "pan", "aadhaar_consent", "education", "family", "document"].map((key, i) => ({ key, done: i !== 7 && i !== 9 })),
      done: 8,
      total: 10,
    },
    canVerify: false,
  },
  [`/api/v1/employees/${id(802)}/skills`]: {
    employeeId: id(802),
    skills: [{ id: id(4114), name: "PostgreSQL", category: "data", proficiency: 3, years: 6, endorsedBy: null, endorsedAt: null, version: 1 }],
    certifications: [
      { id: id(4115), name: "AWS Solutions Architect – Associate", issuer: "Amazon Web Services", issuedOn: "2024-03-01", expiresOn: "2027-03-01", credentialId: null, documentId: null, status: "valid", verifiedBy: null, verifiedAt: null, version: 1 },
    ],
    canEdit: true,
    canEndorse: false,
    canVerify: true,
    reminderDays: 60,
  },
  "/api/v1/me/family": {
    employeeId: id(1),
    members: [FAMILY_MEMBER("0190a0a0-0000-7000-8000-000000000f03", "Arun Kumar", "spouse", "1992-02-03", { bloodGroup: "O+", profession: "Architect", nationality: "Indian", mobile: "+91 98400 65432" }, [])],
    nominations: ["epf", "gratuity", "group_insurance"].map((purpose) => ({ purpose, nominees: [], submittedAt: null, submittedBy: null, verifiedAt: null, verifiedBy: null, verifyBy: null })),
    canVerify: false,
  },
  // IMP-171: the Aadhaar last 4 digits (e2e/aadhaar.spec.ts). HR's view of the long-named person is on
  // file and masked; the caller's own is not on file yet. The notice is the owner's default (F6).
  [`/api/v1/employees/${id(802)}/aadhaar`]: {
    status: "on_file",
    masked: "XXXX XXXX 4821",
    consent: { at: "2026-12-16T05:00:00Z", by: "hr", noticeVersion: 1, recordedBy: "Meenakshi Sundaram Ramachandran Venkataraghavan" },
    notice: AADHAAR_NOTICE,
    canChange: true,
  },
  // IMP-177: the Policies page (e2e/policies.spec.ts). The reader waits on version 2 of the handbook
  // and has acknowledged the leave policy; HR sees who has not. Fictional data only.
  "/api/v1/policies": {
    pending: 1,
    data: [
      POLICY_FEED("0190a0a0-0000-7000-8000-000000000d01", "Employee handbook", "handbook", 2, null, 1),
      POLICY_FEED("0190a0a0-0000-7000-8000-000000000d02", "Leave policy", "policy", 1, "2026-12-10T05:30:00Z", 1),
    ],
  },
  "/api/v1/hr/policies": {
    data: [POLICY_DOC("0190a0a0-0000-7000-8000-000000000d01", "Employee handbook", "handbook", 2, 1), POLICY_DOC("0190a0a0-0000-7000-8000-000000000d02", "Leave policy", "policy", 1, 3)],
  },
  "/api/v1/hr/policies/0190a0a0-0000-7000-8000-000000000d01": {
    document: POLICY_DOC("0190a0a0-0000-7000-8000-000000000d01", "Employee handbook", "handbook", 2, 1),
    history: [POLICY_VERSION(2, 1), POLICY_VERSION(1, 3)],
    people: [
      { employeeId: "01937000-0000-7000-8000-0000000d0102", employeeCode: "ATS-000102", name: "Divya Natarajan", department: "Engineering", acknowledgedAt: null, lastAcknowledgedVersion: 1 },
      { employeeId: "01937000-0000-7000-8000-0000000d0113", employeeCode: "ATS-000113", name: "Venkata Subramanian Ramachandran Iyer", department: null, acknowledgedAt: null, lastAcknowledgedVersion: null },
      { employeeId: "01937000-0000-7000-8000-0000000d0107", employeeCode: "ATS-000107", name: "Priya Venkatesh", department: "People", acknowledgedAt: "2026-12-17T05:30:00Z", lastAcknowledgedVersion: 2 },
    ],
    lastRemindedAt: null,
    draft: null,
  },
  "/api/v1/policies/0190a0a0-0000-7000-8000-000000000d01/versions": {
    documentId: "0190a0a0-0000-7000-8000-000000000d01",
    title: "Employee handbook",
    data: [{ ...POLICY_VERSION(2), status: "upcoming" }, { ...POLICY_VERSION(1), status: "current" }],
  },
  "/api/v1/policies/0190a0a0-0000-7000-8000-000000000d01/versions/0190a0a0-0000-7000-8000-000000000e02": POLICY_TEXT(2, "upcoming"),
  "/api/v1/policies/0190a0a0-0000-7000-8000-000000000d01/versions/0190a0a0-0000-7000-8000-000000000e01": POLICY_TEXT(1, "current"),
  // Z-38a: Divya, who reports to the signed-in manager, is still waiting on the handbook.
  "/api/v1/hr/policy-audiences": {
    branches: [{ id: "0190a0a0-0000-7000-8000-0000000b0002", name: "Bengaluru" }, { id: "0190a0a0-0000-7000-8000-0000000b0001", name: "Chennai head office" }],
    departments: [{ id: "0190a0a0-0000-7000-8000-0000000b0011", name: "Engineering" }, { id: "0190a0a0-0000-7000-8000-0000000b0012", name: "People" }],
    roles: [{ id: "0190a0a0-0000-7000-8000-0000000b0021", name: "HR administrator" }],
  },
  "/api/v1/team/policies": {
    data: [
      { employee: { id: "01937000-0000-7000-8000-0000000d0102", employeeCode: "ATS-000102", displayName: "Divya Natarajan" },
        document: { id: "0190a0a0-0000-7000-8000-000000000d01", title: "Employee handbook" }, versionNumber: 2, dueOn: "2026-12-31" },
    ],
  },
  "/api/v1/policy-document-settings": {
    acknowledgementDefault: true,
    acknowledgementDays: 14,
    reminderFirstDays: 7,
    reminderLastDays: 1,
    source: "Owner decision 2026-12-16 (item 27): HR publishes the handbook and policy PDFs, and employees acknowledge each new version; provisional default (IMP-176)",
    version: '"1765965600000000"',
  },
  // IMP-183: Appraisals (e2e/appraisals.spec.ts). Divya waits on her self-review; Meena rates
  // Venkata; HR signs off Meena's. Fictional data only.
  "/api/v1/me/appraisals": {
    // Z-39c (KL-166): with the employee's own draft.
    data: [APPRAISAL("0190a0a0-0000-7000-8000-00000000a7c2", APPRAISAL_PERSON("102", "Divya Natarajan", "Engineering"), "self_review", {
      canSelfReview: true,
      selfReviewDraft: { selfReview: "Shipped the onboarding checklist; still to add the payroll work.", savedAt: "2026-12-22T04:30:00Z" },
    })],
  },
  "/api/v1/team/appraisals": {
    data: [
      APPRAISAL("0190a0a0-0000-7000-8000-00000000a7c4", APPRAISAL_PERSON("113", "Venkata Subramanian Ramachandran Iyer", null), "manager_review", {
        selfReview: LONG_SELF_REVIEW,
        selfScore: 4,
        selfSubmittedAt: "2026-12-17T05:30:00Z",
        canRate: true,
        onProbation: true,
      }),
      APPRAISAL("0190a0a0-0000-7000-8000-00000000a7c2", APPRAISAL_PERSON("102", "Divya Natarajan", "Engineering"), "self_review"),
    ],
  },
  "/api/v1/hr/appraisal-cycles": { manageCycles: true, data: [{ cycle: APPRAISAL_CYCLE, counts: APPRAISAL_COUNTS }] },
  "/api/v1/hr/appraisal-cycles/0190a0a0-0000-7000-8000-00000000a7c1": {
    cycle: APPRAISAL_CYCLE,
    counts: APPRAISAL_COUNTS,
    appraisals: [
      { id: "0190a0a0-0000-7000-8000-00000000a7c5", employee: APPRAISAL_PERSON("110", "Meena Subramaniam", "Engineering"), appraiser: APPRAISAL_PERSON("107", "Priya Venkatesh", "People"), stage: "hr_review", selfSubmittedAt: "2026-12-16T09:00:00Z", signedOffAt: null, canSignOff: true, canChangeAppraiser: false, appraiserCannotSignIn: false, ...ELIGIBLE, canRemove: true },
      { id: "0190a0a0-0000-7000-8000-00000000a7c4", employee: APPRAISAL_PERSON("113", "Venkata Subramanian Ramachandran Iyer", null), appraiser: APPRAISAL_PERSON("110", "Meena Subramaniam", "Engineering"), stage: "manager_review", selfSubmittedAt: "2026-12-17T05:30:00Z", signedOffAt: null, canSignOff: false, canChangeAppraiser: true, appraiserCannotSignIn: false, ...ELIGIBLE, onProbation: true, canRemove: true },
      { id: "0190a0a0-0000-7000-8000-00000000a7c2", employee: APPRAISAL_PERSON("102", "Divya Natarajan", "Engineering"), appraiser: null, stage: "self_review", selfSubmittedAt: null, signedOffAt: null, canSignOff: false, canChangeAppraiser: true, appraiserCannotSignIn: false, ...ELIGIBLE, onNotice: true, addedReason: "Serving notice until March; her manager asked for a final appraisal.", canRemove: true },
    ],
    // Z-39b (KL-166): when HR and the worker last reminded those the cycle waits for.
    reminded: { selfReview: null, rating: null, autoSelfReview: "2026-12-18", autoRating: null },
  },
  "/api/v1/hr/appraisals/0190a0a0-0000-7000-8000-00000000a7c5": APPRAISAL("0190a0a0-0000-7000-8000-00000000a7c5", APPRAISAL_PERSON("110", "Meena Subramaniam", "Engineering"), "hr_review", {
    appraiser: APPRAISAL_PERSON("107", "Priya Venkatesh", "People"),
    selfReview: LONG_SELF_REVIEW,
    selfSubmittedAt: "2026-12-16T09:00:00Z",
    rating: { rating: 4, label: "Exceeded", comments: "Steady delivery through the year; a good mentor to new joiners.", ratedAt: "2026-12-17T06:00:00Z", ratedBy: "Priya Venkatesh" },
    canSignOff: true,
  }),
  "/api/v1/appraisal-settings": {
    ratingLabels: APPRAISAL_LABELS,
    selfReviewEnabled: true,
    selfReviewDays: 14,
    managerReviewDays: 14,
    minServiceDays: 90,
    reminderDays: 3,
    source: "Owner decision 2026-12-16 (item 23): a yearly cycle with a self-review, the manager's rating of 1 to 5 with comments, and HR's sign-off; provisional default (IMP-182)",
    version: '"1765965600000000"',
  },
  // IMP-186: data retention (every category off by default) and HR's erasure requests (e2e/privacy.spec.ts).
  "/api/v1/retention-settings": RETENTION_SETTINGS,
  "/api/v1/hr/erasure-requests": {
    data: [ERASURE_REQUEST],
    formerEmployees: [ERASURE_PERSON, { id: id(18502), employeeCode: "ATS-000231", name: "Gopalakrishnan Subramaniam Iyer", exitDate: "2024-03-31" }],
  },
  // Z-42b: the server-side search of former employees beyond the latest 1,000.
  "/api/v1/hr/erasure/former-employees": { data: [ERASURE_PERSON] },
  [`/api/v1/hr/erasure/employees/${id(18501)}/preview`]: { employee: ERASURE_PERSON, erasable: true, items: ERASURE_ITEMS },
  [`/api/v1/hr/erasure/employees/${id(18502)}/preview`]: { employee: ERASURE_PERSON, erasable: true, items: ERASURE_ITEMS },
  "/api/v1/me/aadhaar": { status: "none", masked: null, consent: null, notice: AADHAAR_NOTICE, canChange: true },
  // Z-41d (IMP-343): passport and visas, with a long visa type and an expiring visa.
  "/api/v1/me/travel-documents": {
    employeeId: id(1),
    passport: { numberMasked: "••••9173", nameOnPassport: "Divya Natarajan", placeOfIssue: "Chennai", issuedOn: "2019-06-18", expiresOn: "2029-06-17", ecrStatus: "ecnr", documentId: null, status: "valid", verifiedBy: null, verifiedAt: null, version: 1 },
    visas: [
      { id: id(4131), country: "United States", visaType: "B1/B2 business", validFrom: "2025-08-14", validUntil: "2035-08-13", entries: "multiple", documentId: null, status: "valid", version: 1 },
      { id: id(4132), country: "United Kingdom", visaType: "Standard visitor for business and client workshops", validFrom: "2025-02-02", validUntil: "2027-02-01", entries: "multiple", documentId: null, status: "expiring", version: 1 },
    ],
    canEdit: true,
    canVerify: false,
    canReveal: false,
    reminderDays: 60,
  },
  [`/api/v1/employees/${id(802)}/travel-documents`]: {
    employeeId: id(802),
    passport: { numberMasked: "••••4471", nameOnPassport: "Venkatanarasimharajuvaripeta Lakshmi Narayanan", placeOfIssue: "Visakhapatnam", issuedOn: "2020-01-10", expiresOn: "2030-01-09", ecrStatus: null, documentId: null, status: "valid", verifiedBy: null, verifiedAt: null, version: 1 },
    visas: [],
    canEdit: true,
    canVerify: true,
    canReveal: true,
    reminderDays: 60,
  },
  // Z-41c2 (IMP-342): the employee records settings.
  // Z-92f (D-48): the company's texts, the privacy notice supplied (fictional) and the acceptable use
  // policy still to be supplied.
  "/api/v1/legal-texts": {
    privacyText:
      "This fictional notice stands in for the company's own.\n\nHR keeps your records for employment, pay and statutory work, and shares them only as the law or your consent allows.",
    acceptableUseText: null,
    source: "Company setting",
    effectiveFrom: "2026-12-23",
    version: '"2"',
    canEdit: true,
  },
  "/api/v1/employee-record-settings": {
    certificationReminderDays: 60,
    travelReminderDays: 60,
    // D-80 (1): the items Profile strength counts (all ten by default).
    profileStrengthItems: ["personal_email", "mobile", "current_address", "emergency_contact", "bank_account", "pan", "aadhaar_consent", "education", "family", "document"],
    source: 'Design 2026-12-12 (Profile, "Expiry reminders are sent 60 days ahead"); provisional default (IMP-342)',
    effectiveFrom: null,
    version: '"1"',
  },
  "/api/v1/aadhaar-settings": {
    noticeText: AADHAAR_NOTICE.text,
    noticeVersion: 1,
    source: AADHAAR_NOTICE.source,
    effectiveFrom: "2026-12-16",
    version: '"1"',
  },
  [`/api/v1/employees/${id(802)}/bank-accounts`]: {
    data: [
      {
        id: id(861),
        accountHolderName: "Meenakshi Sundaram Ramachandran Venkataraghavan",
        accountNumberLast4: "6789",
        ifsc: "HDFC0001234",
        isPrimary: true,
        verifiedAt: null,
        closedAt: null,
        closeReason: null,
      },
      {
        id: id(862),
        accountHolderName: "Meenakshi S R Venkataraghavan",
        accountNumberLast4: "0042",
        ifsc: "SBIN0000001",
        isPrimary: false,
        verifiedAt: "2026-10-01T05:00:00Z",
        closedAt: null,
        closeReason: null,
      },
      // IMP-220: a closed account with the longest reason.
      {
        id: id(863),
        accountHolderName: "Meenakshi S R Venkataraghavan",
        accountNumberLast4: "1111",
        ifsc: "ICIC0000001",
        isPrimary: false,
        verifiedAt: null,
        closedAt: "2026-09-01T05:00:00Z",
        closeReason: "The bank merged this branch and issued a new account number; the old account was closed by the bank on 31 August and no longer receives credits of any kind.".slice(0, 200),
      },
    ],
  },
  [`/api/v1/employees/${id(802)}/positions`]: {
    data: [
      {
        id: id(851),
        effectiveFrom: "2027-04-01",
        effectiveTo: null,
        ...pos(101, 202, 253, true),
      },
      {
        id: id(852),
        effectiveFrom: "2026-09-02",
        effectiveTo: "2027-04-01",
        ...pos(103, 202, 253, true),
      },
    ],
  },
  // Leave and approvals (S10, S7): worst-case names and reasons, every status.
  "/api/v1/me/leave/balances": { year: 2026, data: LEAVE_BALANCES },
  "/api/v1/me/leave/requests": {
    data: LEAVE_REQUESTS,
    page: { limit: 25, nextCursor: null },
  },
  "/api/v1/leave/requests": {
    data: LEAVE_REQUESTS,
    page: { limit: 25, nextCursor: null },
  },
  "/api/v1/leave-types": { data: LEAVE_TYPES },
  "/api/v1/leave/settings": { weeklyOffDays: [6, 7], crowdWarnPercent: 25, longLeaveDays: 30, version: '"1"' },
  // IMP-154/155: the leave policy (provisional defaults, one value below the law's minimum), the
  // closed years and the signed-in person's work from home against a cap, worst-case reasons.
  // Z-92c (D-43): leave encashment on request, in December.
  "/api/v1/me/leave/encashments": {
    year: 2026, open: true, opensOn: "2026-12-01",
    data: [{ id: "00000000-0000-7000-8000-0000000092c1", employee: { id: "00000000-0000-7000-8000-0000000000a5", employeeCode: "ATS-000001", displayName: "Asha A" },
      leaveType: { id: "00000000-0000-7000-8000-0000000092c2", code: "EL", name: "Earned leave", paid: true }, year: 2026, days: "3", reason: null,
      status: "pending", decisionComment: null, decidedAt: null, createdAt: "2026-12-02T05:30:00Z" }],
    options: [{ leaveType: { id: "00000000-0000-7000-8000-0000000092c2", code: "EL", name: "Earned leave", paid: true }, available: "18", limit: "8", mayAsk: "5" }],
  },
  "/api/v1/leave/encashments": {
    year: 2026,
    data: [{ id: "00000000-0000-7000-8000-0000000092c1", employee: { id: "00000000-0000-7000-8000-0000000000a5", employeeCode: "ATS-000001", displayName: "Asha A" },
      leaveType: { id: "00000000-0000-7000-8000-0000000092c2", code: "EL", name: "Earned leave", paid: true }, year: 2026, days: "3", reason: null,
      status: "pending", decisionComment: null, decidedAt: null, createdAt: "2026-12-02T05:30:00Z", canDecide: true }],
  },
  "/api/v1/leave/policy": {
    leaveLaw: "karnataka_shops_act", carryForwardCapShopsAct: "45", carryForwardCapOsh: "30", encashmentRate: "higher_of_both",
    sickLeaveCode: "SL", sickPaidOnDischarge: true, maternityWeeks: 26, maternityWeeksTwoOrMoreChildren: 12, maternityWeeksAdoption: 12,
    maternityEligibilityDays: 80, miscarriageWeeks: 6, tubectomyWeeks: 2, pregnancyIllnessMonths: 1, paternityDays: 3, bereavementDays: 3,
    medicalBonus: "3500.00", medicalBonusFreeCare: false, wfhMonthlyCap: 6, encashRequestLimit: null,
    compOffEnabled: true, compOffFullDayMinutes: 480, compOffHalfDayMinutes: 240, compOffExpiryDays: 90, advanceAccrual: true, prorateJoiners: true,
    source: "Owner decision 2026-12-16 (items 4, 5, 21, 30; F1 to F3); provisional, CA or legal adviser to confirm (BR-LVE-001, BR-LVE-002)",
    belowMinimum: [{ field: "paternityDays", minimum: "5 working days", source: "Owner decision 2026-12-16 (item 5)" }],
    version: '"3"',
  },
  "/api/v1/leave/year-closings": { data: [{ year: 2025, leaveLaw: "karnataka_shops_act", closedAt: "2026-01-03T05:00:00Z", closedBy: "Meenakshi Sundaram Ramachandran Venkataraghavan" }] },
  // Z-29b (KL-123): the maternity benefits notice on My leave.
  "/api/v1/me/maternity-benefits": {
    maternityWeeks: 26, maternityWeeksTwoOrMoreChildren: 12, maternityWeeksAdoption: 12, maternityEligibilityDays: 80,
    miscarriageWeeks: 6, tubectomyWeeks: 2, pregnancyIllnessMonths: 1, medicalBonus: "3500.00", medicalBonusPaid: true,
    source: "Owner decision 2026-12-16 (items 4, 5, 21, 30; F1 to F3); provisional",
  },
  // Z-30b (D-20 (1)): compensatory off on My leave, a worst-case long reason included.
  "/api/v1/me/comp-off": {
    enabled: true, fullDayMinutes: 480, halfDayMinutes: 240, expiryDays: 90, available: "1.5",
    data: [
      { id: id(1721), workDate: "2026-12-20", reason: "Cut-over weekend for the Northwind portal release, with the database migration and the smoke tests after it",
        status: "pending", approvalRequestId: id(1731), decisionComment: null, workedMinutes: 525, creditIfApproved: "1", days: null, creditedOn: null, expiresOn: null, createdAt: "2026-12-21T04:00:00Z" },
      { id: id(1722), workDate: "2026-12-13", reason: "Release support", status: "approved", approvalRequestId: id(1732), decisionComment: null,
        workedMinutes: 510, creditIfApproved: null, days: "1", creditedOn: "2026-12-15", expiresOn: "2027-03-15", createdAt: "2026-12-14T04:00:00Z" },
      { id: id(1723), workDate: "2026-12-06", reason: "Data centre move", status: "approved", approvalRequestId: id(1733), decisionComment: null,
        workedMinutes: 300, creditIfApproved: null, days: "0.5", creditedOn: "2026-12-08", expiresOn: "2027-03-08", createdAt: "2026-12-07T04:00:00Z" },
    ],
  },
  // LVE-006 (IMP-384): who on the employee's team is away this week; a long name; never a leave type.
  "/api/v1/me/team-away": {
    from: "2026-12-21",
    to: "2026-12-27",
    entries: [
      { employeeId: id(802), name: "Karthik Raman", relation: "manager", kind: "leave", status: "approved", startDate: "2026-12-22", endDate: "2026-12-23" },
      { employeeId: id(803), name: "Meenakshi Sundaram Ramachandran Venkataraghavan", relation: "peer", kind: "wfh", status: "approved", startDate: "2026-12-24", endDate: "2026-12-24" },
      { employeeId: id(1), name: "Divya Natarajan", relation: "self", kind: "leave", status: "pending", startDate: "2026-12-26", endDate: "2026-12-26" },
    ],
  },
  // UX-A-034 (D-82): on duty on My attendance, a worst-case long place and a part day.
  "/api/v1/me/on-duty": {
    data: [
      { id: id(1741), startDate: "2026-12-29", endDate: "2026-12-31", fromTime: null, toTime: null, days: 3,
        place: "Northwind Traders regional distribution centre, SIPCOT Industrial Park, Sriperumbudur", reason: "Go-live support for the warehouse system",
        status: "pending", approvalRequestId: id(1751), decisionComment: null, createdAt: "2026-12-26T04:00:00Z" },
      { id: id(1742), startDate: "2026-12-18", endDate: "2026-12-18", fromTime: "14:00", toTime: "17:30", days: null, place: "SBI, Anna Salai",
        reason: "Bank guarantee", status: "approved", approvalRequestId: id(1752), decisionComment: null, createdAt: "2026-12-16T04:00:00Z" },
    ],
  },
  "/api/v1/me/work-from-home": {
    monthlyCap: 6,
    data: [
      { id: id(1701), startDate: "2026-12-14", endDate: "2026-12-16", days: 3, reason: "Waiting at home for the broadband and electricity connection to the new flat in Whitefield, which the provider could only schedule on weekdays",
        status: "pending", approvalRequestId: id(1711), decisionComment: null, createdAt: "2026-12-10T04:00:00Z" },
      { id: id(1702), startDate: "2026-12-02", endDate: "2026-12-02", days: 1, reason: "Plumber visit", status: "approved", approvalRequestId: id(1712),
        decisionComment: "Fine, keep your calendar open", createdAt: "2026-11-28T04:00:00Z" },
    ],
  },
  // KL-124 (IMP-214): managers' and HR's work-from-home list, a worst-case long reason included.
  "/api/v1/leave/work-from-home": {
    data: [
      { employee: LEAVE_REQUESTS[0].employee, request: { id: id(1703), startDate: "2026-12-21", endDate: "2026-12-23", days: 3,
        reason: "Waiting at home for the broadband and electricity connection to the new flat in Whitefield, which the provider could only schedule on weekdays",
        status: "pending", approvalRequestId: id(1713), decisionComment: null, createdAt: "2026-12-10T04:00:00Z" } },
    ],
    page: { limit: 25, nextCursor: null },
  },
  "/api/v1/approvals/inbox": {
    data: LEAVE_REQUESTS.filter((r) => r.status === "pending")
      .map((r, i) => ({
        id: r.approvalRequestId,
        requestType: "leave.request",
        subjectId: r.id,
        requestedBy: { id: id(901 + i), displayName: r.employee.displayName },
        status: "pending",
        submittedAt: "2026-12-09T04:30:00Z",
        decidedAt: null,
        steps: [
          {
            id: id(1101 + i),
            stepNumber: 1,
            approver: { id: id(900), displayName: "Karthik Raman" },
            status: "pending",
            decidedAt: null,
            decidedBy: null,
            comment: null,
          },
        ],
      }))
      .concat(
        [
          {
            id: id(1531),
            requestType: "timesheet.week",
            subjectId: id(1530),
            requestedBy: { id: id(920), displayName: TS_ASHA.displayName },
            status: "pending",
            submittedAt: "2026-12-04T12:30:00Z",
            decidedAt: null,
            steps: [
              {
                id: id(1532),
                stepNumber: 1,
                approver: { id: id(900), displayName: "Karthik Raman" },
                status: "pending",
                decidedAt: null,
                decidedBy: null,
                comment: null,
              },
            ],
          },
        ],
        CORRECTIONS.filter((c) => c.status === "pending").map((c, i) => ({
          id: c.approvalRequestId,
          requestType: "attendance.correction",
          subjectId: c.id,
          requestedBy: { id: id(911 + i), displayName: c.employee.displayName },
          status: "pending",
          submittedAt: "2026-12-09T05:00:00Z",
          decidedAt: null,
          steps: [
            {
              id: id(1111 + i),
              stepNumber: 1,
              approver: { id: id(900), displayName: "Karthik Raman" },
              status: "pending",
              decidedAt: null,
              decidedBy: null,
              comment: null,
            },
          ],
        })),
      ),
    page: { limit: 50, nextCursor: null },
  },
  ...Object.fromEntries(
    LEAVE_REQUESTS.map((r) => [`/api/v1/leave/requests/${r.id}`, r]),
  ),
  // Reports (S14): long branch and project names; a group with no department.
  "/api/v1/reports/headcount": {
    on: "2026-12-12",
    total: 13,
    // UX-A-033 (D-78 (8)): one engineer is on long leave.
    active: 12,
    rows: [
      {
        branch: { id: id(2), name: "Chennai head office" },
        department: { id: id(101), name: "Engineering" },
        total: 6,
        active: 5,
      },
      {
        branch: { id: id(2), name: "Chennai head office" },
        department: { id: id(102), name: "Human Resources" },
        total: 2,
        active: 2,
      },
      {
        branch: {
          id: id(3),
          name: "Coimbatore Technology Park, Saravanampatti, Phase II",
        },
        department: { id: id(103), name: "Quality Assurance" },
        total: 4,
        active: 4,
      },
      { branch: { id: id(4), name: "Pune" }, department: null, total: 1, active: 1 },
    ],
  },
  "/api/v1/reports/movement": {
    from: "2026-01-01",
    to: "2026-12-12",
    opening: 9,
    closing: 13,
    joiners: 5,
    leavers: 1,
    // Z-40a (D-24 (2)): the split, and the 12 months to the last day.
    voluntaryLeavers: 1,
    involuntaryLeavers: 0,
    attritionPercent: "9.09",
    rolling12: { from: "2025-12-13", to: "2026-12-12", opening: 9, closing: 13, leavers: 1, voluntaryLeavers: 1, involuntaryLeavers: 0, attritionPercent: "9.09" },
    months: [
      "01",
      "02",
      "03",
      "04",
      "05",
      "06",
      "07",
      "08",
      "09",
      "10",
      "11",
      "12",
    ].map((m, i) => ({
      month: `2026-${m}`,
      opening: 9 + Math.floor(i / 3),
      closing: 9 + Math.floor((i + 1) / 3),
      joiners: i % 3 === 0 ? 1 : 0,
      leavers: i === 5 ? 1 : 0,
      voluntaryLeavers: i === 5 ? 1 : 0,
      involuntaryLeavers: 0,
      attritionPercent: i === 5 ? "9.52" : "0.00",
    })),
  },
  "/api/v1/reports/leave": {
    from: "2026-01-01",
    to: "2026-12-12",
    // UX-A-035 (D-78 (2)): one branch reaches the thin-cover share this month.
    crowding: { thresholdPercent: 25, branches: [{ branch: { id: id(4), name: "Pune" }, date: "2026-12-10", onLeave: 1, headcount: 1 }] },
    rows: [
      {
        leaveType: {
          id: id(1701),
          code: "CL",
          name: "Casual leave",
          paid: true,
        },
        approvedDays: 24.5,
        approvedRequests: 15,
        pendingRequests: 2,
        people: 9,
      },
      {
        leaveType: { id: id(1702), code: "SL", name: "Sick leave", paid: true },
        approvedDays: 11,
        approvedRequests: 7,
        pendingRequests: 0,
        people: 5,
      },
    ],
  },
  // Z-92d (D-46): today's late arrivals and outside-office check-ins, counts only.
  "/api/v1/attendance/today": { date: "2026-12-12", checkedIn: 41, late: 3, outsideOffice: 2, earlyDepartures: 4 },
  "/api/v1/reports/attendance": {
    from: "2026-01-01",
    to: "2026-12-12",
    rows: [
      {
        branch: { id: id(2), name: "Chennai head office" },
        department: { id: id(101), name: "Engineering" },
        people: 6,
        daysPresent: 1184,
      },
    ],
  },
  "/api/v1/reports/saved": {
    data: [
      SAVED_REPORT,
      { ...SAVED_REPORT, id: id(1804), name: "Leave by type for the financial year, all branches and departments", reportKey: "leave",
        period: "this_financial_year", mine: false, owner: { id: id(1803), displayName: "Divya Natarajan" }, schedule: null },
    ],
    roles: [{ id: id(1802), name: "Regional reporting leads, South and West" }],
    emailReady: false,
    attachmentsOn: true,
  },
  [`/api/v1/reports/saved/${id(1801)}`]: SAVED_REPORT,
  [`/api/v1/reports/saved/${id(1801)}/run`]: {
    savedReport: SAVED_REPORT, from: "2026-11-01", to: "2026-11-30",
    headcount: { on: "2026-11-30", total: 11, rows: SAVED_HEADCOUNT_ROWS },
    movement: null, leave: null, attendance: null, timesheets: null,
    // Z-40b1: every report's field is present, only the saved report's set.
    billableExpenses: null, utilisation: null, assets: null, helpdesk: null, claimsAdvances: null, accessReview: null,
  },
  [`/api/v1/reports/saved/${id(1801)}/audience`]: {
    data: [{ id: id(1803), displayName: "Divya Natarajan" }, { id: id(1), displayName: "Karthik Raman" }],
    attachable: true,
  },
  // Z-40b1 (D-24 (5)): utilisation, assets and help desk, with a long name and an empty value each.
  "/api/v1/reports/utilisation": {
    from: "2026-01-01", to: "2026-12-12", weeklyHours: 40, leaveDayHours: 8,
    approvedHours: 1550.5, billableHours: 1240.5, availableHours: 1880, utilisationPercent: 65.98,
    people: [
      {
        employee: { id: id(802), employeeCode: "ATS-000002", displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan" },
        branch: { id: id(101), name: "Chennai head office" }, department: { id: id(201), name: "Engineering" },
        approvedHours: 1550.5, billableHours: 1240.5, availableHours: 1880, leaveDays: 12.5, utilisationPercent: 65.98,
      },
      {
        employee: { id: id(803), employeeCode: "ATS-000003", displayName: "Arun Kumar" },
        branch: null, department: null,
        approvedHours: 0, billableHours: 0, availableHours: 0, leaveDays: 0, utilisationPercent: null,
      },
    ],
    projects: [
      {
        client: { id: id(1501), code: "KAV", name: "Kaveri Retail and Consumer Distribution Private Limited" },
        project: { id: id(1511), code: "POS", name: "POS Modernisation" },
        approvedHours: 1240.5, billableHours: 1240.5, people: 1,
      },
    ],
  },
  "/api/v1/reports/assets": {
    from: "2026-01-01", to: "2026-12-12", held: 3, issued: 2, returned: 1, overdue: 1,
    categories: [
      { category: "laptop", held: 2, issued: 2, returned: 0, returnedDamagedOrLost: 0, overdue: 1 },
      { category: "phone", held: 1, issued: 0, returned: 1, returnedDamagedOrLost: 1, overdue: 0 },
    ],
    holders: [
      {
        employee: { id: id(802), employeeCode: "ATS-000002", displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan" },
        branch: { id: id(101), name: "Chennai head office" }, department: null,
        held: 3, overdue: 1, tags: ["LAP-0001", "LAP-0002", "PHN-0001"],
      },
    ],
  },
  "/api/v1/reports/helpdesk": {
    from: "2026-01-01", to: "2026-12-12", raised: 42, resolved: 39, openAtEnd: 3, medianFirstResponseHours: 2.5, medianResolutionHours: 20.75,
    categories: [
      { category: "it", raised: 30, resolved: 28, openAtEnd: 2, medianFirstResponseHours: 2, medianResolutionHours: 18 },
      { category: "facilities", raised: 12, resolved: 11, openAtEnd: 1, medianFirstResponseHours: null, medianResolutionHours: null },
    ],
  },
  // Z-40b2 (D-24 (5), (6)): claims and advances, and the access review.
  "/api/v1/reports/claims-advances": {
    from: "2026-01-01", to: "2026-12-12",
    claims: [
      { claimType: { id: id(1901), code: "TRAVEL", name: "Travel and conveyance for client site visits" }, waitingClaims: 3, waitingAmount: "4250.00", verifiedClaims: 12, verifiedAmount: "38600.00", rejectedClaims: 1, rejectedAmount: "900.00", people: 5 },
      { claimType: { id: id(1902), code: "MEAL", name: "Meals" }, waitingClaims: 0, waitingAmount: "0.00", verifiedClaims: 4, verifiedAmount: "2200.00", rejectedClaims: 0, rejectedAmount: "0.00", people: 2 },
    ],
    advances: [
      { kind: "advance", requested: 3, requestedAmount: "60000.00", pending: 1, approved: 2, approvedAmount: "45000.00", rejected: 0, cancelled: 0 },
    ],
  },
  "/api/v1/reports/access-review": {
    asOf: "2026-12-12", users: 3, withRoles: 2, disabledWithRoles: 1,
    rows: [
      {
        user: { id: id(1), displayName: "Karthik Raman" }, email: "karthik.raman@acubetech.example", status: "active",
        roles: [
          { role: { id: id(1951), key: "hr_admin", name: "HR administrator" }, allBranches: true, branches: [] },
          { role: { id: id(1952), key: "payroll", name: "Payroll" }, allBranches: false, branches: [{ id: id(101), name: "Chennai head office" }, { id: id(102), name: "Coimbatore" }] },
        ],
        permissions: 31, sensitivePermissions: ["employees.personal.view", "payroll.salary.view"],
      },
      {
        user: { id: id(1803), displayName: "Divya Natarajan" }, email: "divya.natarajan@acubetech.example", status: "disabled",
        roles: [{ role: { id: id(1953), key: "manager", name: "Manager" }, allBranches: true, branches: [] }],
        permissions: 6, sensitivePermissions: [],
      },
      { user: { id: id(1804), displayName: "Arun Kumar" }, email: "arun@acubetech.example", status: "invited", roles: [], permissions: 0, sensitivePermissions: [] },
    ],
  },
  "/api/v1/reports/timesheet-hours": {
    from: "2026-01-01",
    to: "2026-12-12",
    rows: [
      {
        client: {
          id: id(1501),
          code: "KAV",
          name: "Kaveri Retail and Consumer Distribution Private Limited",
        },
        project: { id: id(1511), code: "POS", name: "POS Modernisation" },
        approvedHours: 1240.5,
        awaitingHours: 32,
        people: 4,
      },
      {
        client: { id: id(1502), code: "MER", name: "Meridian Health" },
        project: { id: id(1512), code: "CLM", name: "Claims Portal" },
        approvedHours: 310,
        awaitingHours: 0,
        people: 2,
      },
    ],
  },
  // UX-D-032 (D-81 (2)): the payroll person's report email schedules.
  "/api/v1/payroll/report-schedules": {
    data: [{ report: "register", frequency: "monthly", weekday: null, monthDay: 2, nextRunOn: "2027-01-02", lastSentOn: "2026-12-02" }],
    emailReady: true,
  },
  // Payroll (IMP-081): a computed run with problems, a long name and every flag.
  "/api/v1/payroll/runs": {
    data: [
      PAY_RUN,
      { ...PAY_RUN, id: id(1703), reference: "PR-2026-11-02", kind: "off_cycle", label: "Diwali bonus", payDate: "2026-11-20", status: "disbursed", youComputed: false,
        totals: { ...PAY_RUN.totals, employees: 12, gross: "240000.00", net: "221400.00" } },
      { ...PAY_RUN, id: id(1702), reference: "PR-2026-10-01", period: "2026-10", payDate: "2026-10-31", status: "disbursed", youComputed: false },
    ],
  },
  [`/api/v1/payroll/runs/${id(1701)}`]: {
    ...PAY_RUN,
    problems: [{ employee: PAY_PEOPLE[1], problem: "no_bank" }],
    inputsChanged: [],
    // IMP-163: November's inputs cutoff and two inputs recorded after it.
    inputCutoff: "2026-11-25",
    afterCutoff: [
      { kind: "salary_revision", employee: PAY_PEOPLE[0], recordedAt: "2026-11-26T06:30:00Z", reference: "2026-11-01" },
      { kind: "unpaid_leave", employee: PAY_PEOPLE[2], recordedAt: "2026-11-27T09:00:00Z", reference: "2026-11-27/2026-11-28" },
    ],
    counts: { lop: 1, joiners: 1, leavers: 0, held: 1, noSalary: 0, variable: 1, noPan: 1 },
    statutory: [
      { code: "EPF", dueBy: "2026-12-15", employees: 3, employeeShare: "5400.00", employerShare: "5400.00", total: "10800.00" },
      { code: "ESI", dueBy: "2026-12-15", employees: 1, employeeShare: "113.00", employerShare: "488.00", total: "601.00" },
      { code: "PT", dueBy: null, employees: 3, employeeShare: "600.00", employerShare: "0.00", total: "600.00" },
      { code: "TDS", dueBy: "2026-12-07", employees: 2, employeeShare: "31250.00", employerShare: "0.00", total: "31250.00" },
    ],
  },
  // Payroll reports (IMP-102): the Diwali run's register, November's cost by department, the
  // salary structure and a year to date, with the long name and a person with no department.
  [`/api/v1/payroll/runs/${id(1703)}/register`]: {
    run: { ...PAY_RUN, id: id(1703), kind: "off_cycle", label: "Diwali bonus", payDate: "2026-11-20", status: "disbursed", youComputed: false,
      totals: { employees: 2, gross: "40000.00", deductions: "0.00", net: "40000.00", employerContributions: "0.00", held: 0, heldNet: "0.00" } },
    lines: PAY_PEOPLE.slice(0, 2).map((p, i) => ({
      id: id(1790 + i), employee: p, branch: "Chennai head office", periodDays: 30, paidDays: 30, lopDays: 0, gross: "20000.00", epf: "0.00",
      esi: "0.00", pt: "0.00", lwf: "0.00", tds: "0.00", otherDeductions: "0.00", deductions: "0.00", net: "20000.00", held: false, flags: [],
      problem: null, taxable: "20000.00", projectedTaxable: "20000.00", loanPerquisite: "0.00",
      employer: { epf: "0.00", eps: "0.00", edli: "0.00", pfAdmin: "0.00", esi: "0.00", lwf: "0.00" },
      items: [{ componentId: null, code: "BONUS", name: "Diwali bonus", kind: "earning", value: "20000.00" }],
    })),
  },
  "/api/v1/payroll/reports/department-cost": {
    period: "2026-11", runs: 2,
    totals: { headcount: 14, gross: "1840000.00", employerPf: "64800.00", employerOther: "4880.00", cost: "1909680.00" },
    departments: [
      { department: { id: id(1795), name: "Engineering and Platform Reliability" }, headcount: 9, gross: "1300000.00", employerPf: "43200.00", employerOther: "0.00", cost: "1343200.00" },
      { department: { id: id(1796), name: "Human Resources" }, headcount: 4, gross: "480000.00", employerPf: "21600.00", employerOther: "4880.00", cost: "506480.00" },
      { department: null, headcount: 1, gross: "60000.00", employerPf: "0.00", employerOther: "0.00", cost: "60000.00" },
    ],
  },
  "/api/v1/payroll/reports/salary-structure": {
    asOf: "2026-12-14",
    rows: PAY_PEOPLE.map((p, i) => ({
      employee: p, department: i === 2 ? null : "Engineering and Platform Reliability", branch: i === 2 ? null : "Chennai head office",
      effectiveFrom: "2026-04-01", annualCtc: "1200000.00", gross: "100000.00",
      items: [
        { code: "BASIC", name: "Basic", kind: "earning", value: "50000.00" },
        { code: "HRA", name: "House rent allowance", kind: "earning", value: "25000.00" },
        { code: "SPECIAL", name: "Special allowance", kind: "earning", value: "25000.00" },
        { code: "EPF", name: "Employee provident fund", kind: "deduction", value: "1800.00" },
      ],
    })),
  },
  // Tax declarations report (IMP-107): the long name's old-regime submission.
  "/api/v1/payroll/reports/tax-declarations": {
    taxYear: 2026, cap80C: "150000.00",
    counts: { employees: 3, submitted: 2, oldRegime: 1, newRegime: 1, proofs: 2, proofsVerified: 1 },
    totals: { declared: "335000.00", average80C: "135000.00" },
    rows: [{ employee: PAY_PEOPLE[0], submittedAt: "2026-11-29T05:30:00Z", section80C: "135000.00", rentYearly: "216000.00", d80dd: "0.00", d80ddb: "0.00",
      d80e: "40000.00", d80g: "0.00", d80dSelf: "25000.00", d80dParents: "0.00", nps: "0.00", homeLoanInterest: "160000.00", declared: "360000.00" }],
  },
  "/api/v1/payroll/reports/gratuity": {
    asOf: "2026-12-14",
    covered: true,
    rules: "central",
    rule: { effectiveFrom: "2025-11-21", source: "Code on Social Security 2020 s.53(1)-(3), in force 21 Nov 2025 (S.O. 5319(E)); ceiling 20 lakh: S.O. 1420(E) carried over by s.164(2)(a)", tag: "secondary", minYears: 5, fixedTermMinYears: 1, ceiling: "2000000.00" },
    totals: { employees: 3, eligible: 2, accrued: "2128846.00", payable: "2100000.00" },
    rows: [
      { employee: PAY_PEOPLE[0], employmentType: "full_time", joiningDate: "1994-07-01", serviceYears: 32, serviceMonths: 5, wages: "90000.00", yearsCounted: 32, accrued: "2000000.00", payable: "2000000.00" },
      { employee: PAY_PEOPLE[1], employmentType: "full_time", joiningDate: "2019-04-01", serviceYears: 7, serviceMonths: 8, wages: "21667.00", yearsCounted: 8, accrued: "100000.00", payable: "100000.00" },
      { employee: PAY_PEOPLE[2], employmentType: "full_time", joiningDate: "2025-01-06", serviceYears: 1, serviceMonths: 11, wages: "25000.00", yearsCounted: 2, accrued: "28846.00", payable: "0.00" },
    ],
  },  "/api/v1/payroll/reports/year-to-date/employees": { data: PAY_PEOPLE },
  "/api/v1/payroll/reports/year-to-date": {
    employee: PAY_PEOPLE[0], taxYear: 2026,
    months: ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"].map((period) => ({
      period, gross: "100000.00", deductions: "3200.00", net: "96800.00", tds: "0.00",
      items: [
        { code: "BASIC", name: "Basic", kind: "earning", value: "50000.00" },
        { code: "HRA", name: "House rent allowance", kind: "earning", value: "25000.00" },
        { code: "SPECIAL", name: "Special allowance", kind: "earning", value: "25000.00" },
        { code: "EPF", name: "Employee provident fund", kind: "deduction", value: "3000.00" },
        { code: "PT", name: "Professional tax", kind: "deduction", value: "200.00" },
      ],
    })),
  },  // October, paid: locked, with the register to download (IMP-087).
  [`/api/v1/payroll/runs/${id(1702)}`]: {
    ...PAY_RUN,
    id: id(1702),
    reference: "PR-2026-10-01",
    period: "2026-10",
    payDate: "2026-10-31",
    status: "disbursed",
    youComputed: false,
    // UX-D-023 (D-80 (11)): the approval locked October's attendance.
    attendanceLock: { lockedAt: "2026-10-29T10:00:00Z", unlock: null },
    approvedAt: "2026-10-29T10:00:00Z",
    approvedBy: "Charan Checker",
    disbursedAt: "2026-10-31T06:00:00Z",
    disbursedBy: "Pooja Payroll",
    problems: [],
    inputsChanged: [],
    inputCutoff: "2026-10-25",
    afterCutoff: [],
    counts: { lop: 0, joiners: 0, leavers: 0, held: 0, noSalary: 0, variable: 0, noPan: 0 },
    statutory: [],
  },
  // November against paid October (IMP-091): every cause, a fall and a zero.
  [`/api/v1/payroll/runs/${id(1701)}/variance`]: {
    period: "2026-11",
    gross: "361666.00",
    previous: { period: "2026-10", gross: "348333.00" },
    change: "13333.00",
    categories: [
      { kind: "joiners", people: 1, value: "15000.00" },
      { kind: "revisions", people: 1, value: "8333.00" },
      { kind: "variable", people: 1, value: "25000.00" },
      { kind: "paid_days", people: 1, value: "-1500.00" },
      { kind: "leavers", people: 2, value: "-33500.00" },
    ],
  },
  [`/api/v1/payroll/runs/${id(1702)}/lines`]: { data: [] },
  [`/api/v1/payroll/runs/${id(1701)}/lines`]: {
    data: PAY_PEOPLE.map((employee, i) => ({
      id: id(1710 + i),
      employee,
      branch: i === 0 ? "Chennai Head Office and Delivery Centre" : "Bengaluru",
      periodDays: 30,
      paidDays: i === 2 ? 17.5 : 30,
      lopDays: i === 2 ? 1.5 : 0,
      gross: ["248333.00", "98333.00", "15000.00"][i],
      epf: "1800.00",
      esi: i === 2 ? "113.00" : "0.00",
      pt: "200.00",
      lwf: "0.00",
      tds: ["31250.00", "0.00", "0.00"][i],
      otherDeductions: "0.00",
      deductions: ["33250.00", "2000.00", "2113.00"][i],
      net: ["215083.00", "96333.00", "12887.00"][i],
      flags: i === 2 ? ["joiner", "lop"] : i === 1 ? ["held"] : [],
      held: i === 1,
      problem: i === 1 ? "no_bank" : null,
    })),
  },
  [`/api/v1/payroll/runs/${id(1701)}/inputs`]: {
    variable: [
      {
        id: id(1720),
        employee: PAY_PEOPLE[0],
        component: { id: id(1730), code: "BONUS", name: "Performance bonus", kind: "earning" },
        value: "25000.00",
        note: "Q3 delivery of the claims platform migration, approved by the delivery head",
        createdAt: "2026-11-20T05:00:00Z",
      },
    ],
    lossOfPay: [{ employee: PAY_PEOPLE[2], days: 1.5, leaveDays: 0, leave: [] }],
    holds: [{ employee: PAY_PEOPLE[1], reason: "No bank account on record", createdAt: "2026-11-21T05:00:00Z" }],
    arrears: [
      {
        employee: PAY_PEOPLE[0],
        effectiveFrom: "2026-09-01",
        recordedAt: "2026-11-18T06:00:00Z",
        months: [
          { period: "2026-09", value: "2500.00" },
          { period: "2026-10", value: "2500.00" },
        ],
        value: "5000.00",
      },
    ],
  },
  // Z-41b (KL-118): CTC bands by grade, one with a long name and no band.
  "/api/v1/payroll/grade-bands": {
    data: [
      { grade: { id: id(4101), code: "G1", name: "Associate", level: 1, status: "active" }, ctcMin: "300000.00", ctcMax: "450000.00" },
      { grade: { id: id(4102), code: "G7", name: "Senior manager, regional delivery and client operations", level: 7, status: "active" }, ctcMin: null, ctcMax: null },
    ],
    locked: false,
  },
  "/api/v1/payroll/components": {
    data: [
      { id: id(1750), code: "BASIC", name: "Basic", kind: "earning", wageClass: "wages", taxable: true, active: true },
      { id: id(1751), code: "HRA", name: "House rent allowance", kind: "earning", wageClass: "excluded", taxable: true, active: true },
      { id: id(1752), code: "SPECIAL", name: "Special allowance", kind: "earning", wageClass: "excluded", taxable: true, active: true },
      { id: id(1730), code: "BONUS", name: "Performance bonus", kind: "earning", wageClass: "excluded", taxable: true, active: true },
      { id: id(1731), code: "RECOV", name: "Notice period recovery for early release", kind: "deduction", wageClass: "none", taxable: false, active: false },
    ],
  },
  "/api/v1/payroll/settings": {
    payDay: 28,
    payableDaysBasis: "calendar",
    pfEnabled: true,
    esiEnabled: true,
    ptCode: "TN-CHENNAI",
    lwfState: "TN",
    defaultRegime: "new",
    updatedAt: null,
    // IMP-163: the pay cycle and the salary structure template, provisional defaults.
    payDateRule: "last_working_day",
    inputCutoffDay: 25,
    rounding: "nearest_rupee",
    templateBasicPercent: "50.00",
    templateHraPercent: "40.00",
    templateHraMetroPercent: "50.00",
    hraMetro: true,
    ctcIncludesEmployerCosts: true,
    ctcIncludesEmployerEsi: true,
    gratuityPercent: "4.81",
    maternityMedicalBonus: "3500.00",
    gratuityCovered: true,
    gratuityCoverageReason: null,
    gratuityRules: "central",
    gratuityFifthYearRule: true,
    gratuityInterestPercent: "10.00",
    gratuityPeakHeadcount: 42,
  },
  "/api/v1/payroll/salary-structures": {
    data: [
      {
        id: id(1770),
        name: "Standard salaried staff across all delivery centres",
        description: "Most salaried staff; HRA at half of Basic",
        active: true,
        ctcBasis: "gross",
        lines: [
          { componentId: id(1750), code: "BASIC", name: "Basic", calc: "percent_ctc", value: "40" },
          { componentId: id(1751), code: "HRA", name: "House rent allowance", calc: "percent_basic", value: "50" },
          { componentId: id(1752), code: "SPECIAL", name: "Special allowance", calc: "balance", value: null },
        ],
      },
      { id: id(1771), name: "Interns", description: null, active: false, ctcBasis: "gross", lines: [{ componentId: id(1750), code: "BASIC", name: "Basic", calc: "fixed", value: "15000.00" }] },
      // IMP-190: a structure from the template while employer costs are inside CTC.
      {
        id: id(1772),
        name: "Template staff (CTC with employer costs)",
        description: "From the template: Basic 50% of gross, HRA 50% of Basic, Special allowance the balance.",
        active: true,
        ctcBasis: "with_employer_costs",
        lines: [
          { componentId: id(1750), code: "BASIC", name: "Basic", calc: "percent_ctc", value: "50.00" },
          { componentId: id(1751), code: "HRA", name: "House rent allowance", calc: "percent_basic", value: "50.00" },
          { componentId: id(1752), code: "SPECIAL", name: "Special allowance", calc: "balance", value: null },
        ],
      },
    ],
  },
  "/api/v1/payroll/employees": {
    data: PAY_PEOPLE.map((p, i) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      status: ["active", "probation", "on_notice"][i],
      branch: i === 0 ? "Chennai Head Office and Delivery Centre" : null,
      joiningDate: "2025-06-02",
      exitDate: i === 2 ? "2027-01-15" : null,
      salary:
        i === 1
          ? null
          : { id: id(1780 + i), effectiveFrom: "2026-04-01", annualCtc: i === 0 ? "3600000.00" : "780000.00", monthlyCtc: i === 0 ? "300000.00" : "65000.00", structure: { id: id(1770), name: "Standard salaried staff across all delivery centres" } },
    })),
  },
  // Z-24 (D-16b): CTC salaries a statutory change would revise, with the long name and one's own.
  "/api/v1/payroll/ctc-review": {
    effectiveFrom: "2026-09-17",
    data: PAY_PEOPLE.map((p, i) => ({
      employee: { id: p.id, employeeCode: p.code, displayName: p.name },
      salaryId: id(1790 + i),
      effectiveFrom: "2026-04-01",
      annualCtc: "600000.00",
      currentGross: "47068.00",
      newGross: "46124.00",
      currentTakeHome: "45268.00",
      newTakeHome: "44324.00",
      ctcIfUnchanged: "611328.00",
      own: i === 2,
    })),
  },
  // Tax declarations (IMP-106): an old-regime draft with the 80C limit passed, the estimate,
  // and payroll's list with every status and the long name.
  "/api/v1/me/tax-declaration": {
    employee: PAY_PEOPLE[0], taxYear: 2026, status: "draft", updatedAt: "2026-11-30T05:30:00Z", submittedAt: null,
    values: DECL_VALUES, window: { opensOn: "2026-04-01", closesOn: "2027-01-31", proofsDue: "2027-02-15" }, editable: true, landlordPanAbove: "100000.00",
  },
  // PAY-012 (IMP-385): the tax statement, old regime, eight months deducted, crore-free figures.
  "/api/v1/me/tax-statement": {
    taxYear: 2026, regime: "old", regimeDeclared: true, grossSalary: "1080000.00", otherIncome: "0.00",
    previousEmployment: { salary: "0.00", taxDeducted: "0.00" }, hraExempt: "180000.00", professionalTax: "2500.00",
    standardDeduction: "50000.00", chapterVIA: "150000.00", homeLoanInterest: "2900.00", taxable: "694600.00",
    slabTax: "51420.00", rebate: "0.00", surcharge: "0.00", cess: "2057.00", netTax: "53477.00", taxDeducted: "35648.00",
    monthsLeft: 4, perMonth: "4457.00", taxDue: "17829.00",
    months: ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]
      .map((period, i) => ({ period, tds: "4456.00", deducted: i < 8 })),
  },
  "/api/v1/me/tax-declaration/estimate": {
    taxYear: 2026, annualSalary: "1080000.00",
    old: { taxable: "694600.00", tax: "41542.00" }, new: { taxable: "1005000.00", tax: "26000.00" }, lower: "new",
    section80C: { declared: "135000.00", providentFund: "21600.00", used: "150000.00", limit: "150000.00" },
    hra: { received: "216000.00", rentLessTenthOfBasic: "174000.00", shareOfBasic: "216000.00", exempt: "174000.00" },
  },
  "/api/v1/payroll/tax-declarations": {
    taxYear: 2026,
    window: { opensOn: "2026-04-01", closesOn: "2027-01-31", proofsDue: "2027-02-15" },
    counts: { employees: 3, newRegime: 1, oldRegime: 1, submitted: 1, draft: 1, notStarted: 1 },
    data: [
      { employee: PAY_PEOPLE[0], status: "submitted", regime: "old", declared: "335000.00", updatedAt: "2026-11-29T05:30:00Z" },
      { employee: PAY_PEOPLE[1], status: "draft", regime: "new", declared: "0.00", updatedAt: "2026-12-01T05:30:00Z" },
      { employee: PAY_PEOPLE[2], status: "not_started", regime: null, declared: "0.00", updatedAt: null },
    ],
  },
  [`/api/v1/payroll/tax-declarations/${id(1761)}`]: {
    employee: PAY_PEOPLE[0], taxYear: 2026, status: "submitted", updatedAt: "2026-11-29T05:30:00Z", submittedAt: "2026-11-29T05:30:00Z",
    values: DECL_VALUES, window: { opensOn: "2026-04-01", closesOn: "2027-01-31", proofsDue: "2027-02-15" }, editable: true, landlordPanAbove: "100000.00",
  },
  // Loans and advances (IMP-109): every status, a long name, a loan being settled.
  "/api/v1/me/loans": {
    rule: LOAN_RULE, netPay: "86800.00", serviceMonths: 34,
    advance: { limit: "86800.00", available: false, offered: true, reason: "open" },
    loan: { limit: "300000.00", available: true, offered: true, reason: null },
    loans: [
      LOAN({ id: id(1791), number: "LN-2026-014", status: "active", recovered: "10000.00", outstanding: "20000.00", recoveries: 1, startPeriod: "2026-11", endPeriod: "2027-01" }),
      LOAN({ id: id(1792), number: "LN-2026-019", kind: "loan", status: "pending", principal: "120000.00", months: 24, instalment: "5319.00", interest: "7656.00", totalRepayable: "127656.00", annualRateBp: 600, purpose: "Home repairs" }),
      LOAN({ id: id(1793), number: "LN-2026-006", status: "rejected", principal: "15000.00", months: 2, instalment: "7500.00", totalRepayable: "15000.00", decisionReason: "An advance is for urgent needs; the festival bonus run covers this." }),
      LOAN({ id: id(1794), number: "LN-2025-031", status: "closed", recovered: "30000.00", recoveries: 3, startPeriod: "2025-04", endPeriod: "2025-06" }),
    ],
  },
  "/api/v1/me/gratuity": {
    asOf: "2026-12-15", joiningDate: "2021-07-12", serviceYears: 5, serviceMonths: 5, wages: "71250.00", yearsCounted: 5,
    rule: { effectiveFrom: "2025-11-21", source: "Code on Social Security 2020 s.53 (provisional)", tag: "secondary", minYears: 5, fixedTermMinYears: 1, ceiling: "2000000.00" },
    accrued: "205529.00", payable: "205529.00", eligible: true, eligibleFrom: "2026-07-12", perYear: "41106.00",
    projection: [{ years: 6, payable: "246635.00" }, { years: 8, payable: "328846.00" }, { years: 10, payable: "411058.00" }],
  },
  "/api/v1/me/gratuity/estimate": {
    exitDate: "2026-12-15", joiningDate: "2021-07-12", fixedTerm: false, wages: "71250.00", serviceYears: 5, serviceMonths: 5,
    yearsCounted: 5, needYears: 5, eligible: true, formula: "205529.00", payable: "205529.00", capped: false,
  },  "/api/v1/me/loans/quote": {
    kind: "advance", principal: "30000.00", months: 3, annualRateBp: 0, instalment: "10000.00", interest: "0.00", totalRepayable: "30000.00",
    sharePct: 12, startPeriod: "2026-12", endPeriod: "2027-02",
  },
  "/api/v1/payroll/loans": {
    counts: { active: 2, pending: 2 }, outstanding: "106066.00", recoveredLast: { period: "2026-11", recovered: "15000.00" },
    requests: [
      { employee: PAY_PEOPLE[0], loan: LOAN({ id: id(1795), number: "LN-2026-021", kind: "loan", status: "pending", principal: "120000.00", months: 24, instalment: "5319.00", totalRepayable: "127656.00", annualRateBp: 600, purpose: "Home repairs after the monsoon flooding in the ground floor of the family house" }) },
      { employee: PAY_PEOPLE[2], loan: LOAN({ id: id(1796), number: "LN-2026-022", status: "pending", principal: "25000.00", instalment: "8334.00", totalRepayable: "25000.00" }) },
    ],
    active: [
      { employee: PAY_PEOPLE[1], loan: LOAN({ id: id(1797), number: "LN-2026-011", kind: "loan", status: "active", principal: "100000.00", months: 12, instalment: "8607.00", totalRepayable: "103280.00", recovered: "17214.00", outstanding: "86066.00", recoveries: 2, startPeriod: "2026-10", endPeriod: "2027-09", annualRateBp: 600 }) },
      { employee: PAY_PEOPLE[0], loan: LOAN({ id: id(1798), number: "LN-2026-014", status: "active", recovered: "10000.00", outstanding: "20000.00", recoveries: 1, startPeriod: "2026-11", endPeriod: "2026-12", settleReason: "Leaving at the end of December" }) },
    ],
  },
  // Reimbursements (IMP-113): the payroll person also approves two colleagues' claims.
  "/api/v1/me/reimbursements": {
    taxYear: { start: "2026-04-01", end: "2027-03-31" },
    approver: "Priya Venkatesh",
    // IMP-166: the company has turned tax-free benefits on; bills are uploaded above Rs 500.
    rules: { billThreshold: "500.00", managerFirst: true, benefitTypesEnabled: true, version: 2, source: "Company setting" },
    types: [
      { type: CLAIM_TYPES[0], yearLimit: "19200.00", used: "12800.00", left: "6400.00" },
      { type: CLAIM_TYPES[1], yearLimit: "12000.00", used: "11000.00", left: "1000.00" },
      { type: CLAIM_TYPES[2], yearLimit: "30000.00", used: "0.00", left: "30000.00" },
      { type: CLAIM_TYPES[3], yearLimit: "6000.00", used: "2350.00", left: "3650.00" },
      { type: CLAIM_TYPES[4], yearLimit: null, used: "6840.00", left: null },
      { type: CLAIM_TYPES[5], yearLimit: null, used: "0.00", left: null },
    ],
    claims: [
      CLAIM({ bills: [CLAIM_BILL] }),
      CLAIM({ id: id(1812), number: "RC-2026-010", type: typeRef(CLAIM_TYPES[1]), expenseDate: "2026-11-10", value: "1000.00", purpose: "Broadband, October bill", project: null, status: "approved", approver: null }),
      CLAIM({ id: id(1813), number: "RC-2026-008", type: typeRef(CLAIM_TYPES[0]), expenseDate: "2026-11-02", value: "1600.00", purpose: "Fuel, three bills", project: null, status: "verified", approver: null, verifiedAt: "2026-11-20T05:30:00Z", paidPeriod: "2026-11" }),
      CLAIM({
        id: id(1814), number: "RC-2026-006", type: typeRef(CLAIM_TYPES[5]), expenseDate: "2026-10-18", value: "8900.00", purpose: "Two nights near the client office", billKept: false, status: "rejected",
        managerDecidedAt: "2026-10-20T05:30:00Z", rejectedAt: "2026-10-20T05:30:00Z", rejectReason: "Book through the travel desk for stays of more than one night.",
      }),
      CLAIM({ id: id(1815), number: "RC-2026-004", type: typeRef(CLAIM_TYPES[3]), expenseDate: "2026-10-12", value: "2350.00", purpose: "A book on data-intensive systems and an online course", project: null, status: "verified", approver: null, verifiedAt: "2026-12-05T05:30:00Z" }),
      CLAIM({ id: id(1816), number: "RC-2026-003", expenseDate: "2026-10-05", value: "740.00", purpose: "Cab booked twice by mistake", status: "withdrawn", withdrawnAt: "2026-10-06T05:30:00Z" }),
    ],
    totals: { claimed: "11790.00", claims: 4, waiting: "7840.00", waitingClaims: 2, verified: "3950.00", verifiedClaims: 2 },
  },
  "/api/v1/team/reimbursements": {
    waiting: 1,
    waitingTotal: "12400.00",
    claims: [
      {
        employee: PAY_PEOPLE[0],
        claim: CLAIM({ id: id(1821), number: "RC-2026-017", type: typeRef(CLAIM_TYPES[4]), value: "12400.00", project: null, approver: "Lakshmi Sundaram", purpose: "Flight from Coimbatore to Hyderabad for user acceptance testing" }),
        approval: { requestId: id(1831), stepId: id(1832), pending: true },
      },
      {
        employee: PAY_PEOPLE[1],
        claim: CLAIM({ id: id(1822), number: "RC-2026-015", type: typeRef(CLAIM_TYPES[5]), value: "3000.00", project: null, approver: "Lakshmi Sundaram", status: "approved", managerDecidedAt: "2026-11-26T05:30:00Z", purpose: "One night in Coimbatore" }),
        approval: { requestId: id(1833), stepId: id(1834), pending: false },
      },
    ],
  },
  "/api/v1/payroll/reimbursements": {
    toVerify: 2,
    toVerifyTotal: "9899.00",
    verified: 1,
    verifiedTotal: "15200.00",
    missingBills: 1,
    claims: [
      {
        employee: PAY_PEOPLE[0],
        claim: CLAIM({ id: id(1841), number: "RC-2026-019", type: typeRef(CLAIM_TYPES[5]), value: "8900.00", billKept: false, project: null, status: "approved", managerDecidedAt: "2026-11-27T05:30:00Z", purpose: "Two nights in Bengaluru for the customer portal workshop, booked at short notice" }),
      },
      { employee: PAY_PEOPLE[1], claim: CLAIM({ id: id(1842), number: "RC-2026-018", type: typeRef(CLAIM_TYPES[1]), value: "999.00", project: null, status: "approved", approver: null, purpose: "Postpaid mobile, November bill" }) },
      { employee: PAY_PEOPLE[2], claim: CLAIM({ id: id(1843), number: "RC-2026-016", value: "15200.00", status: "verified", managerDecidedAt: "2026-11-20T05:30:00Z", verifiedAt: "2026-11-28T05:30:00Z" }) },
      { employee: PAY_PEOPLE[1], claim: CLAIM({ id: id(1844), number: "RC-2026-012", type: typeRef(CLAIM_TYPES[0]), value: "1600.00", project: null, status: "verified", approver: null, verifiedAt: "2026-11-05T05:30:00Z", paidPeriod: "2026-11" }) },
      { employee: PAY_PEOPLE[2], claim: CLAIM({ id: id(1845), number: "RC-2026-014", value: "740.00", project: null, purpose: "Local conveyance to the client office, three days" }) },
      {
        employee: PAY_PEOPLE[0],
        claim: CLAIM({ id: id(1846), number: "RC-2026-009", type: typeRef(CLAIM_TYPES[3]), value: "4200.00", project: null, status: "rejected", approver: null, rejectedAt: "2026-11-15T05:30:00Z", rejectReason: "The invoice is for a personal subscription." }),
      },
    ],
  },
  "/api/v1/payroll/claim-types": {
    suggested: { effectiveFrom: "2026-04-01", source: "Provisional default (owner directive 2026-12-12, BR-CLM-001 and BR-APR-001 open)", missing: 4 },
    data: CLAIM_TYPES,
  },
  // UX-D-014 (D-81 (4)): the employee's issued Form 16 for 2025-26 (both parts), and payroll's list
  // of the year (the mock ignores the taxYear query).
  // UX-D-021 (D-78 (4)): voluntary PF, off; and payroll's one request waiting.
  "/api/v1/me/vpf": {
    percent: 0, since: null, taxYear: 2026, changedThisYear: false, pending: null, wagesMonthly: "50000.00", pfMember: true, pfOption: "none", history: [],
  },
  "/api/v1/payroll/vpf": {
    data: [
      {
        employee: { id: id(1964), code: "ATS-000031", name: "Venkataraghavan Subramaniam Iyer-Rajagopalachari" },
        election: { id: id(1965), percent: 15, status: "pending", requestedAt: "2026-12-20T05:30:00Z", decidedAt: null, decisionReason: null, startPeriod: null },
        current: 0,
      },
      {
        employee: { id: id(1966), code: "ATS-000012", name: "Meera Krishnan" },
        election: { id: id(1967), percent: 10, status: "approved", requestedAt: "2026-11-02T05:30:00Z", decidedAt: "2026-11-03T05:30:00Z", decisionReason: null, startPeriod: "2026-11" },
        current: 10,
      },
    ],
  },
  "/api/v1/me/tax-certificates": {
    data: ["A", "B"].map((part, i) => ({
      id: id(1790 + i), taxYear: 2025, form: "form16", part, issuedAt: "2026-06-10T05:31:00Z",
      file: { id: id(1792 + i), purpose: "tax_certificate", originalName: `ABCDE1234F_Part${part}_2025-26.pdf`, contentType: "application/pdf", sizeBytes: 88211, status: "ready", createdAt: "2026-06-10T05:30:00Z" },
    })),
  },
  "/api/v1/payroll/tax-certificates": {
    taxYear: 2025,
    form: "form16",
    parts: ["A", "B"],
    data: [
      { employee: { id: id(5), code: "ATS-000001", name: "Asha Rao" }, certificates: [
        { id: id(1790), taxYear: 2025, form: "form16", part: "A", issuedAt: "2026-06-10T05:31:00Z",
          file: { id: id(1792), purpose: "tax_certificate", originalName: "ABCDE1234F_PartA_2025-26.pdf", contentType: "application/pdf", sizeBytes: 88211, status: "ready", createdAt: "2026-06-10T05:30:00Z" } },
      ] },
      { employee: { id: id(6), code: "ATS-000002", name: "Bala Iyer" }, certificates: [] },
    ],
  },
  // UX-D-014: the employee's salary revisions (the Salary tab and the overview's annual CTC).
  "/api/v1/me/salary": {
    data: [
      { id: id(1795), effectiveFrom: "2026-04-01", annualCtc: "1260000.00", monthlyCtc: "105000.00", ctcBasis: "ctc", monthlyGross: "98333.00",
        employerPf: "1800.00", employerEsi: "0.00", gratuity: "4867.00", rounding: "0.00", structure: { id: id(1796), name: "Standard monthly" },
        reason: "Annual increment", createdAt: "2026-03-20T09:00:00Z",
        lines: [
          { componentId: id(1797), code: "BASIC", name: "Basic", monthly: "49167.00" },
          { componentId: id(1798), code: "HRA", name: "House rent allowance", monthly: "24583.00" },
          { componentId: id(1799), code: "SPECIAL", name: "Special allowance", monthly: "24583.00" },
        ] },
      { id: id(1794), effectiveFrom: "2025-04-01", annualCtc: "1080000.00", monthlyCtc: "90000.00", ctcBasis: "ctc", monthlyGross: "84300.00",
        employerPf: "1800.00", employerEsi: "0.00", gratuity: "3900.00", rounding: "0.00", structure: { id: id(1796), name: "Standard monthly" },
        reason: "Joining", createdAt: "2025-03-20T09:00:00Z",
        lines: [{ componentId: id(1797), code: "BASIC", name: "Basic", monthly: "42150.00" }, { componentId: id(1799), code: "SPECIAL", name: "Special allowance", monthly: "42150.00" }] },
    ],
  },
  "/api/v1/me/payslips": {
    data: ["2026-11", "2026-10", "2026-09", "2026-08", "2026-07", "2026-06", "2026-05", "2026-04"].map((period, i) => ({
      lineId: id(1740 + i),
      kind: "regular",
      label: null,
      period,
      payDate: `${period}-${period === "2026-09" || period === "2026-06" || period === "2026-04" ? "30" : "28"}`,
      gross: i === 1 ? "123333.00" : "98333.00",
      deductions: "8200.00",
      net: i === 1 ? "115133.00" : "90133.00",
      tds: "6000.00",
      held: false,
    })),
  },
  [`/api/v1/me/payslips/${id(1740)}`]: {
    lineId: id(1740),
    kind: "regular",
    label: null,
    period: "2026-11",
    payDate: "2026-11-28",
    employee: { id: "01937000-0000-7000-8000-0000000d0102", code: "ATS-000102", name: "Divya Natarajan" },
    pan: "•••••3412K",
    branch: "Chennai Head Office and Delivery Centre",
    // UX-D-003, UX-D-005: the position in the month, joining, the masked UAN and account, the words.
    designation: "Senior Software Engineer",
    department: "Platform Engineering",
    joiningDate: "2021-07-12",
    uan: "•••• •••• 7781",
    bankAccount: "••••4417",
    periodDays: 30,
    paidDays: 28.5,
    lopDays: 1.5,
    gross: "98333.00",
    deductions: "8200.00",
    net: "90133.00",
    netInWords: "Rupees Ninety thousand one hundred thirty-three only",
    tds: "6000.00",
    held: false,
    yearToDate: { gross: "811664.00", deductions: "65600.00", tds: "48000.00" },
    taxable: "98333.00",
    projectedTaxable: "1180000.00", loanPerquisite: "0.00",
    items: [
      { componentId: id(1750), code: "BASIC", name: "Basic", kind: "earning", value: "39333.00" },
      { componentId: id(1751), code: "HRA", name: "House rent allowance", kind: "earning", value: "19667.00" },
      { componentId: id(1752), code: "SPECIAL", name: "Special allowance", kind: "earning", value: "39333.00" },
      { componentId: null, code: "EPF", name: "Employee provident fund", kind: "deduction", value: "1800.00" },
      { componentId: null, code: "PT", name: "Professional tax", kind: "deduction", value: "200.00" },
      { componentId: null, code: "TDS", name: "Income tax (TDS)", kind: "deduction", value: "6000.00" },
      { componentId: id(1753), code: "CANTEEN", name: "Canteen", kind: "deduction", value: "200.00" },
    ],
    employer: { epf: "550.00", eps: "1250.00", edli: "75.00", esi: "0.00", lwf: "0.00" },
    // IMP-175: the legal details as of the run's approval; TAN, ESI and PT not entered yet (Not set).
    issuer: {
      legalName: "Fictional Example Technologies Private Limited",
      registeredAddress: "No. 1, Example Road, Indiranagar\nBengaluru 560038, Karnataka",
      pan: "AAACF1234E",
      tan: null,
      gstin: "29AAACF1234E1Z3",
      epfEstablishmentCode: "KNBNG0012345000",
      esiEmployerCode: null,
      ptRegistration: null,
      lwfRegistration: null,
      shopsActRegistration: null,
    },
  },
  // IMP-175: the company's legal details (e2e/legal-details.spec.ts). Fictional values only.
  "/api/v1/organization/legal-details": {
    legalName: "Fictional Example Technologies Private Limited",
    registeredAddress: "No. 1, Example Road, Indiranagar\nBengaluru 560038, Karnataka",
    pan: "AAACF1234E",
    tan: null,
    gstin: "29AAACF1234E1Z3",
    epfEstablishmentCode: "KNBNG0012345000",
    esiEmployerCode: null,
    ptRegistration: null,
    lwfRegistration: null,
    shopsActRegistration: null,
    signatoryName: "Meenakshi Sundaram Ramachandran Venkataraghavan",
    signatoryDesignation: "Director",
    // Z-27e: no letterhead images yet.
    logoFileId: null,
    signatureFileId: null,
    detailsVersion: 2,
    source: "Owner decision 2026-12-16 (item 28): entered by the org admin; formats checked only, not verified (BR-ORG-002)",
    effectiveFrom: "2026-12-16",
    canChange: true,
    version: '"2"',
    // Z-28b: one branch, without its own registrations.
    branchRegistrations: [{ branchId: "00000000-0000-7000-8000-0000000000a2", branchCode: "HQ", branchName: "Head office", ptRegistration: null, lwfRegistration: null, shopsActRegistration: null }],
    // Z-28a2: the registration formats in force (the defaults).
    formats: { epf: "^[A-Z]{5}[0-9]{10}$", esi: "^[0-9]{17}$", pt: "^[A-Z0-9][A-Z0-9/-]{2,29}$", lwf: "^[A-Z0-9][A-Z0-9/-]{2,29}$", shops: "^[A-Z0-9][A-Z0-9/-]{2,29}$" },
  },
  // Assets (S13).
  "/api/v1/me/assets": {
    data: [
      {
        custodyId: id(1611),
        asset: ASSETS[0],
        assignedOn: "2026-01-05",
        conditionOut: "new",
        acknowledgedAt: null,
        dueOn: "2026-12-31",
      },
      {
        custodyId: id(1613),
        asset: ASSETS[2],
        assignedOn: "2025-04-15",
        conditionOut: "new",
        acknowledgedAt: "2025-04-15T05:00:00Z",
        dueOn: null,
      },
    ],
  },
  "/api/v1/me/asset-requests": {
    data: ASSET_REQUESTS.filter((r) => r.employee === AS_HOLDER),
    page: { limit: 25, nextCursor: null },
    sla: { repairDays: 3, replacementDays: 5 },
  },
  "/api/v1/assets": { data: ASSETS, page: { limit: 25, nextCursor: null } },
  [`/api/v1/assets/${id(1601)}`]: {
    ...ASSETS[0],
    custody: AS_CUSTODY,
    // UX-E-110 (D-78 (5)): the holder's open exit, with a recovery in force for this device.
    holderExit: { id: "01937000-0000-7000-8000-0000000f1201", recovery: true },
    // Z-37c (D-27 (7)): the maintenance log, one long entry.
    maintenance: [
      { id: id(1631), performedOn: "2026-11-02", kind: "repair", description: "Keyboard replaced after a spill; the palm rest and trackpad cable were reseated and the battery health checked at 91 per cent", vendor: "Lenovo authorised service centre, Guindy", cost: "2450.00" },
      { id: id(1632), performedOn: "2026-06-15", kind: "service", description: "Fan cleaned", vendor: null, cost: null },
    ],
  },
  // Z-37c (D-27 (8)): devices due, one overdue.
  "/api/v1/asset-due-dates": {
    data: [
      { ...ASSETS[0], warrantyEnd: "2026-12-01" },
      { ...ASSETS[1], refreshOn: "2027-02-15" },
    ],
    withinDays: 90,
  },
  "/api/v1/asset-requests": {
    data: ASSET_REQUESTS,
    page: { limit: 25, nextCursor: null },
    // UX-E-119, 121: the counts beside the list, by stage and by kind. This mock lists every
    // request whatever the stage asked, so the kinds are counted over all of them.
    statusCounts: Object.fromEntries(["submitted", "approved", "rejected", "with_vendor", "ready", "closed", "cancelled"].map((s) => [s, ASSET_REQUESTS.filter((r) => r.status === s).length])),
    kindCounts: Object.fromEntries(["new_item", "repair", "replacement", "return"].map((k) => [k, ASSET_REQUESTS.filter((r) => r.kind === k).length])),
    sla: { repairDays: 3, replacementDays: 5 },
  },
  // UX-E-100, 101, 105, 107: the inventory's figures, counted from the devices above; the two
  // licences are those of /api/v1/licences below.
  "/api/v1/asset-summary": (() => {
    const today = new Date().toISOString().slice(0, 10);
    const soon = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
    const live = ASSETS.filter((a) => a.status !== "retired" && a.warrantyEnd);
    return {
      total: ASSETS.length,
      byStatus: Object.fromEntries(["in_stock", "assigned", "in_repair", "retired"].map((s) => [s, ASSETS.filter((a) => a.status === s).length])),
      // UX-E-109 (D-79): by category, and in stock by category.
      byCategory: Object.fromEntries(["laptop", "desktop", "monitor", "phone", "tablet", "accessory", "other"].map((c) => [c, ASSETS.filter((a) => a.category === c).length])),
      inStockByCategory: Object.fromEntries(
        ["laptop", "desktop", "monitor", "phone", "tablet", "accessory", "other"].map((c) => [c, ASSETS.filter((a) => a.category === c && a.status === "in_stock").length]),
      ),
      withinDays: 90,
      warrantyEndingSoon: live.filter((a) => a.warrantyEnd >= today && a.warrantyEnd <= soon).length,
      warrantyEnded: live.filter((a) => a.warrantyEnd < today).length,
      licences: 2,
    };
  })(),
  // IMP-169: Assets › Accessories (e2e/accessories.spec.ts): counted stock, one low and one out,
  // a long name for the layout, who holds the mouse (one return lost with a note), the owner's
  // categories (Charger hidden) and what the employee holds.
  "/api/v1/accessories": {
    lowStockLevel: 2,
    data: [
      { id: ACC_ITEM, name: "Logitech M185", category: { id: ACC_MOUSE, name: "Mouse" }, inStock: 2, issued: 3, lowStock: true, notes: null, version: '"7"' },
      { id: "0198b000-0000-7000-8000-00000000f002", name: "Jabra Evolve2 30 SE USB-C stereo headset with noise-cancelling microphone", category: { id: ACC_HEADSET, name: "Headset" }, inStock: 14, issued: 1286, lowStock: false, notes: null, version: '"3"' },
      { id: "0198b000-0000-7000-8000-00000000f003", name: "Ambrane 20W USB-C charger", category: { id: ACC_CHARGER, name: "Charger" }, inStock: 0, issued: 6, lowStock: true, notes: null, version: '"2"' },
    ],
  },
  [`/api/v1/accessories/${ACC_ITEM}`]: {
    id: ACC_ITEM, name: "Logitech M185", category: { id: ACC_MOUSE, name: "Mouse" }, inStock: 2, issued: 3, lowStock: true,
    notes: "Bought in a box of 20, November 2026", version: '"7"',
    assignments: [
      { id: "0198b000-0000-7000-8000-00000000f101", employee: { id: id(5), employeeCode: "ATS-000005", displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan" },
        // Z-37e: one of three came back early; two are still held.
        quantity: 3, held: 2, issuedOn: "2026-12-01", issuedBy: "Karthik Raman", returnedOn: null, outcome: null, note: null, returnedBy: null,
        partReturns: [{ quantity: 1, returnedOn: "2026-12-08", outcome: "returned", note: null, returnedBy: "Karthik Raman" }] },
      { id: "0198b000-0000-7000-8000-00000000f102", employee: { id: id(6), employeeCode: "ATS-000006", displayName: "Asha Rao" },
        quantity: 1, held: 1, issuedOn: "2026-11-10", issuedBy: "Karthik Raman", returnedOn: null, outcome: null, note: null, returnedBy: null, partReturns: [] },
      { id: "0198b000-0000-7000-8000-00000000f103", employee: { id: id(6), employeeCode: "ATS-000006", displayName: "Asha Rao" },
        quantity: 1, held: 0, issuedOn: "2026-10-02", issuedBy: "Karthik Raman", returnedOn: "2026-11-09", outcome: "lost",
        note: "Left in a cab after the client visit; HR to decide case by case", returnedBy: "Karthik Raman", partReturns: [] },
    ],
  },
  "/api/v1/me/accessories": {
    data: [
      { assignmentId: "0198b000-0000-7000-8000-00000000f102", item: { id: ACC_ITEM, name: "Logitech M185", category: "Mouse" }, quantity: 1, issuedOn: "2026-11-10" },
    ],
  },
  // Z-37b (D-27 (6)): software licences, one expiring within the warning days, one full.
  "/api/v1/licences": {
    data: [
      { id: id(1701), name: "Adobe Acrobat Pro for teams with a long edition name", publisher: "Adobe", seats: 10, seatsUsed: 4, expiresOn: "2026-12-30", branch: { id: id(2), name: "Head office" }, notes: null, updatedAt: "2026-12-01T05:30:00Z" },
      { id: id(1702), name: "Microsoft 365 Business", publisher: "Microsoft", seats: 5, seatsUsed: 5, expiresOn: null, branch: null, notes: null, updatedAt: "2026-12-01T05:30:00Z" },
    ],
    warningDays: 30,
  },
  [`/api/v1/licences/${id(1701)}`]: {
    id: id(1701), name: "Adobe Acrobat Pro for teams with a long edition name", publisher: "Adobe", seats: 10, seatsUsed: 1, expiresOn: "2026-12-30", branch: { id: id(2), name: "Head office" }, notes: "Renew through the reseller.", updatedAt: "2026-12-01T05:30:00Z",
    seatList: [
      { id: id(1711), employee: { id: id(1), employeeCode: "ATS-000001", displayName: "Asha A" }, assignedOn: "2026-12-01", releasedOn: null },
      { id: id(1712), employee: { id: id(3), employeeCode: "ATS-000003", displayName: "Arjun S" }, assignedOn: "2026-06-01", releasedOn: "2026-11-30" },
    ],
  },
  "/api/v1/me/licences": {
    data: [
      { seatId: id(1711), licence: { id: id(1701), name: "Adobe Acrobat Pro for teams with a long edition name", publisher: "Adobe", expiresOn: "2026-12-30" }, assignedOn: "2026-12-01" },
    ],
  },
  "/api/v1/accessory-settings": {
    lowStockLevel: 2,
    licenceWarningDays: 30,
    repairSlaDays: 3,
    replacementSlaDays: 5,
    categories: [
      { id: ACC_MOUSE, name: "Mouse", active: true, items: 1 },
      { id: ACC_HEADSET, name: "Headset", active: true, items: 1 },
      { id: ACC_CHARGER, name: "Charger", active: false, items: 1 },
    ],
    source: "Owner decision 2026-12-16 (item 16): accessories as countable stock; provisional default (BR-AST-001)",
    version: '"1"',
  },  // Timesheets (S12): the week itself is answered by pattern below.
  "/api/v1/me/timesheets": {
    data: TS_WEEKS.slice(0, 3),
    page: { limit: 6, nextCursor: null },
  },
  // UX-C-019: the review's last 6 weeks and median turnaround (fictional).
  "/api/v1/timesheets/review-summary": {
    weeks: [
      { weekStart: "2026-10-26", approvedHours: 212 },
      { weekStart: "2026-11-02", approvedHours: 230 },
      { weekStart: "2026-11-09", approvedHours: 224 },
      { weekStart: "2026-11-16", approvedHours: 238 },
      { weekStart: "2026-11-23", approvedHours: 226 },
      { weekStart: "2026-11-30", approvedHours: 231 },
    ],
    approvedWeeks: 31,
    medianTurnaroundHours: 28.8,
  },
  "/api/v1/timesheets": {
    data: TS_WEEKS,
    page: { limit: 25, nextCursor: null },
  },
  [`/api/v1/timesheets/${id(1530)}`]: {
    ...tsWeek("2026-11-30"),
    status: "submitted",
    decisionComment: null,
  },
  // IMP-161: the approved week its approver may reopen (e2e/timesheet-rules.spec.ts).
  [`/api/v1/timesheets/${id(1542)}`]: {
    ...tsWeek("2026-11-23"),
    id: id(1542),
    status: "approved",
    decisionComment: null,
    canReopen: true,
    reopened: {
      at: "2026-11-30T05:00:00Z",
      by: "Karthik Raman Subramanian Iyer",
      reason: "Wednesday's hours belonged to the Claims Portal pre-authorisation work, not the store systems project",
    },
  },
  // IMP-165: Payroll › Settings › Loans and advances (e2e/loan-settings.spec.ts), the owner's
  // defaults: advances only, personal loans off with their values kept.
  // IMP-167: Payroll › Settings › Reimbursements (e2e/claim-settings.spec.ts), the owner's defaults:
  // a bill upload above Rs 500, every claim to the manager first, tax-free benefits off.
  "/api/v1/claim-settings": {
    billThreshold: "500.00",
    managerFirst: true,
    benefitTypesEnabled: false,
    source: "Owner decision 2026-12-16 (item 13); provisional default (BR-CLM-001)",
    effectiveFrom: null,
    changesApplyFrom: "2026-12-17",
    version: '"1"',
  },
  // Z-20 (D-10): Payroll › Settings › Statutory rules (e2e/statutory-rules.spec.ts): the owner-approved
  // defaults as migration 00122 seeds them, none confirmed yet; the payroll settings holder may add versions.
  "/api/v1/payroll/statutory-rules": {"data":[{"family":"filing_due","locked":false,"versions":[{"effectiveFrom":"2020-01-01","rule":{"pfDays":15,"esiDays":15,"lwfDays":{"KA":15,"MH":15,"TN":31,"TS":31},"statementDue":["07-31","10-31","01-31","05-31"],"tdsDepositDay":7,"tdsMarchDepositDay":30},"source":{"ref":"Provisional default (Z-28e; owner decisions D-10, D-15; STATUTORY_RESEARCH_2026-12-21_FILING_DUE.md)","tag":"C","alternative":"PF's month is argued to be the month wages are paid, not earned; Form 138's Q2 to Q4 dates are from a secondary source"},"origin":"default","ruleSha":"7c0d4b1e0f2a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4","confirmation":null}]},{"family":"bonus","locked":false,"versions":[{"effectiveFrom":"2025-11-21","rule":{"maxPercent":"20.00","minPercent":"8.33","calculationFloor":"7000.00","eligibleWageLimit":"21000.00"},"source":{"ref":"Code on Wages ss.26, 31; S.O. 4710(E) and 4711(E), 25 Aug 2026 (central sphere; secondary)","tag":"S","alternative":null},"origin":"default","ruleSha":"40c5fac4139555d75f3b63bbec2310ee06aec5fe3380513ec5be1abf16579644","confirmation":null}]},{"family":"esi","locked":false,"versions":[{"effectiveFrom":"2025-11-21","rule":{"ceiling":"21000.00","disabledCeiling":"25000.00","employeePercent":"0.75","employerPercent":"3.25","lowDailyWage":"176.00"},"source":{"ref":"ESI rates from 1 Jul 2019; ceiling 21,000 (25,000 for persons with disability), re-notified under the Code (S.O. 6339(E), read on an unofficial host); contributions on actual wages, each share rounded up to the rupee (SS (Central) Rules 2026 r.19(1)); covered to the contribution period's end after a rise above the ceiling (S.O. 2351(E), 8 May 2026); no employee share at an average daily wage up to 176 (S.O. 6338(E) citing the 1950 Rules r.52, G.S.R. 638(E) of 2019; Z-21)","tag":"C","alternative":"the rule S.O. 6338(E) cites for the low daily wage was not readable in its text; rule 52 and 176 come from secondary sources"},"origin":"default","ruleSha":"a61d0b852b9ec1e63ed8e5466023542fab336bf075489e38cd643617f7e8e333","confirmation":null}]},{"family":"gratuity","locked":false,"versions":[{"effectiveFrom":"2025-11-21","rule":{"ceiling":"2000000.00","divisor":26,"minYears":5,"taxFreeCap":"2000000.00","daysPerYear":15,"fixedTermMinYears":1},"source":{"ref":"Code on Social Security 2020 s.53(1)-(3), in force 21 Nov 2025 (S.O. 5319(E)); fixed-term one year: Social Security (Central) Rules 2026 r.33(1)(a), G.S.R. 344(E); ceiling 20 lakh: S.O. 1420(E) of 29 Mar 2018 carried over by s.164(2)(a), gazette original not read; tax-free 20 lakh (old s.10(10)(iii))","tag":"S","alternative":null},"origin":"default","ruleSha":"d164264b403cd9a4078d823cc70213dfea299e4a4170e44d1d4350a948860e69","confirmation":null}]},{"family":"lwf:KA","locked":false,"versions":[{"effectiveFrom":"2025-01-10","rule":{"months":[12],"employee":"50.00","employer":"100.00"},"source":{"ref":"Karnataka LWF (Amendment) Act 2024, Gazette 10 Jan 2025 (secondary)","tag":"S","alternative":null},"origin":"default","ruleSha":"925e85ae580b7952748d3c951920f320c9e01ce8a803bf9945446604baf28eb6","confirmation":null}]},{"family":"lwf:MH","locked":false,"versions":[{"effectiveFrom":"2025-01-01","rule":{"months":[6,12],"employee":"25.00","employer":"75.00"},"source":{"ref":"Maharashtra LWF, half-yearly (secondary)","tag":"S","alternative":null},"origin":"default","ruleSha":"a80a8553da29273441dacb13859583b901e7bbc28d5e99b54962f3d3fdcb2c64","confirmation":null}]},{"family":"lwf:TN","locked":false,"versions":[{"effectiveFrom":"2022-12-02","rule":{"months":[12],"employee":"20.00","employer":"40.00"},"source":{"ref":"TN LWF (Amendment) Act 2021, G.O.(Ms) No. 161 (secondary)","tag":"C","alternative":"labour.tn.gov.in shows employee 10, employer 20 (G.O. Ms. No. 16, 2015)"},"origin":"default","ruleSha":"1b2e7231fe0baaf8a3f487fcab6736731a5e880395973ddb20f99f0b3a13f1c4","confirmation":null}]},{"family":"lwf:TS","locked":false,"versions":[{"effectiveFrom":"2025-01-01","rule":{"months":[12],"employee":"2.00","employer":"5.00"},"source":{"ref":"Telangana LWF (secondary)","tag":"S","alternative":null},"origin":"default","ruleSha":"cc12ed8e99690ee9ed4243e90ffd06be554161ac0a697988f316b522865384d5","confirmation":null}]},{"family":"no_pan","locked":false,"versions":[{"effectiveFrom":"2026-04-01","rule":{"percent":"20.00"},"source":{"ref":"Income-tax Act 2025 s.397(2)(b)(i), read: the highest of the rate in the provision, the rates in force and 20%; Rule 162(3)(c), read: the same while a PAN is inoperative. Nil below the taxable limit and no cess at 20% come only from CBDT Circular 08/2013 para 4.8.1 under the 1961 Act, not re-issued under the 2025 Act (none found)","tag":"C","alternative":"s.397(2) has no salary carve-out: without a current circular, 20% could apply below the taxable limit"},"origin":"default","ruleSha":"748424a996489742b0e4d51bb8994f58e08195dd5f136c566b2d907fd68ecd39","confirmation":null}]},{"family":"pf","locked":false,"versions":[{"effectiveFrom":"2025-11-21","rule":{"ceiling":"15000.00","epsPercent":"8.33","edliPercent":"0.50","adminMinimum":"500.00","adminPercent":"0.50","govtEpsCeiling":"15000.00","employeePercent":"12.00","employerPercent":"12.00","higherPensionExtraPercent":"1.16","deferredPensionAge":60},"source":{"ref":"Code on Social Security, 2020 in force (PIB factsheet 22 Nov 2025); ceiling 15,000 and rates unchanged (secondary); an EPS-1995 higher-pension member's employer EPS 9.49% above 15,000 and deferral to 60 (EPS 1995, not read; Z-21c)","tag":"S","alternative":null},"origin":"default","ruleSha":"fec705dfa929843f0c94d5129bc9267c07d753db0c353f26a53f7756b493cdc5","confirmation":null},{"effectiveFrom":"2026-09-17","rule":{"ceiling":"25000.00","epsPercent":"8.33","edliPercent":"0.50","adminMinimum":"500.00","adminPercent":"0.50","govtEpsCeiling":"15000.00","employeePercent":"12.00","employerPercent":"12.00","higherPensionExtraPercent":"1.16","deferredPensionAge":60},"source":{"ref":"S.O. 5109(E), Gazette 17 Sep 2026 (read official 2026-12-16): wage ceiling 25,000 for EPF, EPS and EDLI; September 2026 split by calendar days (EPFO FAQ Q7); EPS 8.33% rounded to the rupee (EPS 2026 para 4(3)); Central Government 1.16% on 15,000 (G.S.R. 890(E)); an EPS-1995 higher-pension member's employer EPS 9.49% on wages above 15,000 (EPS 2026 para 4(2) second proviso, G.S.R. 527(E), read); a member who defers the pension contributes to 60 (para 12(9)); EPF on higher wages by joint option (EPF Scheme 2026 para 9(4), G.S.R. 525(E), read); provisional, CA to confirm","tag":"C","alternative":"EPS 2026 para 4(2)'s 9.49% may be read as on the whole wage of a higher-pension member, not 8.33% up to 15,000 and 9.49% above it"},"origin":"default","ruleSha":"fa9825cf3088e2750340c12f99dec3b84071fa254089e9367f104a75077565f4","confirmation":null}]},{"family":"pt:GJ","locked":false,"versions":[{"effectiveFrom":"2022-04-01","rule":{"bands":[{"tax":"200.00","above":"12000.00"}],"exempt":[],"exemptAge":0,"halfYearly":false},"source":{"ref":"Gujarat Commercial Tax rate schedule (commercialtax.gujarat.gov.in, read 2026-12-14)","tag":"P","alternative":null},"origin":"default","ruleSha":"c344ef8509a13e3d0dc7f87091476ebdc9729661a6f3d46f62fd8ce7d9eb7742","confirmation":null}]},{"family":"pt:KA","locked":false,"versions":[{"effectiveFrom":"2025-04-01","rule":{"bands":[{"tax":"200.00","above":"24999.99","february":"300.00"}],"exempt":[],"exemptAge":65,"halfYearly":false},"source":{"ref":"Karnataka Act No. 33 of 2025","tag":"C","alternative":"threshold given as below 25,000 or up to 24,999; equal for whole rupees"},"origin":"default","ruleSha":"5dc308428582404404c4a6dca56f4cf82ca0cbeb5a5a0227dce6404d9f3bbfdf","confirmation":null}]},{"family":"pt:MH","locked":false,"versions":[{"effectiveFrom":"2023-04-01","rule":{"bands":[{"tax":"175.00","above":"7500.00"},{"tax":"200.00","above":"10000.00","february":"300.00"}],"women":[{"tax":"200.00","above":"25000.00","february":"300.00"}],"exempt":["armed_forces","disability","disability_guardian"],"exemptAge":65,"halfYearly":false},"source":{"ref":"MahaGST rate schedule, Profession Tax Act 1975","tag":"P","alternative":null},"origin":"default","ruleSha":"752da5e4be67d318a0d9a9eb251d03c1ad88dc05a64ffc9e329eb6779aceac6a","confirmation":null}]},{"family":"pt:TN-CHENNAI","locked":false,"versions":[{"effectiveFrom":"2024-10-01","rule":{"bands":[{"tax":"180.00","above":"21000.00"},{"tax":"425.00","above":"30000.00"},{"tax":"930.00","above":"45000.00"},{"tax":"1025.00","above":"60000.00"},{"tax":"1250.00","above":"75000.00"}],"exempt":[],"exemptAge":0,"halfYearly":true},"source":{"ref":"Greater Chennai Corporation revenue department page, half-year II/2024-25 table (chennaicorporation.gov.in, read 2026-12-14)","tag":"P","alternative":null},"origin":"default","ruleSha":"32b63ebdc5a16cc4ed80ca6190f782d17c7212055caeea83b2385e5d16175e5c","confirmation":null}]},{"family":"pt:TS","locked":false,"versions":[{"effectiveFrom":"2025-04-01","rule":{"bands":[{"tax":"150.00","above":"15000.00"},{"tax":"200.00","above":"20000.00"}],"exempt":["disability"],"exemptAge":0,"halfYearly":false},"source":{"ref":"Telangana Tax on Professions Act, First Schedule (tgct.gov.in, read 2026-12-14; no date of effect shown)","tag":"P","alternative":null},"origin":"default","ruleSha":"cd2503af6dd8e633fb597c1a61a8f0f46c5e5a66f2993b5f3864e66a3133cfdb","confirmation":null}]},{"family":"pt:WB","locked":false,"versions":[{"effectiveFrom":"2026-10-01","rule":{"bands":[{"tax":"100.00","above":"20000.00"},{"tax":"140.00","above":"30000.00"},{"tax":"170.00","above":"50000.00"},{"tax":"208.00","above":"100000.00"}],"exempt":[],"exemptAge":0,"halfYearly":false},"source":{"ref":"WB Finance Act 2026 s.3(2A) (Gazette, read); Schedule Part A Sl. 1 read on wbxpress, notification 1407-F.T. of 18 Aug 2026","tag":"C","alternative":"the notification is also cited as 1607-F.T. of 16 Sep 2026; the Schedule was not read on an official host"},"origin":"default","ruleSha":"ae25058929fed81d31ab3286542344ec867c2f938b03acd61d306cacbd20b1a3","confirmation":null}]},{"family":"tax","locked":false,"versions":[{"effectiveFrom":"2026-04-01","rule":{"new":{"slabs":[{"above":"0.00","percent":"0.00"},{"above":"400000.00","percent":"5.00"},{"above":"800000.00","percent":"10.00"},{"above":"1200000.00","percent":"15.00"},{"above":"1600000.00","percent":"20.00"},{"above":"2000000.00","percent":"25.00"},{"above":"2400000.00","percent":"30.00"}],"rebateMax":"60000.00","rebateLimit":"1200000.00","rebateMarginal":true,"allowsDeductions":false,"standardDeduction":"75000.00","surchargeCapPercent":"25.00","allowsProfessionalTax":false},"old":{"slabs":[{"above":"0.00","percent":"0.00"},{"above":"250000.00","percent":"5.00"},{"above":"500000.00","percent":"20.00"},{"above":"1000000.00","percent":"30.00"}],"rebateMax":"12500.00","rebateLimit":"500000.00","seniorSlabs":[{"above":"0.00","percent":"0.00"},{"above":"300000.00","percent":"5.00"},{"above":"500000.00","percent":"20.00"},{"above":"1000000.00","percent":"30.00"}],"rebateMarginal":false,"allowsDeductions":true,"superSeniorSlabs":[{"above":"0.00","percent":"0.00"},{"above":"500000.00","percent":"20.00"},{"above":"1000000.00","percent":"30.00"}],"standardDeduction":"50000.00","surchargeCapPercent":"0.00","allowsProfessionalTax":true},"cap80c":"150000.00","surcharge":[{"above":"5000000.00","percent":"10.00"},{"above":"10000000.00","percent":"15.00"},{"above":"20000000.00","percent":"25.00"},{"above":"50000000.00","percent":"37.00"}],"cap80dSelf":"25000.00","capHomeLoan":"200000.00","cessPercent":"4.00","cap80dSenior":"50000.00","cap80dd":"75000.00","cap80ddSevere":"125000.00","cap80ddb":"40000.00","cap80ddbSenior":"100000.00","cap80gPercent":"10.00","capNps":"50000.00","capSavingsInterest":"10000.00","capSeniorInterest":"50000.00","landlordPanAbove":"100000.00"},"source":{"ref":"Income-tax Act 2025 (s.392 TDS, s.202 new regime); Finance Bill 2026 First Schedule (cess, surcharge, old slabs); new-regime slabs, standard deduction and rebate (secondary); old-regime deductions ss.124(3), 126-129, 133, 153 read on incometaxindia.gov.in 2026-12-20 (Z-21; the site's text may predate Finance Act 2026)","tag":"S","alternative":null},"origin":"default","ruleSha":"df975bba23228894543a5898fcfbb14a8fc610382ba7dacf7d75551611c25219","confirmation":null}]}],"formats":[{"key":"epfo_ecr_2_0","name":"EPFO ECR 2.0, regular return, member lines","source":"EPFO, Introduction: Electronic Challan cum Return Version II (epfindia.gov.in)","tag":"C","provisional":true,"confirmation":null,"unverified":["the #~# separator and no header line (official file-structure PDF not reachable)","how a member with no EPF wages in the month is shown"]},{"key":"esic_mc_upload_v1","name":"ESIC monthly contribution upload: the template's six columns","source":"The six columns of the ESIC monthly contribution template as given by secondary sources","tag":"S","provisional":true,"confirmation":null,"unverified":["the template itself and its guidance sheet (no official copy read)","the portal takes an Excel (.xls) file: copy the rows into its template"]},{"key":"esic_monthly_v1","name":"ESI contribution register (not an upload file)","source":"This product's register for checking: the upload's columns with the employee code and each contribution added","tag":"S","provisional":true,"confirmation":null,"unverified":["the contributions are the run's, rounded up to the rupee; the portal's own may differ"]},{"key":"ka_pt_monthly_v1","name":"Professional tax monthly register with the statement's totals","source":"Karnataka Tax on Professions, Trades, Callings and Employments Act 1976, s.6A (secondary text)","tag":"S","provisional":true,"confirmation":null,"unverified":["the prescribed statement form (Karnataka PT Rules not reachable)"]},{"key":"form130_bc_draft_v1","name":"Form No. 130 Parts B and C, draft computation","source":"Income-tax Rules 2026, rule 215; owner decision 2026-12-16 F5","tag":"S","provisional":true,"confirmation":null,"unverified":["the layout of Form No. 130 as the portal generates it"]}],"closedThrough":"2026-11-30","canEdit":true,"canConfirm":false},
  // IMP-179: Payroll › Settings › Statutory outputs (e2e/statutory-filings.spec.ts), the owner's default
  // (NCP half days rounded up) and every format with its source and what is not verified; IMP-191 adds the
  // EPS age limit and new-member cutoff and the PT statement period (provisional defaults); IMP-187 the PF
  // wage ceiling and its date (S.O. 5109(E), provisional).
  // Z-28e (KL-157): the filing tracker's tax year, one filing recorded (fictional challan and BSR code).
  "/api/v1/payroll/filings": {
    taxYear: "2026-27",
    provisional: true,
    source: "Provisional default (Z-28e): TDS by the 7th, Form 138 by 31 July, 31 October, 31 January and 31 May, PF and ESI within 15 days",
    filings: [
      { kind: "tds_deposit", period: "2026-10", name: "TDS deposit (salary)", periodLabel: "October 2026", authority: "Income Tax", dueDate: "2026-11-07", deducted: "23812.00",
        record: { filedOn: "2026-11-06", reference: "00012", bsrCode: "0510308", paid: "23812.00", note: null, recordedBy: "Payroll person", recordedAt: "2026-11-06T10:00:00Z" } },
      { kind: "pf", period: "2026-11", name: "PF (ECR and payment)", periodLabel: "November 2026", authority: "EPFO", dueDate: "2026-12-15", deducted: "7200.00", record: null },
      { kind: "tds_deposit", period: "2026-11", name: "TDS deposit (salary)", periodLabel: "November 2026", authority: "Income Tax", dueDate: "2026-12-07", deducted: "23812.00", record: null },
      { kind: "tds_statement", period: "2026-27-Q3", name: "TDS statement, Form 138", periodLabel: "Q3 (October to December)", authority: "Income Tax", dueDate: "2027-01-31", deducted: null, record: null },
    ],
  },
  "/api/v1/payroll/statutory-output-settings": {
    ecrNcpRounding: "up",
    ecrArrears: "in_month",
    epsAgeLimit: 58,
    epsNewMemberCutoff: "2014-09-01",
    ptStatementFrequency: "by_amount",
    ptQuarterlyThreshold: "5000.00",
    pfWageCeiling: "25000.00",
    pfWageCeilingFrom: "2026-09-17",
    formats: [
      { key: "epfo_ecr_2_0", name: "EPFO ECR 2.0, regular return, member lines", source: "EPFO, Introduction: Electronic Challan cum Return Version II (epfindia.gov.in)", tag: "C", provisional: true, confirmation: null,
        unverified: ["the #~# separator and no header line (official file-structure PDF not reachable)", "how a member with no EPF wages in the month is shown"] },
      { key: "esic_mc_upload_v1", name: "ESIC monthly contribution upload: the template's six columns", source: "The six columns of the ESIC monthly contribution template as given by secondary sources", tag: "S", provisional: true, confirmation: null,
        unverified: ["the template itself and its guidance sheet (no official copy read)", "the portal takes an Excel (.xls) file: copy the rows into its template"] },
      { key: "esic_monthly_v1", name: "ESI contribution register (not an upload file)", source: "This product's register for checking: the upload's columns with the employee code and each contribution added", tag: "S", provisional: true, confirmation: null,
        unverified: ["the contributions are the run's, rounded up to the rupee; the portal's own may differ"] },
      { key: "ka_pt_monthly_v1", name: "Professional tax monthly register with the statement's totals", source: "Karnataka Tax on Professions, Trades, Callings and Employments Act 1976, s.6A (secondary text)", tag: "S", provisional: true, confirmation: null,
        unverified: ["the prescribed statement form (Karnataka PT Rules not reachable)"] },
      { key: "form130_bc_draft_v1", name: "Form No. 130 Parts B and C, draft computation", source: "Income-tax Rules 2026, rule 215; owner decision 2026-12-16 F5", tag: "S", provisional: true, confirmation: null,
        unverified: ["the layout of Form No. 130 as the portal generates it"] },
    ],
    source: "Owner decision 2026-12-16 (item 25, F5): NCP half days rounded up; formats from EPFO's ECR 2.0 and secondary sources; provisional, CA to confirm",
    provisional: true,
    version: '"1"',
  },
  // UX-D-027 (D-79): Payroll › Settings › Payslip template (e2e/payslip-template.spec.ts), the defaults.
  "/api/v1/payroll/settings/payslip-template": {
    showPan: true,
    showBank: true,
    showUan: true,
    showDays: true,
    showLeave: false,
    showYtd: true,
    showProjectedTax: false,
    showSignatory: false,
    source: "The design's payslip template (owner decision D-79, 2026-12-27; IMP-399; provisional)",
    version: '"1"',
  },
  "/api/v1/loan-settings": {
    advancesEnabled: true,
    advanceNetPercent: 100,
    advanceMonths: { min: 1, max: 3 }, // D-81 (3), 00281
    personalLoansEnabled: false,
    loanLimit: "300000.00",
    loanMinServiceYears: 1,
    loanMonths: { min: 2, max: 24 },
    interestFreeUpTo: "20000.00",
    annualRateBp: 600,
    shareGuidelinePct: 40,
    source: "Owner decisions 2026-12-16 (item 12) and D-81 (3) 2026-12-27; provisional default (BR-LOAN-001)",
    version: '"1"',
  },
  "/api/v1/timesheet-settings": {
    deadlineWeekday: 1,
    deadlineTime: "12:00",
    weekReminderEnabled: true,
    weekReminderWeekday: 5,
    weekReminderTime: "16:00",
    dueReminderEnabled: true,
    dueReminderWeekday: 1,
    dueReminderTime: "10:00",
    noteAboveHours: 9,
    reopenEnabled: true,
    donePercentEnabled: false,
    source: "Owner decision 2026-12-16 (item 15); provisional default (BR-TIM-001)",
    version: '"1"',
    changesApplyFrom: "2026-12-21",
  },
  // Attendance (S9).
  "/api/v1/me/attendance/today": ATT_TODAY,
  "/api/v1/me/attendance/days": { month: "2026-12", data: ATT_DAYS, lateDays: 2, correctionDays: 60 },
  [`/api/v1/employees/${id(802)}/attendance/days`]: {
    month: "2026-12",
    data: ATT_DAYS,
    lateDays: 2,
    correctionDays: 60,
  },
  // Shifts and attendance policy (IMP-147).
  "/api/v1/shifts": { data: SHIFTS, rules: STATE_RULES },
  "/api/v1/attendance-settings": ATT_SETTINGS,
  // UX-C-032 (D-82): the attendance policy the attendance headers link.
  "/api/v1/attendance/policy": {
    policy: { documentId: "0190a0a0-0000-7000-8000-000000000d02", title: "Leave policy", versionId: "0190a0a0-0000-7000-8000-000000000d12", versionNumber: 1, label: "1.0", chapterCount: 4, fileId: null },
  },
  // Z-33b (D-22): one device online with a long name, one retired.
  "/api/v1/attendance/devices": {
    devicesEnabled: true,
    data: [
      { id: id(1561), name: "Front door turnstile by the main reception and security desk", serial: "CQZ7231260001", branchId: id(2), branchName: "Chennai head office", status: "active", connection: "online", lastPushAt: "2026-12-11T04:10:00Z", mappedUsers: 12, createdAt: "2026-12-01T05:00:00Z" },
      { id: id(1562), name: "Old gate", serial: "OLD0001", branchId: id(2), branchName: "Chennai head office", status: "retired", connection: "offline", lastPushAt: "2026-11-30T04:10:00Z", mappedUsers: 0, createdAt: "2026-06-01T05:00:00Z" },
    ],
  },
  // Z-33a (D-22): one branch with its geofence on, one off (the default).
  "/api/v1/attendance/geofences": {
    data: [
      { branchId: id(2), branchName: "Chennai head office and registered office of the company", enabled: true, latitude: 13.0827, longitude: 80.2707, radiusMetres: 200 },
      { branchId: id(3), branchName: "Coimbatore", enabled: false, latitude: null, longitude: null, radiusMetres: 200 },
    ],
  },
  [`/api/v1/employees/${id(802)}/shift-assignments`]: {
    data: [
      { id: id(1511), shift: SHIFT_REF, effectiveFrom: "2026-11-01", effectiveTo: null, createdAt: "2026-11-01T05:00:00Z" },
      { id: id(1512), shift: { id: id(1503), name: SHIFTS[2].name, startTime: "18:30", endTime: "03:30" }, effectiveFrom: "2026-06-01", effectiveTo: "2026-10-31", createdAt: "2026-06-01T05:00:00Z" },
    ],
    current: SHIFT_REF,
    currentFrom: "assignment",
  },
  [`/api/v1/employees/${id(802)}/night-consent`]: {
    inForce: false,
    history: [{ id: id(1521), givenOn: "2026-06-01", revokedOn: "2026-10-31" }],
  },
  // Z-32h (D-22b (6)): a two-week rotating roster, with a long shift name.
  [`/api/v1/employees/${id(802)}/rosters`]: {
    data: [
      {
        id: id(1551),
        startsOn: "2026-11-02",
        endsOn: null,
        weeks: [
          [SHIFT_REF, SHIFT_REF, SHIFT_REF, SHIFT_REF, SHIFT_REF, null, null],
          [{ id: id(1503), name: SHIFTS[2].name, startTime: "18:30", endTime: "03:30" }, null, null, null, null, null, null],
        ],
        createdAt: "2026-11-01T05:00:00Z",
      },
    ],
  },
  // Z-32g2 (D-22b (5)): overtime eligibility with consent, and a manager's team overtime to approve.
  [`/api/v1/employees/${id(802)}/overtime-eligibility`]: {
    inForce: true,
    history: [{ id: id(1541), eligibleFrom: "2026-12-01", consentOn: "2026-11-28", endedOn: null, endReason: null }],
  },
  "/api/v1/attendance/team/overtime": {
    month: "2026-12",
    weeklyLimitMinutes: 2880,
    data: [
      {
        employee: { id: id(802), employeeCode: "ATS-000802", displayName: "Meenakshi Sundaram Venkataraman Iyer" },
        minutes: 270,
        eligible: true,
        payableMinutes: 270,
        approval: { minutes: 180, approvedBy: "Meena Krishnan", approvedAt: "2026-12-20T05:00:00Z" },
        weeks: [{ weekStart: "2026-11-30", workedMinutes: 2940, dailyExcessMinutes: 180, weeklyExcessMinutes: 60, minutes: 270 }],
      },
      {
        employee: { id: id(803), employeeCode: "ATS-000803", displayName: "Ravi Shankar" },
        minutes: 60,
        eligible: false,
        payableMinutes: 0,
        approval: null,
        weeks: [{ weekStart: "2026-12-07", workedMinutes: 2940, dailyExcessMinutes: 60, weeklyExcessMinutes: 60, minutes: 60 }],
      },
    ],
  },
  // Z-32c (D-01, D-22b (8)): a manager's direct reports' month, with a long name and no flags.
  "/api/v1/attendance/team": {
    month: "2026-12",
    data: [
      { employee: { id: id(802), employeeCode: "ATS-000802", displayName: "Meenakshi Sundaram Venkataraman Iyer" }, workedDays: 15, leaveDays: 1, workFromHomeDays: 2, lateDays: 3, earlyLeaveDays: 1, missedCheckOuts: 1, openFlags: 2, workedMinutes: 8130 },
      { employee: { id: id(804), employeeCode: "ATS-000804", displayName: "Meena Krishnan" }, workedDays: 17, leaveDays: 0, workFromHomeDays: 0, lateDays: 0, earlyLeaveDays: 0, missedCheckOuts: 0, openFlags: 0, workedMinutes: 9180 },
    ],
  },
  "/api/v1/me/attendance/corrections": {
    data: CORRECTIONS,
    page: { limit: 100, nextCursor: null },
  },
  "/api/v1/attendance/corrections": {
    data: CORRECTIONS,
    page: { limit: 25, nextCursor: null },
  },
  // IMP-157: flags for HR, with a long name, a decided flag and one frozen by an approved payroll.
  // Z-32g1 (D-22b (5)): the month's counted overtime, with a long name.
  "/api/v1/attendance/overtime": {
    month: "2026-12",
    weeklyLimitMinutes: 2880,
    data: [
      {
        employee: { id: id(802), employeeCode: "ATS-000802", displayName: "Meenakshi Sundaram Venkataraman Iyer" },
        minutes: 270,
        eligible: true,
        payableMinutes: 270,
        approval: { minutes: 180, approvedBy: "Meena Krishnan", approvedAt: "2026-12-20T05:00:00Z" },
        weeks: [
          { weekStart: "2026-11-30", workedMinutes: 2940, dailyExcessMinutes: 180, weeklyExcessMinutes: 60, minutes: 180 },
          { weekStart: "2026-12-07", workedMinutes: 2950, dailyExcessMinutes: 20, weeklyExcessMinutes: 70, minutes: 90 },
        ],
      },
    ],
  },
  "/api/v1/attendance/flags": {
    data: [
      { id: id(1531), employee: { id: id(802), employeeCode: "ATS-000802", displayName: "Meenakshi Sundaram Venkataraman Iyer" }, workDate: "2026-12-09", kind: "absent", workedMinutes: 0, status: "open", decidedBy: null, decidedAt: null, reason: null, frozen: false },
      { id: id(1532), employee: { id: id(803), employeeCode: "ATS-000803", displayName: "Ravi Kumar" }, workDate: "2026-12-07", kind: "half_day", workedMinutes: 195, status: "open", decidedBy: null, decidedAt: null, reason: null, frozen: false },
      { id: id(1533), employee: { id: id(804), employeeCode: "ATS-000804", displayName: "Priya Raman" }, workDate: "2026-12-02", kind: "half_day", workedMinutes: 240, status: "confirmed_lop", decidedBy: "Lakshmi Sundaram from People Operations and Employee Experience", decidedAt: "2026-12-04T05:00:00Z", reason: "Left at lunch without telling the team lead; agreed with the employee in the review meeting", frozen: false },
      { id: id(1534), employee: { id: id(805), employeeCode: "ATS-000805", displayName: "Arun Prakash" }, workDate: "2026-11-27", kind: "absent", workedMinutes: 0, status: "dismissed", decidedBy: "Lakshmi Sundaram", decidedAt: "2026-11-28T05:00:00Z", reason: "Client visit", frozen: true },
      // Z-32f (D-22b (4)): left open when November's payroll was approved; still decided.
      { id: id(1535), employee: { id: id(806), employeeCode: "ATS-000806", displayName: "Deepa Nair" }, workDate: "2026-11-26", kind: "absent", workedMinutes: 0, status: "open", decidedBy: null, decidedAt: null, reason: null, frozen: true },
    ],
    page: { limit: 25, nextCursor: null },
    closedThrough: "2026-11-30",
  },
  ...Object.fromEntries(
    CORRECTIONS.map((c) => [`/api/v1/attendance/corrections/${c.id}`, c]),
  ),
  // The manager's team view (D-01, Z-11): Meena's direct reports, in the limited view.
  "/api/v1/team/members": { data: TEAM_MEMBERS },
  // Z-41a (D-32): the employee ID prefix and the next code.
  "/api/v1/organization/employee-ids": { prefix: "ATS", nextCode: "ATS-000692", locked: true },
  // Z-40d2 (D-24 (8)): the people behind a count (one list whatever the row).
  "/api/v1/reports/people": {
    report: "headcount", from: "2026-12-12", to: "2026-12-12",
    rows: [
      { employee: { id: id(1), employeeCode: "ATS-000001", displayName: "Karthik Raman" }, branch: { id: id(101), name: "Chennai head office" }, department: { id: id(201), name: "Engineering" }, joiningDate: "2024-04-01", exitDate: null, days: null },
      { employee: { id: id(1803), employeeCode: "ATS-000103", displayName: "Meenakshi Sundaram" }, branch: { id: id(101), name: "Chennai head office" }, department: { id: id(201), name: "Engineering" }, joiningDate: "2025-02-10", exitDate: null, days: null },
    ],
  },
  // Z-40c2 (D-24 (6)): utilisation on the projects the viewer manages.
  "/api/v1/projects/reports/utilisation": {
    from: "2026-12-01", to: "2026-12-12", weeklyHours: 40, leaveDayHours: 8,
    approvedHours: 112, billableHours: 96, availableHours: 137.14, utilisationPercent: 70.00,
    people: [
      { employee: { id: id(1), employeeCode: "ATS-000001", displayName: "Karthik Raman" }, branch: { id: id(101), name: "Chennai head office" }, department: { id: id(201), name: "Engineering" },
        approvedHours: 64, billableHours: 56, availableHours: 68.57, leaveDays: 0, utilisationPercent: 81.67 },
      { employee: { id: id(1803), employeeCode: "ATS-000103", displayName: "Meenakshi Sundaram" }, branch: { id: id(101), name: "Chennai head office" }, department: { id: id(201), name: "Engineering" },
        approvedHours: 48, billableHours: 40, availableHours: 68.57, leaveDays: 0, utilisationPercent: 58.33 },
    ],
    projects: [
      { client: { id: id(1962), code: "NWM", name: "Northwind Mills" }, project: { id: id(1963), code: "NWM-ERP", name: "ERP rollout" }, approvedHours: 96, billableHours: 96, people: 2 },
    ],
  },
  // Z-40c1 (D-24 (6)): the manager's team reports.
  "/api/v1/team/reports/leave": {
    from: "2026-12-01", to: "2026-12-12",
    rows: [{ leaveType: { id: id(1961), code: "CL", name: "Casual leave", paid: true }, approvedDays: 3.5, approvedRequests: 2, pendingRequests: 1, people: 2 }],
  },
  "/api/v1/team/reports/attendance": {
    from: "2026-12-01", to: "2026-12-12",
    rows: [{ branch: { id: id(101), name: "Chennai head office" }, department: { id: id(201), name: "Engineering" }, people: 3, daysPresent: 24 }],
  },
  "/api/v1/team/reports/timesheet-hours": {
    from: "2026-12-01", to: "2026-12-12",
    rows: [{ client: { id: id(1962), code: "NWM", name: "Northwind Mills" }, project: { id: id(1963), code: "NWM-ERP", name: "ERP rollout" }, approvedHours: 96, awaitingHours: 16, people: 3 }],
  },
  // Z-37a (D-27 (5)): the devices the manager's direct reports hold, one overdue.
  "/api/v1/team/assets": {
    data: [
      {
        custodyId: id(1621),
        employee: { id: TEAM_MEMBERS[0].id, employeeCode: TEAM_MEMBERS[0].employeeCode, displayName: TEAM_MEMBERS[0].displayName },
        asset: { id: id(1602), tag: "LAP-0102", name: "Dell Latitude 5440", category: "laptop" },
        assignedOn: "2026-12-01",
        conditionOut: "good",
        acknowledgedAt: null,
        dueOn: "2026-12-10",
      },
      {
        custodyId: id(1622),
        employee: { id: TEAM_MEMBERS[1].id, employeeCode: TEAM_MEMBERS[1].employeeCode, displayName: TEAM_MEMBERS[1].displayName },
        asset: { id: id(1603), tag: "MON-0201", name: "Dell P2422H 24-inch", category: "monitor" },
        assignedOn: "2025-04-15",
        conditionOut: "new",
        acknowledgedAt: "2025-04-15T05:00:00Z",
        dueOn: null,
      },
    ],
  },
  ...Object.fromEntries(TEAM_MEMBERS.map((m) => [`/api/v1/team/members/${m.id}`, m])),
  [`/api/v1/employees/${id(802)}/leave/balances`]: {
    year: 2026,
    data: LEAVE_BALANCES,
  },
  [`/api/v1/employees/${id(802)}/leave/adjustments`]: {
    data: [
      {
        id: id(1201),
        leaveType: LEAVE_TYPES[2],
        year: 2026,
        days: "2",
        reason:
          "Worked through the October release weekend at the Coimbatore client site, approved by the delivery head",
        createdBy: { id: id(903), displayName: "Divya Natarajan" },
        createdAt: "2026-11-02T06:00:00Z",
      },
      {
        id: id(1202),
        leaveType: LEAVE_TYPES[0],
        year: 2026,
        days: "-0.5",
        reason: "Correction",
        createdBy: { id: id(903), displayName: "Divya Natarajan" },
        createdAt: "2026-10-02T06:00:00Z",
      },
    ],
  },
  "/api/v1/organization/settings": {
    passwordMinLength: 12,
    lockoutThreshold: 5,
    lockoutWindowMinutes: 15,
    lockoutDurationMinutes: 15,
    otpMaxAttempts: 3,
    otpLockMinutes: 15,
    idleTimeoutPrivilegedMinutes: 30,
    idleTimeoutMinutes: 480,
    absoluteSessionHours: 12,
    keepSignedInDays: 30,
    trustedDeviceDays: 30,
    googleSignInAllowed: true,
    googleSignInDomains: ["acubetech.example"],
    updatedAt: "2026-12-05T00:00:00Z",
  },
});

// ---- Onboarding (IMP-122): a joiner at every stage, one long name, a blocker, no buddy ----
const onbPerson = (n, displayName) => ({ id: `01937000-0000-7000-8000-0000000d0${n}`, employeeCode: `ATS-000${n}`, displayName });
const onbGroups = (d) => [
  { group: "documents", done: d[0], total: 4 },
  { group: "payroll", done: d[1], total: 7 },
  { group: "day_one", done: d[2], total: 2 },
];
const ONB_MANAGER = onbPerson(101, "Karthik Raman");
const onbCard = (n, name, over) => ({
  id: `01937000-0000-7000-8000-00000000b${n}`,
  employee: onbPerson(n, name),
  designation: { id: "01937000-0000-7000-8000-0000000000g1", name: "Software Engineer" },
  branch: { id: "01937000-0000-7000-8000-0000000000b1", name: "Chennai head office" },
  department: { id: "01937000-0000-7000-8000-0000000000d1", name: "Engineering" },
  manager: ONB_MANAGER,
  buddy: null,
  blockerNote: null,
  lastRemindedAt: null,
  ...over,
});
const ONB_CARDS = {
  karan: onbCard(114, "Karan Shah", { joiningDate: "2026-12-29", daysToJoining: 14, stage: "offer_accepted", readiness: "behind", progress: { done: 1, total: 13, percent: 7, groups: onbGroups([1, 0, 0]) } }),
  rahul: onbCard(113, "Rahul Menon", { joiningDate: "2026-12-21", daysToJoining: 6, stage: "documents", readiness: "at_risk", blockerNote: "Release letter and Form 11 pending", progress: { done: 5, total: 13, percent: 38, groups: onbGroups([2, 2, 1]) } }),
  meenakshi: onbCard(119, "Meenakshi Sundaram Ramachandran Venkataraghavan", { joiningDate: "2027-01-04", daysToJoining: 20, stage: "documents", readiness: "on_track", buddy: onbPerson(120, "Arjun Mehta"), progress: { done: 3, total: 13, percent: 23, groups: onbGroups([3, 0, 0]) } }),
  aditi: onbCard(117, "Aditi Kulkarni", { joiningDate: "2026-12-18", daysToJoining: 3, stage: "it_setup", readiness: "on_track", buddy: onbPerson(120, "Arjun Mehta"), blockerNote: "Laptop not imaged yet", progress: { done: 11, total: 13, percent: 84, groups: onbGroups([4, 6, 1]) } }),
  deepa: onbCard(118, "Deepa Nair", { joiningDate: "2026-12-13", daysToJoining: -2, stage: "joined", readiness: "joined", buddy: onbPerson(120, "Arjun Mehta"), progress: { done: 13, total: 13, percent: 100, groups: onbGroups([4, 7, 2]) } }),
};
const onbItem = (key, group, title, over = {}) => ({
  key, group, title, detail: "", owner: "joiner", needsVerification: false, state: "pending",
  doneAt: null, doneBy: null, verifiedAt: null, verifiedBy: null, canMark: true, canVerify: false, ...over,
});
const ONB_ITEMS = [
  onbItem("proof_of_age", "documents", "Proof of age", { needsVerification: true, state: "verified", doneBy: "Rahul Menon", verifiedBy: "Priya Venkatesh", canMark: false }),
  onbItem("education", "documents", "Attested education certificates", { needsVerification: true, state: "done", doneBy: "Rahul Menon", canVerify: true }),
  onbItem("release_letter", "documents", "Release letter from previous employer", { needsVerification: true }),
  onbItem("bank", "payroll", "Bank account and PAN", { state: "done", doneBy: "Rahul Menon" }),
  onbItem("emergency", "payroll", "Emergency contact", { state: "done", doneBy: "Rahul Menon" }),
  onbItem("laptop", "day_one", "Laptop imaged and tagged", { owner: "it", canMark: false }),
  onbItem("induction", "day_one", "Induction slot booked", { owner: "hr", canMark: true }),
];
const ONB_AGENDA = [
  { time: "09:30", title: "Reception", detail: "Bring your original ID and the signed offer" },
  { time: "10:00", title: "HR induction", detail: "Policies, handbook, payroll and benefits" },
  { time: "12:30", title: "Lunch with your buddy", detail: "" },
  { time: "14:00", title: "Team introduction", detail: "Meet your manager and team" },
];
const onbDetail = (c) => ({
  ...c,
  personalEmail: `${c.employee.displayName.split(" ")[0].toLowerCase()}@personal.example`,
  workEmail: c.stage === "joined" ? `${c.employee.displayName.split(" ")[0].toLowerCase()}@ats.example` : null,
  hasSignIn: c.stage === "joined",
  ctcOffered: "900000.00",
  welcomeRequestedAt: "2026-12-10T05:00:00Z",
  reminderCount: 1,
  joinedAt: c.stage === "joined" ? "2026-12-13T04:00:00Z" : null,
  withdrawnAt: null,
  withdrawnReason: null,
  hrPartner: { id: "0190a0a0-0000-7000-8000-0000000000a1", displayName: "Priya Venkatesh" },
  items: ONB_ITEMS,
  createdAt: "2026-12-10T05:00:00Z",
  updatedAt: "2026-12-14T05:00:00Z",
  version: '"4"',
});
const ONB_LISTS = {
  "/api/v1/hr/onboarding": {
    today: "2026-12-15",
    kpis: { joiningThisMonth: 3, nextJoiningDate: "2026-12-18", nextJoiningCount: 1, documentsPending: 7, documentsPendingJoiners: 3, itSetupsDue: 2, averageDaysToReady: 6 },
    calendar: [ONB_CARDS.aditi, ONB_CARDS.rahul, ONB_CARDS.karan, ONB_CARDS.meenakshi],
    attention: [
      { kind: "joiner_items_pending", onboardingId: ONB_CARDS.rahul.id, employee: ONB_CARDS.rahul.employee, joiningDate: "2026-12-21", daysToJoining: 6, pending: 7, note: null },
      { kind: "it_items_pending", onboardingId: ONB_CARDS.aditi.id, employee: ONB_CARDS.aditi.employee, joiningDate: "2026-12-18", daysToJoining: 3, pending: 2, note: null },
      { kind: "no_buddy", onboardingId: ONB_CARDS.karan.id, employee: ONB_CARDS.karan.employee, joiningDate: "2026-12-29", daysToJoining: 14, pending: 0, note: null },
      { kind: "blocker", onboardingId: ONB_CARDS.aditi.id, employee: ONB_CARDS.aditi.employee, joiningDate: "2026-12-18", daysToJoining: 3, pending: 0, note: "Laptop not imaged yet" },
    ],
    board: [
      { stage: "offer_accepted", count: 1, data: [ONB_CARDS.karan] },
      { stage: "documents", count: 2, data: [ONB_CARDS.rahul, ONB_CARDS.meenakshi] },
      { stage: "it_setup", count: 1, data: [ONB_CARDS.aditi] },
      { stage: "joined", count: 1, data: [ONB_CARDS.deepa] },
    ],
  },
  "/api/v1/hr/onboarding/settings": {
    // Z-52d: two items for Onboarding › Settings, one with a worst-case title.
    template: [
      { key: "pan_card", group: "documents", title: "Upload PAN card", detail: "A clear photo of the card.", owner: "joiner", needsVerification: true },
      { key: "laptop", group: "day_one", title: "Laptop, access card, VPN token and the engineering onboarding handbook ready on the desk", detail: "", owner: "it", needsVerification: false },
    ],
    agenda: ONB_AGENDA,
    thresholds: { atRiskDays: 7, atRiskPercent: 80, behindDays: 14, behindPercent: 50, attentionDays: 7, itDueDays: 5, calendarWeeks: 6 },
    joinedStatus: "probation",
    isDefault: true,
    source: "Provisional default",
    version: '"0"',
  },
  ...Object.fromEntries(Object.values(ONB_CARDS).map((c) => [`/api/v1/hr/onboarding/${c.id}`, onbDetail(c)])),
};
// The joiner's own checklist answers only for the joiner's session (404 for everyone else).
const ONB_MINE = {
  id: ONB_CARDS.rahul.id,
  firstName: "Rahul",
  joiningDate: "2026-12-21",
  daysToJoining: 6,
  stage: "documents",
  branch: ONB_CARDS.rahul.branch,
  designation: ONB_CARDS.rahul.designation,
  progress: { done: 4, total: 7, percent: 57, groups: [] },
  items: ONB_ITEMS.map((i) => ({ ...i, canVerify: false, canMark: i.owner === "joiner" && i.state !== "verified" })),
  people: {
    manager: { displayName: "Karthik Raman", designation: "Engineering Manager" },
    buddy: null,
    hrPartner: { displayName: "Priya Venkatesh", designation: "HR Manager" },
  },
  agenda: ONB_AGENDA,
};

// ---- Help desk (IMP-118): every status and category, each SLA state, and long text ----
const hdPerson = (n, name, code = `ATS-000${n}`) => ({ userId: `01937000-0000-7000-8000-0000000e0${n}`, name, employeeCode: code });
const HD_DIVYA = hdPerson(102, "Divya Natarajan");
const HD_IRFAN = hdPerson(120, "Irfan Qureshi");
const HD_PRIYA = hdPerson(107, "Priya Venkatesh");
const HD_LAKSHMI = hdPerson(163, "Lakshmi Sundaram");
const HD_LONG = hdPerson(144, "Venkatanarasimharajuvaripeta Subramaniam Ramachandran");
const HD_CHENNAI = { id: "01937000-0000-7000-8000-0000000b0001", name: "Chennai HQ" };
const hdTicket = (n, over) => ({
  id: `01937000-0000-7000-8000-0000000f0${n}`,
  number: `HD-2026-0${n}`,
  category: "it",
  priority: "normal",
  subject: "Laptop fan runs loud all day",
  details: "Since the last update the fan runs at full speed even when idle.",
  status: "open",
  requester: HD_DIVYA,
  branch: HD_CHENNAI,
  assignee: null,
  createdAt: "2026-12-14T04:30:00Z",
  updatedAt: "2026-12-14T05:00:00Z",
  firstResponseAt: null,
  resolvedAt: null,
  closedAt: null,
  reopenUntil: null,
  reopenedCount: 0,
  sla: { targetHours: 24, dueAt: "2026-12-15T04:30:00Z", percent: 40, state: "on_track" },
  version: '"1"',
  ...over,
});
const LONG_SUBJECT =
  "VPN disconnects every twenty minutes when working from home over the broadband connection, and the reconnect prompt asks for the token again";
const HD_MINE = [
  hdTicket(101, { priority: "high", subject: LONG_SUBJECT, details: `${LONG_SUBJECT}. `.repeat(6).trim() }),
  hdTicket(102, {
    category: "payroll",
    subject: "Payslip shows wrong PT for November",
    status: "waiting",
    assignee: HD_LAKSHMI,
    firstResponseAt: "2026-12-13T06:00:00Z",
    createdAt: "2026-12-13T04:00:00Z",
    updatedAt: "2026-12-13T06:00:00Z",
    sla: { targetHours: 24, dueAt: "2026-12-14T04:00:00Z", percent: 90, state: "due_soon" },
  }),
  hdTicket(103, { category: "hr", priority: "low", subject: "Update my permanent address", status: "in_progress", assignee: HD_PRIYA, firstResponseAt: "2026-12-14T05:00:00Z", sla: { targetHours: 72, dueAt: "2026-12-17T04:30:00Z", percent: 20, state: "on_track" } }),
  hdTicket(104, {
    category: "facilities",
    priority: "urgent",
    subject: "Access card not working at gate 2",
    status: "resolved",
    assignee: HD_IRFAN,
    createdAt: "2026-12-10T03:00:00Z",
    updatedAt: "2026-12-10T05:00:00Z",
    firstResponseAt: "2026-12-10T03:20:00Z",
    resolvedAt: "2026-12-10T05:00:00Z",
    reopenUntil: "2026-12-17T05:00:00Z",
    sla: { targetHours: 4, dueAt: "2026-12-10T07:00:00Z", percent: 50, state: "met" },
  }),
  hdTicket(105, {
    subject: "Printer on floor 3 jams",
    status: "closed",
    assignee: HD_IRFAN,
    createdAt: "2026-11-20T04:00:00Z",
    updatedAt: "2026-11-28T04:00:00Z",
    firstResponseAt: "2026-11-21T09:00:00Z",
    resolvedAt: "2026-11-21T09:00:00Z",
    closedAt: "2026-11-28T04:00:00Z",
    sla: { targetHours: 24, dueAt: "2026-11-21T04:00:00Z", percent: 121, state: "missed" },
  }),
];
const HD_QUEUE = [
  hdTicket(111, { priority: "urgent", subject: "Email not syncing on phone", sla: { targetHours: 4, dueAt: "2026-12-14T08:30:00Z", percent: 88, state: "due_soon" } }),
  hdTicket(112, { category: "facilities", subject: "AC not cooling in meeting room 4", status: "in_progress", requester: HD_PRIYA, branch: null, assignee: HD_IRFAN, firstResponseAt: "2026-12-14T05:00:00Z", sla: { targetHours: 24, dueAt: "2026-12-15T04:30:00Z", percent: 45, state: "on_track" } }),
  hdTicket(113, { priority: "high", subject: "Cannot install the design tools", status: "waiting", requester: HD_LAKSHMI, assignee: HD_IRFAN, firstResponseAt: "2026-12-12T06:00:00Z", createdAt: "2026-12-12T04:00:00Z", sla: { targetHours: 8, dueAt: "2026-12-12T12:00:00Z", percent: 130, state: "breached" } }),
  hdTicket(114, { priority: "low", subject: "Second monitor request", status: "resolved", requester: HD_PRIYA, assignee: HD_IRFAN, firstResponseAt: "2026-12-11T05:00:00Z", resolvedAt: "2026-12-11T09:00:00Z", reopenUntil: "2026-12-18T09:00:00Z", sla: { targetHours: 72, dueAt: "2026-12-14T04:30:00Z", percent: 10, state: "met" } }),
  hdTicket(115, { category: "facilities", priority: "high", subject: "Parking gate barrier stuck", status: "closed", requester: HD_LAKSHMI, assignee: HD_IRFAN, closedAt: "2026-12-09T04:00:00Z", sla: { targetHours: 8, dueAt: "2026-12-08T12:00:00Z", percent: 140, state: "missed" } }),
  hdTicket(116, { subject: LONG_SUBJECT, requester: HD_LONG, sla: { targetHours: 24, dueAt: "2026-12-15T04:30:00Z", percent: 12, state: "on_track" } }),
];
const hdActivity = (t) => {
  const a = [{ kind: "raised", actor: t.requester, fromStatus: null, toStatus: "open", assignee: null, at: t.createdAt }];
  if (t.assignee) a.push({ kind: "assigned", actor: t.assignee, fromStatus: "open", toStatus: "in_progress", assignee: t.assignee, at: t.firstResponseAt ?? t.updatedAt });
  if (t.status === "waiting") a.push({ kind: "status", actor: t.assignee, fromStatus: "in_progress", toStatus: "waiting", assignee: null, at: t.updatedAt });
  if (t.resolvedAt) a.push({ kind: "status", actor: t.assignee, fromStatus: "in_progress", toStatus: "resolved", assignee: null, at: t.resolvedAt });
  if (t.closedAt) a.push({ kind: "status", actor: t.requester, fromStatus: "resolved", toStatus: "closed", assignee: null, at: t.closedAt });
  return a;
};
const hdMessages = (t) => {
  const m = [];
  if (t.status === "waiting")
    m.push({ id: `${t.id.slice(0, -3)}a01`, kind: "question", author: t.assignee, fromRequester: false, body: "Could you share the November payslip PDF and the PT amount you expected?", createdAt: t.updatedAt });
  if (t.resolvedAt)
    m.push({ id: `${t.id.slice(0, -3)}a02`, kind: "resolution", author: t.assignee, fromRequester: false, body: "Fixed and checked with you on the floor.", createdAt: t.resolvedAt });
  return m;
};
const hdDetail = (t, viewerRole) => {
  const active = ["open", "in_progress", "waiting"].includes(t.status);
  const actions =
    viewerRole === "requester"
      ? active
        ? ["reply", "close"]
        : t.status === "resolved"
          ? ["close", "reopen"]
          : []
      : active
        ? [...(t.assignee?.userId === HD_IRFAN.userId ? [] : ["assign"]), ...(t.status === "waiting" ? [] : ["ask"]), "reply", "resolve"]
        : t.status === "resolved"
          ? ["reopen"]
          : [];
  return { ticket: t, messages: hdMessages(t), activity: hdActivity(t), actions, viewerRole };
};
const HD_LISTS = {
  "/api/v1/me/tickets": { kpis: { open: 3, waitingOnMe: 1, resolvedThisYear: 9, averageResolutionHours: 38.4 }, data: HD_MINE },
  "/api/v1/helpdesk/queue": { queues: ["it", "facilities"], kpis: { openInQueue: 4, unassigned: 2, closeToSla: 2, resolvedThisWeek: 3, averageFirstReplyMinutes: 72 }, data: HD_QUEUE },
  "/api/v1/helpdesk/settings": { targets: { urgent: 4, high: 8, normal: 24, low: 72 }, reopenDays: 7, dueSoonPercent: 85, isDefault: true, source: "Provisional default (BR-HELP-001, owner directive 2026-12-13)", version: '"0"' },
  ...Object.fromEntries(HD_MINE.map((t) => [`/api/v1/tickets/${t.id}`, hdDetail(t, "requester")])),
  ...Object.fromEntries(HD_QUEUE.map((t) => [`/api/v1/tickets/${t.id}`, hdDetail(t, "handler")])),
};

// ---- Exits & settlement (IMP-126): every status, each clearance state, the longest name, a row
// without branch or designation; the exit manager sees everything, the IT clearer only confirmed
// exits with their own item to change. The employee (Divya) is clearing; the joiner has none.
const exPerson = (n, displayName) => ({ id: `01937000-0000-7000-8000-0000000f0${n}`, employeeCode: `ATS-000${n}`, displayName });
const EX_LONG = "Venkatanarasimharajuvaripeta Subramaniam Ramachandran Iyengar";
const exRow = (n, name, over) => ({
  id: `01937000-0000-7000-8000-0000000f1${n}`,
  employee: exPerson(n, name),
  branch: { id: "01937000-0000-7000-8000-0000000b0001", name: "Chennai HQ" },
  designation: { id: "01937000-0000-7000-8000-0000000c0001", name: "QA Engineer" },
  separationType: "resignation",
  status: "clearing",
  submittedOn: "2026-12-01",
  requestedLastWorkingDay: "2027-01-15",
  finalLastWorkingDay: "2027-01-29",
  daysToLastWorkingDay: 45,
  clearanceDone: 1,
  clearanceTotal: 4,
  ...over,
});
const EX_ROWS = [
  exRow(201, "Kavya Iyer"),
  exRow(202, "Rohan Das", { branch: { id: "01937000-0000-7000-8000-0000000b0002", name: "Bengaluru" }, designation: { id: "01937000-0000-7000-8000-0000000c0002", name: "Software Engineer" }, status: "submitted", submittedOn: "2026-12-10", requestedLastWorkingDay: "2027-02-08", finalLastWorkingDay: null, daysToLastWorkingDay: 55, clearanceDone: 0, clearanceTotal: 0 }),
  exRow(203, "Manoj Kumar", { separationType: "end_of_contract", status: "confirmed", finalLastWorkingDay: "2026-12-31", daysToLastWorkingDay: 16, clearanceDone: 0 }),
  exRow(204, EX_LONG, { branch: null, designation: null, separationType: "absconding", status: "accepted", finalLastWorkingDay: null, requestedLastWorkingDay: "2027-01-04", daysToLastWorkingDay: 20, clearanceDone: 0, clearanceTotal: 0 }),
  exRow(205, "Aarav Sharma", { separationType: "termination", status: "clearing", submittedOn: "2026-11-20", finalLastWorkingDay: "2026-12-15", daysToLastWorkingDay: 0, clearanceDone: 3 }),
  exRow(206, "Zoë D'Souza-Fernandes", { separationType: "medical", status: "settling", submittedOn: "2026-10-01", finalLastWorkingDay: "2026-12-05", daysToLastWorkingDay: -10, clearanceDone: 4 }),
  exRow(207, "Lalitha S", { separationType: "retirement", status: "settled", submittedOn: "2026-09-01", requestedLastWorkingDay: "2026-10-31", finalLastWorkingDay: "2026-10-31", daysToLastWorkingDay: -45, clearanceDone: 4 }),
  exRow(208, "Om", { separationType: "end_of_contract", status: "closed", submittedOn: "2026-06-01", requestedLastWorkingDay: "2026-06-30", finalLastWorkingDay: "2026-06-30", daysToLastWorkingDay: -168, clearanceDone: 4 }),
];
const exItem = (team, state, over = {}) => ({ team, state, note: null, updatedBy: state === "pending" ? null : "Ravi Shankar", updatedAt: state === "pending" ? null : "2026-12-14T05:00:00Z", canChange: false, ...over });
const exClearance = (r, clearer) => {
  if (!r.clearanceTotal) return [];
  const states = r.clearanceDone >= 4 ? ["cleared", "cleared", "cleared", "cleared"] : r.clearanceDone === 3 ? ["cleared", "cleared", "cleared", "pending"] : r.clearanceDone === 1 ? ["cleared", "flagged", "pending", "pending"] : ["pending", "pending", "pending", "pending"];
  return ["it", "finance", "manager", "hr"].map((team, i) =>
    exItem(team, states[i], {
      ...(states[i] === "flagged" ? { note: "Salary advance of ₹30,000 still open; recover it in the settlement before the relieving letter goes out", updatedBy: "Pooja Ramesh" } : {}),
      canChange: clearer ? team === "it" : team === "hr" && ["confirmed", "clearing"].includes(r.status),
    }),
  );
};
const exDetail = (r, clearer) => ({
  ...r,
  department: { id: "01937000-0000-7000-8000-0000000a0001", name: "Engineering" },
  manager: exPerson(101, "Karthik Raman"),
  reason: clearer ? null : r.separationType === "resignation" ? "Career growth" : "Contract term ended",
  note: clearer ? null : "Thank you for the last three years. I would be glad to help with the handover of the regression suite.",
  noticeDays: 60,
  policyLastWorkingDay: "2027-01-30",
  managerLastWorkingDay: r.status === "submitted" ? null : r.finalLastWorkingDay,
  shortfallDays: clearer ? null : 1,
  waivedDays: clearer ? null : 0,
  waiverReason: null,
  recoveryConsent: clearer ? null : true,
  buyoutRequested: clearer ? null : false,
  approvalRequestId: null,
  acceptedBy: r.status === "submitted" ? null : { id: "u-karthik", displayName: "Karthik Raman" },
  acceptedAt: r.status === "submitted" ? null : "2026-12-02T05:00:00Z",
  confirmedBy: ["submitted", "accepted"].includes(r.status) ? null : { id: "u-priya", displayName: "Priya Venkatesh" },
  confirmedAt: ["submitted", "accepted"].includes(r.status) ? null : "2026-12-03T05:00:00Z",
  withdrawnAt: null,
  cancelledBy: null,
  cancelledAt: null,
  cancelReason: null,
  clearance: exClearance(r, clearer),
  interview: clearer ? null : r.status === "settled" ? { interviewOn: "2026-10-28", notes: "Leaving to care for family; would return.", rehire: "yes", updatedBy: "Priya Venkatesh", updatedAt: "2026-10-28T09:00:00Z" } : null,
  context: { assetsHeld: 1, loansOpen: 1, claimsOpen: 0 },
  canConfirm: !clearer && ["submitted", "accepted", "confirmed", "clearing"].includes(r.status) && r.status !== "submitted",
  canCancel: !clearer && ["submitted", "accepted", "confirmed", "clearing"].includes(r.status),
  createdAt: "2026-12-01T05:00:00Z",
  updatedAt: "2026-12-14T05:00:00Z",
  version: '"4"',
});
const EX_CLEARER_ROWS = EX_ROWS.filter((r) => ["confirmed", "clearing", "settling", "settled", "closed"].includes(r.status));
const exOverview = (rows) => ({ today: "2026-12-15", kpis: { inProgress: 5, leavingThisMonth: 2, settling: 1, exitedLast12Months: 3 }, data: rows, board: [] });
const EX_TERMS = { tier: "confirmed", noticeDays: 60, policyLastWorkingDay: "2027-02-13", shortfallRecovered: true, source: "Provisional default (BR-EXT-001; EXIT_SETTLEMENT_RESEARCH_2026-12-15 section 8.2)" };
const EX_MINE = {
  exit: exDetail(exRow(102, "Divya Natarajan", { id: "01937000-0000-7000-8000-0000000f1102" }), false),
  terms: EX_TERMS,
};
const EX_SETTINGS = {
  noticeDaysProbation: 30,
  noticeDaysConfirmed: 60,
  noticeRecoveryTypes: ["resignation"],
  // Z-27e: the built-in letter wording, as the API gives it.
  relievingLetter: null,
  serviceCertificate: null,
  defaultRelievingLetter:
    "Dear {name},\n\nThis is to confirm that you are relieved of your duties as {designation} with {company} at the close of business on {lwd}, your last working day.\n\nYour full-and-final settlement is handled separately, and its statement is issued once it is approved.\n\nWe thank you for your contribution and wish you well.",
  defaultServiceCertificate:
    "To whom it may concern\n\nThis is to certify that {name} (employee code {code}) was employed with {company} as {designation} from {joined} to {lwd}.\n\nThis certificate is issued at the employee's request on leaving the company.",
  isDefault: true,
  source: EX_TERMS.source,
  // Z-27f: the months of former-employee access, D-14 (3)'s default.
  formerAccessMonths: 12,
  version: '"0"',
};
// ---- Full-and-final settlements (IMP-125, IMP-126b): Zoë's computed and awaiting approval, with a
// gratuity review and a receivable; Lalitha's approved, with crore-scale gratuity and both due dates
// overdue; Om's paid. Two exits are ready to settle, one with the longest name. Amounts are fictional.
const stRun = (n) => `01937000-0000-7000-8000-0000000f3${n}`;
const stLine = (position, code, label, kind, value, basis, wage = false) => ({ position, code, label, kind, value, wage, basis });
const stDue = (settlement, gratuity, letters, settlementOverdue = false, gratuityOverdue = false) => ({ settlement, gratuity, letters, settlementOverdue, gratuityOverdue });
const stOf = (n, name, over) => ({
  runId: stRun(n),
  exitId: `01937000-0000-7000-8000-0000000f1${n}`,
  employee: exPerson(n, name),
  separationType: "resignation",
  status: "settling",
  lastWorkingDay: "2026-12-05",
  fixedGross: "60000.00",
  gross: "0.00",
  deductions: "0.00",
  net: "0.00",
  receivable: "0.00",
  shortfallDays: 0,
  shortfallValue: "0.00",
  noticePayDays: 0,
  noticePayInLieuDays: null,
  earnedLeaveDays: "0",
  earnedLeaveEntered: null,
  capBase: "28065.00",
  cap: "14032.50",
  due: stDue("2026-12-09", "2027-01-04", "2026-12-15"),
  gratuityReview: false,
  gratuityReviewReason: null,
  employmentType: "full_time",
  gratuityDaysCounted: null,
  gratuityDaysEntered: null,
  gratuityForfeiture: null,
  gratuityInterest: "0.00",
  monthPaidByRun: null,
  openClaims: 0,
  lines: [],
  lettersAvailable: true,
  ...over,
});
const ST = {
  206: stOf(206, "Zoë D'Souza-Fernandes", {
    separationType: "medical",
    gross: "52404.00", deductions: "1800.00", net: "36604.00", receivable: "11532.50", shortfallDays: 12, shortfallValue: "24000.00",
    earnedLeaveDays: "4.5", earnedLeaveEntered: "4.5",
    gratuityReview: true,
    gratuityReviewReason: "Service of 4 years and 241 days: the fifth-year rule turns on days worked, which attendance cannot show for 2022. Check the attendance register before approving.",
    lines: [
      stLine(1, "BASIC", "Basic", "earning", "9677.00", "Salary for days worked to the LWD: 5 of 31 days paid (payroll engine proration)", true),
      stLine(2, "HRA", "House rent allowance", "earning", "4839.00", "Salary for days worked to the LWD: 5 of 31 days paid (payroll engine proration)", true),
      stLine(3, "SPECIAL", "Special allowance", "earning", "27504.00", "Salary for days worked to the LWD: 5 of 31 days paid (payroll engine proration)", true),
      stLine(4, "LEAVE_ENCASHMENT", "Leave encashment", "earning", "10384.00", "Fixed gross 60000.00 ÷ 26 × 4.5 days of earned leave (entered by payroll)"),
      stLine(5, "EPF", "Employee provident fund", "deduction", "1800.00", "Payroll engine on the final month's wage lines, statutory rules for December 2026"),
      stLine(6, "LOAN_RECOVERY", "Salary advance recovery (advance of 1 Aug 2026, balance in full)", "recovery", "14000.00", "Within what is left of 50% of 28065.00 (code_wages): 14032.50"),
      stLine(7, "NOTICE_SHORTFALL", "Notice shortfall", "info", "24000.00", "Fixed gross 60000.00 ÷ 30 × 12 days (60 required − 48 served − 0 waived − 0 paid in lieu)"),
      stLine(8, "RECEIVABLE", "Receivable", "info", "11532.50", "What the set-off limit left unrecovered: owed by the employee"),
    ],
  }),
  207: stOf(207, "Lalitha S", {
    separationType: "retirement", status: "settled", lastWorkingDay: "2026-10-31", fixedGross: "985000.00", earnedLeaveDays: "30",
    gross: "12345678.90", deductions: "2345678.90", net: "10000000.00",
    due: stDue("2026-11-04", "2026-11-30", "2026-11-10", true, true),
    lines: [
      stLine(1, "BASIC", "Basic", "earning", "492500.00", "Salary for days worked to the LWD: 31 of 31 days paid", true),
      stLine(2, "SPECIAL", "Special allowance", "earning", "492500.00", "Salary for days worked to the LWD: 31 of 31 days paid", true),
      stLine(3, "LEAVE_ENCASHMENT", "Leave encashment", "earning", "1136538.46", "Fixed gross 985000.00 ÷ 26 × 30 days of earned leave (whole_balance)"),
      stLine(4, "GRATUITY", "Gratuity", "earning", "10224140.44", "Basic 492500.00 × 15 ÷ 26 × 36 years (35 years 8 months, rounded up past six months)"),
      stLine(5, "TDS", "Income tax (TDS)", "deduction", "2345678.90", "Tax at the margin of the year's approved pay (the off-cycle method)"),
      stLine(6, "PT", "Professional tax", "deduction", "0.00", "Tamil Nadu: nothing due in this half-year"),
    ],
  }),
  208: stOf(208, "Om", {
    separationType: "end_of_contract", status: "closed", lastWorkingDay: "2026-06-30",
    gross: "5600.00", deductions: "448.00", net: "5152.00",
    due: stDue("2026-07-02", "2026-07-30", "2026-07-10"),
    lines: [
      stLine(1, "BASIC", "Basic", "earning", "5600.00", "Salary for days worked to the LWD: 3 of 30 days paid", true),
      stLine(2, "TDS", "Income tax (TDS)", "deduction", "448.00", "Tax at the margin of the year's approved pay"),
      stLine(3, "GRATUITY", "Gratuity", "info", "0.00", "Not due: 1 year 2 months of service, under five years"),
    ],
  }),
};
const stRunOf = { 206: "computed", 207: "approved", 208: "disbursed" };
const stDetail = (n) => ({
  ...ST[n],
  runStatus: stRunOf[n],
  payDate: n === 206 ? "2026-12-09" : n === 207 ? "2026-11-04" : "2026-07-02",
  youComputed: false,
  computedAt: "2026-12-08T05:30:00Z",
  approvedAt: n === 206 ? null : "2026-12-09T05:30:00Z",
  disbursedAt: n === 208 ? "2026-07-02T05:30:00Z" : null,
  problems: [],
});
const ST_LIST = {
  data: [206, 207, 208].map((n) => ({
    runId: ST[n].runId, exitId: ST[n].exitId, employee: ST[n].employee, status: ST[n].status, runStatus: stRunOf[n],
    lastWorkingDay: ST[n].lastWorkingDay, net: ST[n].net, receivable: ST[n].receivable, due: ST[n].due,
  })),
  toSettle: [
    { exitId: "01937000-0000-7000-8000-0000000f1209", employee: exPerson(209, EX_LONG), separationType: "termination", status: "clearing", lastWorkingDay: "2026-12-10" },
    { exitId: "01937000-0000-7000-8000-0000000f1210", employee: exPerson(210, "Aarav Sharma"), separationType: "resignation", status: "confirmed", lastWorkingDay: "2026-11-28" },
  ],
};
/** The settlements answer for a path and a session, or undefined when the path is not one. */
function settlementsAnswer(path, token) {
  const payroll = token === "e2e-payroll";
  if (path === "/api/v1/payroll/settlements") return payroll ? [200, ST_LIST] : [403, "forbidden"];
  const run = /^\/api\/v1\/payroll\/settlements\/([^/]+)$/.exec(path);
  if (run) {
    const n = Object.keys(ST).find((k) => ST[k].runId === run[1]);
    return payroll && n ? [200, stDetail(Number(n))] : [404, "not_found"];
  }
  const ex = /^\/api\/v1\/hr\/exits\/([^/]+)\/settlement$/.exec(path);
  if (ex) {
    const n = Object.keys(ST).find((k) => ST[k].exitId === ex[1]);
    return token === "e2e-exits" && n ? [200, ST[n]] : token === "e2e-exits" ? [404, "not_found"] : [403, "forbidden"];
  }
  return undefined;
}

/** The exits answer for a path and a session, or undefined when the path is not an exits one. */
function exitsAnswer(path, token) {
  const st = settlementsAnswer(path, token);
  if (st) return st;
  const clearer = token === "e2e-clearer";
  const sees = token === "e2e-exits" || clearer;
  if (path === "/api/v1/me/exit") return [200, token === "e2e-employee" ? EX_MINE : { exit: null, terms: EX_TERMS }];
  // Z-27g (D-14 (6)): the former employee's approved settlement, on screen (Lalitha's figures).
  if (path === "/api/v1/me/exit/settlement") return token === "e2e-former" ? [200, ST[207]] : [404, "not_found"];
  if (path === "/api/v1/hr/exits/settings") return token === "e2e-exits" ? [200, EX_SETTINGS] : [403, "forbidden"];
  if (path === "/api/v1/hr/exits") return sees ? [200, exOverview(clearer ? EX_CLEARER_ROWS : EX_ROWS)] : [403, "forbidden"];
  // UX-E-110 (D-78 (5)): Kavya's laptop not returned, with HR's recovery (a long note); a returned
  // phone's withdrawn recovery on record. Exit managers only.
  const ar = /^\/api\/v1\/hr\/exits\/([^/]+)\/asset-recoveries$/.exec(path);
  if (ar) {
    if (token !== "e2e-exits") return [403, "forbidden"];
    const rec = (n, over) => ({
      id: id(2500 + n), custodyId: id(2510 + n), asset: "ThinkPad T14 Gen 4 with docking station and charger (LAP-0101)", value: "30000.00",
      note: "Not returned by the last working day; written-down value after three years, as the asset policy sets for laptops",
      status: "active", addedBy: "Priya Venkatesh", addedAt: "2026-12-14T05:00:00Z", withdrawnAt: null, ...over,
    });
    const active = rec(1);
    return [200, {
      canChange: true,
      assets: [{ custodyId: id(2511), assetId: id(1601), tag: "LAP-0101", name: "ThinkPad T14 Gen 4 with docking station and charger", category: "laptop", assignedOn: "2024-04-15", purchaseValue: "142000.00", recovery: active }],
      recoveries: [active, rec(2, { custodyId: id(2512), asset: "Pixel 8 (PH-0007)", value: "12000.00", note: "Phone not returned", status: "withdrawn", withdrawnAt: "2026-12-15T05:00:00Z" })],
    }];
  }
  const m = /^\/api\/v1\/hr\/exits\/([^/]+)$/.exec(path);
  if (!m) return undefined;
  const r = (clearer ? EX_CLEARER_ROWS : sees ? EX_ROWS : []).find((x) => x.id === m[1]);
  return r ? [200, exDetail(r, clearer)] : [404, "not_found"];
}

// Tax proofs (TAX-002; IMP-138): the employee's proofs in every state (under review with a long
// file name, needs info with a long note, verified at a lower amount, rejected, not submitted,
// not declared) and payroll's queue with every status, the longest name, crore amounts, a row
// without a branch and the payroll user's own proof (never theirs to decide).
const TP_LONG = "Venkatanarasimharajuvaripeta Subramaniam Ramachandran Iyengar";
const tpFile = (n, name) => ({ id: id(2400 + n), purpose: "tax_proof", originalName: name, contentType: "application/pdf", sizeBytes: 48211 + n * 1000, status: "ready", createdAt: "2026-12-10T05:30:00Z" });
const tpPerson = (n, name) => ({ id: `01937000-0000-7000-8000-0000000d${String(n).padStart(4, "0")}`, code: `ATS-${String(n).padStart(6, "0")}`, name });
const tpProof = (n, employee, over) => ({
  id: id(2300 + n), employee, taxYear: 2026, section: "c80", item: (over?.section ?? "c80") === "c80" ? "elss" : null, declared: "150000.00", claimed: "150000.00", verified: null, status: "submitted",
  reason: null, round: 1, version: 1, submittedAt: "2026-12-10T05:30:00Z", reviewedAt: null, files: [tpFile(n, "ELSS statement.pdf")], ...over,
});
const TP_DIVYA = tpPerson(102, "Divya Natarajan");
const TP_NOTE =
  "Two of the twelve rent receipts (August and September) are missing, and the rental agreement on file ended in June; upload the renewed agreement with the landlord's PAN as the rent is above the threshold.";
const TP_MINE = {
  taxYear: 2026, regime: "old", proofsDue: "2027-02-15", deadlinePassed: false, yearClosed: false,
  items: [
    { section: "c80", item: "elss", declared: "150000.00", proof: tpProof(1, TP_DIVYA, { files: [tpFile(1, "ELSS_statement_and_LIC_premium_receipt_for_Tax_Year_2026-27_self_attested_final_v3.pdf"), tpFile(2, "PPF passbook.pdf")] }) },
    { section: "hra", item: null, declared: "300000.00", proof: tpProof(2, TP_DIVYA, { section: "hra", item: null, declared: "300000.00", claimed: "300000.00", status: "needs_info", reason: TP_NOTE, round: 2, version: 3, reviewedAt: "2026-12-12T05:30:00Z", files: [tpFile(3, "Rent receipts April to July.pdf")] }) },
    { section: "d80d_self", item: null, declared: "0.00", proof: null },
    { section: "d80d_parents", item: null, declared: "0.00", proof: null },
    { section: "home_loan", item: null, declared: "200000.00", proof: tpProof(3, TP_DIVYA, { section: "home_loan", item: null, declared: "200000.00", claimed: "186400.00", verified: "180000.00", status: "verified", reason: "One instalment falls in the next tax year.", version: 2, reviewedAt: "2026-12-12T05:30:00Z", files: [tpFile(4, "Interest certificate.pdf")] }) },
    { section: "d80dd", item: null, declared: "75000.00", proof: tpProof(4, TP_DIVYA, { section: "d80dd", item: null, declared: "75000.00", claimed: "75000.00", status: "rejected", reason: "The certificate is not self-attested.", version: 2, reviewedAt: "2026-12-12T05:30:00Z", files: [tpFile(5, "Disability certificate.png")] }) },
    { section: "d80ddb", item: null, declared: "0.00", proof: null },
    { section: "d80e", item: null, declared: "30000.00", proof: null },
    { section: "d80g", item: null, declared: "0.00", proof: null },
    { section: "nps", item: null, declared: "0.00", proof: null },
    { section: "previous", item: null, declared: "0.00", proof: null },
  ],
};
const TP_ROWS = [
  [11, tpPerson(102, "Divya Natarajan"), "Chennai HQ", { declared: "74000.00", claimed: "74000.00" }],
  [12, tpPerson(103, "Arjun Mehta"), "Bengaluru", { claimed: "128000.00", submittedAt: "2026-12-04T05:30:00Z" }],
  [13, tpPerson(104, TP_LONG), "Coimbatore and the Western Ghats delivery centre", { section: "home_loan", declared: "12500000.00", claimed: "12500000.00" }],
  [14, tpPerson(105, "Farhan Ahmed"), "Coimbatore", { section: "hra", declared: "216000.00", claimed: "180000.00", status: "needs_info", reason: TP_NOTE }],
  [15, tpPerson(106, "Meena Krishnan"), "Chennai HQ", { section: "d80g", declared: "20000.00", claimed: "20000.00", verified: "20000.00", status: "verified", reviewedAt: "2026-12-12T05:30:00Z" }],
  [16, tpPerson(107, "Vikram Iyer"), null, { declared: "90000.00", claimed: "90000.00", status: "rejected", reason: "The statement is not self-attested." }],
  [17, { id: "01937000-0000-7000-8000-0000000d0163", code: "ATS-000063", name: "Lakshmi Sundaram" }, "Chennai HQ", { section: "hra", declared: "240000.00", claimed: "240000.00" }],
].map(([n, employee, branch, over]) => ({ proof: tpProof(n, employee, over), branch }));
const tpRow = ({ proof: p, branch }) => ({
  id: p.id, employee: p.employee, branch, section: p.section, item: p.item, declared: p.declared, claimed: p.claimed, verified: p.verified, status: p.status,
  submittedAt: p.submittedAt, reviewedAt: p.reviewedAt, files: p.files.length,
});
const tpDetail = ({ proof: p, branch }) => ({
  ...p, branch, round: p.status === "needs_info" ? 2 : 1,
  eligibleLimit: p.section === "c80" ? "150000.00" : p.section === "home_loan" ? "200000.00" : null,
  particulars: p.section === "hra"
    ? { party: "landlord", name: "Kamala Natarajan Subramaniam", address: "14 Fictional Street, Chennai 600001", relation: "None",
        panMasked: "•••••4321K", panAsked: true, missing: [] }
    : p.section === "home_loan"
      ? { party: "lender", name: "Fictional Home Finance", address: null, relation: null, panMasked: null, panAsked: true, missing: ["address", "pan"] }
      : null,
  reviewedBy: p.reviewedAt ? { id: id(2399), name: "Priya Venkatesh" } : null,
  files: p.status === "needs_info" ? [tpFile(20, "Rent receipts April to July.pdf"), tpFile(21, "Rental agreement 2025-26.pdf")] : p.files,
  history: [
    { action: "submitted", status: "submitted", claimed: p.claimed, verified: null, reason: null, round: 1, at: "2026-12-02T05:30:00Z" },
    ...(p.status === "needs_info"
      ? [
          { action: "needs_info", status: "needs_info", claimed: p.claimed, verified: null, reason: "The rental agreement is missing.", round: 1, at: "2026-12-05T05:30:00Z" },
          { action: "resubmitted", status: "submitted", claimed: p.claimed, verified: null, reason: null, round: 2, at: "2026-12-08T05:30:00Z" },
          { action: "needs_info", status: "needs_info", claimed: p.claimed, verified: null, reason: p.reason, round: 2, at: "2026-12-12T05:30:00Z" },
        ]
      : p.status === "verified" || p.status === "rejected"
        ? [{ action: p.status, status: p.status, claimed: p.claimed, verified: p.verified, reason: p.reason, round: 1, at: "2026-12-12T05:30:00Z" }]
        : []),
  ],
  earlierFiles: p.status === "needs_info" ? [tpFile(22, "Rent receipts April to June.pdf")] : [],
});
Object.assign(LISTS, {
  "/api/v1/me/tax-proofs": TP_MINE,
  "/api/v1/payroll/tax-proofs": {
    taxYear: 2026, proofsDue: "2027-02-15",
    counts: { submitted: 4, needsInfo: 1, verified: 1, rejected: 1, toReview: 5, done: 2, all: 7 },
    oldestSubmittedAt: "2026-12-04T05:30:00Z",
    outstanding: 22,
    lastReminder: { at: "2026-12-12T05:30:00Z", recipients: 24, by: { id: "01937000-0000-7000-8000-0000000d0163", name: "Lakshmi Sundaram" } },
    data: TP_ROWS.map(tpRow),
  },
  ...Object.fromEntries(TP_ROWS.map((r) => [`/api/v1/payroll/tax-proofs/${r.proof.id}`, tpDetail(r)])),
});

const problem = (res, status, code) => {
  res.writeHead(status, { "content-type": "application/problem+json" });
  res.end(JSON.stringify({ type: "about:blank", title: code, status, code }));
};

/** IMP-133: approved and submitted hours by week or month for the asked range, fictional. */
function projectHours(url) {
  const q = new URL(url, "http://mock").searchParams;
  const grain = q.get("grain") === "month" ? "month" : "week";
  const from = q.get("from") ?? "2026-09-21";
  const to = q.get("to") ?? "2026-12-16";
  const data = [];
  let d = new Date(`${from}T00:00:00Z`);
  for (let i = 0; d.toISOString().slice(0, 10) <= to && i < 60; i++) {
    const start = d.toISOString().slice(0, 10);
    const base = grain === "week" ? 96 + ((i * 37) % 48) : 640 + ((i * 53) % 180);
    data.push({ projectId: id(951), periodStart: start, approvedHours: `${base}.00`, pendingHours: grain === "week" && i % 4 === 3 ? "16.00" : "0.00" });
    if (grain === "month") data.push({ projectId: id(953), periodStart: start, approvedHours: `${120 + i * 10}.50`, pendingHours: "0.00" });
    d = grain === "week" ? new Date(d.getTime() + 7 * 86_400_000) : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  }
  return { grain, from, to, data };
}

/** A request that sends a cursor gets the list as its last page, so a client that reads every
 *  page (the org chart, IMP-139) stops after the second. */
// ---- Profile changes (IMP-143; HR-008): worst-case contact details, a pending bank change with
// a long bank name and note, a rejected PAN correction with a long reason, an approved change,
// and the approver's inbox items with what is on file now. Fictional data only; no Aadhaar.
const PC_NAME = "Meenakshi Sundaram Ramachandran Venkataraghavan";
const PC_CONTACT = {
  mobilePhone: "+91 98401 23456",
  personalEmail: "meenakshi.sundaram.ramachandran.venkataraghavan.home@personal-mail.example",
  currentAddress: "Flat 12B, Sri Venkateswara Residency, 4th Cross Street, Venkatanarasimharajuvaripeta Extension",
  currentCity: "Chennai",
  currentPin: "600017",
  permanentAddress: "Door 7, Agraharam Street, Thiruvidaimaruthur",
  permanentCity: "Kumbakonam",
  permanentPin: "612104",
  emergencyContactName: "Ramachandran Venkataraghavan Srinivasaraghavan",
  emergencyContactRelation: "Father",
  emergencyContactPhone: "+91 90000 00002",
};
const pcChange = (n, over = {}) => ({
  id: id(n),
  changeType: "bank_account",
  status: "pending",
  employee: { id: id(802), employeeCode: "ATS-000291", displayName: PC_NAME },
  note: null,
  bankAccount: {
    bankName: "Example Co-operative Urban Bank of Venkatanarasimharajuvaripeta",
    branchName: "Saravanampatti Technology Park Extension Counter",
    accountNumberLast4: "9054",
    ifsc: "TEST0000001",
    accountHolderName: PC_NAME,
    accountType: "salary",
    makePrimary: true,
  },
  panMasked: null,
  proofDocumentId: null,
  approvalRequestId: id(n + 1),
  requestedAt: "2026-12-14T05:00:00Z",
  decidedAt: null,
  decidedBy: null,
  decisionReason: null,
  ...over,
});
const PC_MINE = [
  pcChange(1801, { note: "My salary account moved to the branch near the new office in Saravanampatti.", proofDocumentId: id(1820) }),
  pcChange(1803, {
    changeType: "pan",
    bankAccount: null,
    panMasked: "•••••3412K",
    status: "rejected",
    requestedAt: "2026-12-02T05:00:00Z",
    decidedAt: "2026-12-03T09:00:00Z",
    decidedBy: { id: id(900), displayName: "Karthik Raman" },
    decisionReason: "The PAN card copy shows a different date of birth from your record. Upload a clearer scan and send it again.",
  }),
  pcChange(1805, { status: "approved", requestedAt: "2026-11-10T05:00:00Z", decidedAt: "2026-11-11T05:00:00Z", decidedBy: { id: id(900), displayName: "Karthik Raman" } }),
];
const PC_INBOX = [
  PC_MINE[0],
  pcChange(1807, {
    changeType: "pan",
    bankAccount: null,
    panMasked: "•••••1234Z",
    employee: { id: id(803), employeeCode: "ATS-000292", displayName: "Subramaniam Venkatanarasimharajuvaripeta Krishnamurthy" },
  }),
  // Z-41e (IMP-345): a new permanent address, long, for a records manager to approve.
  pcChange(1809, {
    changeType: "personal_details",
    bankAccount: null,
    details: {
      field: "permanent_address",
      firstName: null,
      middleName: null,
      lastName: null,
      birthDate: null,
      gender: null,
      permanentAddress: "Flat 14B, Sri Venkateswara Residency, 3rd Cross, Lakshmipuram Extension, near the Vinayagar temple",
      permanentCity: "Thiruvananthapuram",
      permanentPin: "695004",
    },
  }),
];
const PC_CURRENT = {
  primaryAccount: { bankName: null, accountNumberLast4: "6789", ifsc: "TEST0001234", accountHolderName: PC_NAME },
  panMasked: "•••••3412K",
  personal: {
    firstName: "Meenakshi",
    middleName: null,
    lastName: "Venkataraghavan",
    birthDate: "1990-05-14",
    gender: "female",
    permanentAddress: "Door 7, Agraharam Street, Thiruvidaimaruthur",
    permanentCity: "Kumbakonam",
    permanentPin: "612104",
  },
};
Object.assign(LISTS["/api/v1/me/profile"], {
  contact: PC_CONTACT,
  editable: ["preferredName", "mobilePhone", "personalEmail", "currentAddress", "currentCity", "currentPin", "emergencyContactName", "emergencyContactRelation", "emergencyContactPhone"],
  hrOwned: ["legalName", "birthDate", "gender", "joiningDate", "employeeCode", "workEmail", "position", "department", "designation", "branch", "reportingManager", "status", "permanentAddress", "permanentCity", "permanentPin"],
  changeRequest: ["bankAccount", "pan"],
  // UX-B-019 (00274): the person's own joining date and About paragraph, and the designation's grade.
  joiningDate: "2021-07-12",
  about: "Builds the services behind the retail and insurance products, and mentors two engineers on the Platform team.",
});
LISTS["/api/v1/me/profile"].employee.position.grade = { id: id(961), code: "G4", name: "Senior" };
LISTS[`/api/v1/employees/${id(802)}`].contact = PC_CONTACT;
LISTS[`/api/v1/employees/${id(802)}`].about = LISTS["/api/v1/me/profile"].about;
LISTS["/api/v1/me/change-requests"] = { data: PC_MINE };
LISTS["/api/v1/change-requests"] = { data: PC_INBOX };
for (const c of PC_INBOX) LISTS[`/api/v1/change-requests/${c.id}`] = { ...c, current: PC_CURRENT };
LISTS["/api/v1/approvals/inbox"].data.push(
  ...PC_INBOX.map((c, i) => ({
    id: c.approvalRequestId,
    requestType: c.changeType === "pan" ? "employee.pan_change" : c.changeType === "personal_details" ? "employee.detail_change" : "employee.bank_change",
    subjectId: c.id,
    requestedBy: { id: id(931 + i), displayName: c.employee.displayName },
    status: "pending",
    submittedAt: c.requestedAt,
    decidedAt: null,
    steps: [{ id: id(1841 + i), stepNumber: 1, approver: { id: id(900), displayName: "Karthik Raman" }, status: "pending", decidedAt: null, decidedBy: null, comment: null }],
  })),
);
// IMP-159: the inbox's marks (overdue, escalated to the caller, held by delegation), the
// approver's delegations and Admin › Approvals (e2e/approval-delegation.spec.ts).
{
  const inboxItems = LISTS["/api/v1/approvals/inbox"].data;
  if (inboxItems[0]) Object.assign(inboxItems[0], { actingAs: "approver", overdue: true });
  if (inboxItems[1]) Object.assign(inboxItems[1], { actingAs: "escalated", overdue: true });
  if (inboxItems[2]) Object.assign(inboxItems[2], { actingAs: "delegate", overdue: false, delegatedBy: { id: id(950), displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan" } });
}
LISTS["/api/v1/approval-settings"] = {
  reminderWorkingDays: 2,
  escalationWorkingDays: 5,
  delegationEnabled: true,
  hrStepWorkFromHome: false,
  hrStepCorrections: true,
  source: "Owner decision 2026-12-16 (item 14); provisional default (BR-APR-001)",
  version: '"1"',
};
LISTS["/api/v1/me/approval-delegates"] = { data: [{ id: id(951), displayName: "Divya Raghunathan" }, { id: id(950), displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan" }] };
LISTS["/api/v1/me/approval-delegations"] = {
  delegationEnabled: true,
  data: [
    { id: id(1961), from: { id: "0190a0a0-0000-7000-8000-0000000000a1", displayName: "Karthik Raman" }, to: { id: id(951), displayName: "Divya Raghunathan" }, startDate: "2026-12-28", endDate: "2027-01-02",
      reason: "Year-end family trip to Madurai and Rameswaram; back on the 4th", status: "scheduled", createdAt: "2026-12-15T05:00:00Z", cancelledAt: null, delegateCanDecide: true },
    { id: id(1962), from: { id: id(950), displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan" }, to: { id: "0190a0a0-0000-7000-8000-0000000000a1", displayName: "Karthik Raman" }, startDate: "2026-12-14",
      endDate: "2026-12-18", reason: "Client visit", status: "active", createdAt: "2026-12-12T05:00:00Z", cancelledAt: null, delegateCanDecide: true },
  ],
};

function lastPage(url, body) {
  if (!body?.page?.nextCursor || !new URL(url, "http://mock").searchParams.has("cursor")) return body;
  return { ...body, page: { ...body.page, nextCursor: null } };
}

// ---- The platform zone (IMP-130): its own cookie; a company session is never valid here. ----
const P_SESSIONS = {
  "e2e-platform": {
    admin: { id: "0190a0a0-0000-7000-8000-0000000000f1", email: "ravi@platform.example", displayName: "Ravi Menon" },
    twoStepEnrolled: true,
    twoStepVerified: true,
    idleExpiresAt: "2026-12-16T10:30:00Z",
    absoluteExpiresAt: "2026-12-16T22:00:00Z",
    csrfToken: "e2e-platform-csrf",
  },
};
const P_TENANTS = [
  ["0190a0a0-0000-7000-8000-0000000001a1", "Acubetech Solutions Pvt Ltd", "acubetech", "ATS", "active", 31, 18, "2026-12-15", false],
  ["0190a0a0-0000-7000-8000-0000000001a2", "Banyan Retail", "banyan-retail", "BNY", "suspended", 40, 0, "2026-11-30", false],
  ["0190a0a0-0000-7000-8000-0000000001a3", "Kestrel Labs", "kestrel-labs", "KST", "active", 0, 0, null, true],
  ["0190a0a0-0000-7000-8000-0000000001a4", "Sri Venkateswara Agro Processing and Cold Storage Industries Private Limited", "sri-venkateswara-agro-processing-cold-storage", "SVAPCS", "active", 1240, 960, "2026-12-16", false],
  ["0190a0a0-0000-7000-8000-0000000001a5", "Tidewater Logistics", "tidewater", "TDW", "active", 12, 9, "2026-12-14", false],
];
const P_TENANT_LIST = P_TENANTS.map(([id, name, slug, prefix, status]) => ({
  id,
  name,
  legalName: name === "Kestrel Labs" ? "Kestrel Labs Private Limited" : null,
  slug,
  employeeIdPrefix: prefix,
  status,
  timezone: slug === "tidewater" ? "Asia/Dubai" : "Asia/Kolkata",
  suspendedAt: status === "suspended" ? "2026-12-02T05:00:00Z" : null,
  createdAt: "2026-11-01T05:00:00Z",
  demo: false,
}));
const P_EVENTS = [
  ["platform.tenant_suspended", "Banyan Retail"],
  ["platform.tenant_created", "Kestrel Labs"],
  ["platform.first_admin_invitation_reissued", "Kestrel Labs"],
  ["platform.sign_in_failed", null],
  ["platform.two_step_succeeded", null],
  ["platform.tenant_created", "Sri Venkateswara Agro Processing and Cold Storage Industries Private Limited"],
].map(([action, tenant], i) => ({
  id: `0190a0a0-0000-7000-8000-0000000002${String(10 + i)}`,
  occurredAt: `2026-12-15T0${9 - i}:30:00Z`,
  admin: { id: "0190a0a0-0000-7000-8000-0000000000f1", displayName: "Ravi Menon" },
  action,
  targetTenantId: tenant ? P_TENANT_LIST.find((t) => t.name === tenant)?.id ?? null : null,
  targetTenantName: tenant,
  details: {},
  requestId: null,
}));
const P_ANSWERS = {
  "/api/v1/platform/overview": {
    totals: { companies: 5, active: 4, suspended: 1, employees: 1323, activeUsers: 987, openRequests: 2 },
    companies: P_TENANTS.map(([id, name, , , status, employees, activeUsers, lastSignInOn, pending], i) => ({
      id,
      name,
      status,
      createdAt: "2026-11-01T05:00:00Z",
      suspendedAt: status === "suspended" ? "2026-12-02T05:00:00Z" : null,
      employees,
      activeUsers,
      lastSignInOn,
      openRequests: i === 0 ? 2 : 0,
      firstAdminPending: pending,
      reissueAvailableAt: pending ? "2026-12-15T10:00:00Z" : null,
    })),
    security: { admins: 2, adminsWithTwoStep: 1, lockedAdmins: 0, failedSignIns24h: 3, alerts24h: 0, urgentAlerts24h: 0 },
    recentEvents: P_EVENTS,
  },
  "/api/v1/platform/tenants": { data: P_TENANT_LIST, page: { limit: 100, nextCursor: null } },
  "/api/v1/platform/audit-events": { data: P_EVENTS, page: { limit: 50, nextCursor: null } },
  // Z-50a: each company's trial and seats (Kestrel Labs on a trial).
  ...Object.fromEntries(
    P_TENANTS.map(([id, , , , , employees, , , pending]) => [
      `/api/v1/platform/tenants/${id}/limits`,
      pending
        ? { state: "trial", trialEndsOn: "2027-01-15", graceEndsOn: "2027-01-29", seatLimit: 25, seatsUsed: employees }
        : { state: "none", trialEndsOn: null, graceEndsOn: null, seatLimit: null, seatsUsed: employees },
    ]),
  ),
};

function platformAnswer(req, res, path) {
  const token = /(?:^|;\s*)__Host-acube_platform_session=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
  const session = token && P_SESSIONS[token];
  if (!session) return problem(res, 401, "unauthenticated");
  const body = path === "/api/v1/platform/auth/session" ? session : P_ANSWERS[path];
  if (req.method !== "GET" || !body) return problem(res, 404, "not_found");
  res.writeHead(200, { "content-type": "application/json" });
  return res.end(JSON.stringify(body));
}

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/healthz") return res.end("ok");
  const ppath = (req.url ?? "").split("?")[0];
  if (ppath.startsWith("/api/v1/platform/")) return platformAnswer(req, res, ppath);
  // IMP-149: this server offers Google sign-in (a test provider in the real-API journeys).
  if (req.method === "GET" && req.url === "/api/v1/auth/sign-in-methods") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ google: true }));
  }
  // Any token is a live invitation here (16-03-c1 layout checks only).
  if (req.method === "POST" && req.url === "/api/v1/auth/invitations/inspect") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(
      JSON.stringify({
        organizationName: "ATS Technologies",
        email: "meena.krishnan.subramaniam@ats.example",
        displayName: "Meena Krishnan",
        expiresAt: "2026-12-18T08:30:00Z",
        methods: ["password", "google"],
      }),
    );
  }
  // IMP-127: this session's API is down, so every call answers 503 `unavailable`.
  if (/(?:^|;\s*)__Host-acube_session=e2e-unavailable(?:;|$)/.test(req.headers.cookie ?? ""))
    return problem(res, 503, "unavailable");
  const path = (req.url ?? "").split("?")[0];
  const tsm =
    /^\/api\/v1\/me\/timesheets\/(\d{4}-\d{2}-\d{2})(\/projects)?$/.exec(path);
  const hours = path === "/api/v1/project-hours";
  const body = tsm
    ? tsm[2]
      ? tsProjects(tsm[1])
      : tsWeek(tsm[1])
    : hours
      ? projectHours(req.url ?? "")
      : lastPage(req.url ?? "", LISTS[path] ?? ONB_LISTS[path] ?? HD_LISTS[path]);
  const mine = path === "/api/v1/me/onboarding";
  const known =
    hours ||
    path === "/api/v1/auth/session" ||
    Object.hasOwn(LISTS, path) ||
    Object.hasOwn(ONB_LISTS, path) ||
    Object.hasOwn(HD_LISTS, path) ||
    mine ||
    exitsAnswer(path, "") !== undefined ||
    !!tsm;
  if (req.method !== "GET" || !known) return problem(res, 404, "not_found");
  const token = /(?:^|;\s*)__Host-acube_session=([^;]+)/.exec(
    req.headers.cookie ?? "",
  )?.[1];
  const session = token && SESSIONS[token];
  if (!session) return problem(res, 401, "unauthenticated");
  if (mine && token !== "e2e-joiner") return problem(res, 404, "not_found");
  const ex = exitsAnswer(path, token);
  if (ex) {
    if (ex[0] !== 200) return problem(res, ex[0], ex[1]);
    res.writeHead(200, { "content-type": "application/json", etag: ex[1].version ?? '"1"' });
    return res.end(JSON.stringify(ex[1]));
  }
  res.writeHead(200, { "content-type": "application/json", etag: '"1"' });
  // A dated report answers for the day asked (the screen shows only the chosen day's report).
  const asOf = new URLSearchParams((req.url ?? "").split("?")[1] ?? "").get("asOf");
  const dated = asOf && body && typeof body === "object" && "asOf" in body ? { ...body, asOf } : body;
  const answer = path === "/api/v1/me/notifications" ? notificationsFor(req.url ?? "", dated) : dated;
  res.end(JSON.stringify(path === "/api/v1/auth/session" ? session : mine ? ONB_MINE : answer));
}).listen(port, "127.0.0.1");

// Signed in now (IMP-216, KL-75): live sessions with worst-case names, an IPv6 address and a missing device.
LISTS["/api/v1/live-sessions"] = {
  data: [
    {
      id: id(9301),
      user: { userId: id(701), displayName: "Karthik Raman", email: "karthik@ats.example" },
      createdAt: "2026-12-19T03:10:00Z",
      lastSeenAt: "2026-12-19T04:42:00Z",
      ip: "2001:db8:85a3:0000:0000:8a2e:0370:7334",
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      current: false,
    },
    {
      id: id(9302),
      user: { userId: id(9310), displayName: "Meenakshi Sundaram Ramachandran Venkataraghavan", email: "meenakshi.sundaram.ramachandran.venkataraghavan@ats.example" },
      createdAt: "2026-12-19T02:00:00Z",
      lastSeenAt: "2026-12-19T04:40:00Z",
      ip: null,
      userAgent: null,
      current: false,
    },
    {
      id: id(9303),
      user: { userId: id(9311), displayName: "Asha Admin", email: "asha@ats.example" },
      createdAt: "2026-12-19T01:00:00Z",
      lastSeenAt: "2026-12-19T04:30:00Z",
      ip: "203.0.113.24",
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      current: true,
    },
  ],
  total: 3,
};

// KL-116 (IMP-389; design 04-06 and 02-07): a fulfilled second-administrator request, with a long
// recipient name, and the platform team's open requests (the longest company name included).
LISTS["/api/v1/second-admin-request"] = {
  available: false,
  request: {
    id: id(9401),
    status: "fulfilled",
    requestedAt: "2026-12-02T04:30:00Z",
    expiresAt: "2026-12-09T04:30:00Z",
    fulfilledAt: "2026-12-03T08:30:00Z",
    invitationExpiresAt: "2026-12-06T08:30:00Z",
    closedAt: null,
    recipientName: "Venkatanarasimharajuvaripeta Subramaniam Arunachalam",
    requestedByName: "Asha A",
  },
};
P_ANSWERS["/api/v1/platform/second-admin-requests"] = {
  data: P_TENANT_LIST.slice(0, 2).map((t, i) => ({
    id: `0193a7${i}0-0000-7000-8000-00000000940${i}`,
    tenantId: t.id,
    tenantName: t.name,
    requestedAt: "2026-12-05T04:00:00Z",
    expiresAt: "2026-12-12T04:00:00Z",
  })),
  page: { limit: 100, nextCursor: null },
};

// KL-116 part 2 (IMP-391; design 04-07 and 02-07): an open suspension request about the person with
// the long name, and the platform team's list.
LISTS[`/api/v1/users/${id(702)}/suspension-request`] = {
  available: false,
  otherOpen: false,
  request: { id: id(9501), status: "open", reasonCode: "hostile_or_compromised_account", requestedAt: "2026-12-07T12:50:00Z", decidedAt: null },
};
P_ANSWERS["/api/v1/platform/suspension-requests"] = {
  data: P_TENANT_LIST.slice(0, 2).map((t, i) => ({
    id: `0193b7${i}0-0000-7000-8000-00000000950${i}`,
    tenantId: t.id,
    tenantName: t.name,
    reasonCode: i === 0 ? "other" : "hostile_or_compromised_account",
    requestedAt: i === 0 ? "2026-12-01T05:30:00Z" : "2026-12-07T12:50:00Z",
    status: i === 0 ? "dismissed" : "open",
  })),
  page: { limit: 100, nextCursor: null },
};
// The sign-in history of the person with the long name (D-06), so their page shows a real one.
LISTS[`/api/v1/users/${id(702)}/status-changes`] = {
  data: [
    {
      id: id(9511),
      status: "active",
      reason: "issue_resolved",
      note: "Laptop replaced after the phishing report; sign-in restored.",
      changedBy: { id: id(701), displayName: "Karthik Raman" },
      changedAt: "2026-12-04T06:15:00Z",
      requestId: null,
    },
    {
      id: id(9512),
      status: "disabled",
      reason: "suspected_compromise",
      note: null,
      changedBy: { id: id(701), displayName: "Karthik Raman" },
      changedAt: "2026-12-03T09:40:00Z",
      requestId: null,
    },
  ],
};

// D-52 (IMP-393): Settings › Network access, off, with another org admin's request waiting.
LISTS["/api/v1/organization/ip-allowlist"] = {
  enabled: false,
  ranges: ["198.51.100.0/24", "2001:db8:4c2a:91f0::/64"],
  updatedAt: "2026-12-24T05:00:00Z",
  callerAddress: "198.51.100.7",
  callerAllowed: true,
  secondAdminAvailable: true,
  request: {
    id: id(9601),
    status: "open",
    ranges: ["198.51.100.0/24", "2001:db8:4c2a:91f0::/64"],
    requestedBy: "Meenakshi Sundaram Ramachandran Venkataraghavan",
    requestedByMe: false,
    requestedAt: "2026-12-24T05:00:00Z",
    expiresAt: "2026-12-27T05:00:00Z",
  },
};
