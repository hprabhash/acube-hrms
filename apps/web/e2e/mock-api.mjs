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

const port = Number(process.argv[2] ?? 3199); // node e2e/mock-api.mjs <port>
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
});
export const SESSIONS = {
  "e2e-employee": {
    ...base("Divya Natarajan", "divya@ats.example"),
    permissions: [],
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
      "organization.settings.manage",
      "holidays.calendar.manage",
      "holidays.view",
      "audit.view",
      "access.roles.view",
      "organization.settings.view",
    ].map(grant),
  },
};

const LISTS = {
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
const branch = (n, code, name, city, state, status = "active") => ({ id: id(100 + n), code, name, city, state, status, version: `"${n}"` });
const holidays = [
  ["2026-01-01", "New Year's Day"],
  ["2026-01-15", "Pongal"],
  ["2026-01-26", "Republic Day"],
  ["2026-04-14", "Tamil New Year and Dr Ambedkar Jayanti (observed by every branch)"],
  ["2026-08-15", "Independence Day"],
  ["2026-11-08", "Deepavali"],
].map(([date, name], i) => ({ id: id(300 + i), date, name }));
Object.assign(LISTS, {
  "/api/v1/branches": {
    data: [
      branch(1, "CHN", "Chennai head office", "Chennai", "Tamil Nadu"),
      branch(2, "CBE", "Coimbatore", "Coimbatore", "Tamil Nadu"),
      branch(3, "BLR-KORAMANGALA", "Bengaluru Koramangala innovation and delivery centre", "Bengaluru", "Karnataka"),
      branch(4, "PUN", "Pune", null, null, "inactive"),
    ],
  },
  "/api/v1/departments": {
    data: [
      { id: id(201), name: "Engineering", parentDepartmentId: null, status: "active", version: '"1"' },
      { id: id(202), name: "Quality Assurance and Release Management", parentDepartmentId: id(201), status: "active", version: '"2"' },
      { id: id(203), name: "Human Resources", parentDepartmentId: null, status: "active", version: '"3"' },
      { id: id(204), name: "Legacy Support", parentDepartmentId: null, status: "inactive", version: '"4"' },
    ],
  },
  "/api/v1/designations": {
    data: ["Engineer", "Senior Engineer", "Principal Engineer, Platform Reliability and Developer Experience", "HR Executive"].map((name, i) => ({
      id: id(250 + i),
      name,
      status: "active",
      version: `"${i + 1}"`,
    })),
  },
  "/api/v1/holiday-calendars": {
    data: [
      { id: id(401), year: 2026, status: "draft", publishedAt: null, branch: null, holidays },
      { id: id(402), year: 2025, status: "published", publishedAt: "2025-01-02T04:00:00Z", branch: null, holidays: [] },
    ],
  },
  "/api/v1/me/holidays": { data: holidays },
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
    updatedAt: "2026-12-05T00:00:00Z",
  },
});

const problem = (res, status, code) => {
  res.writeHead(status, { "content-type": "application/problem+json" });
  res.end(JSON.stringify({ type: "about:blank", title: code, status, code }));
};

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/healthz") return res.end("ok");
  // Any token is a live invitation here (16-03-c1 layout checks only).
  if (req.method === "POST" && req.url === "/api/v1/auth/invitations/inspect") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(
      JSON.stringify({
        organizationName: "ATS Technologies",
        email: "meena.krishnan.subramaniam@ats.example",
        displayName: "Meena Krishnan",
        expiresAt: "2026-12-18T08:30:00Z",
        methods: ["password"],
      }),
    );
  }
  const path = (req.url ?? "").split("?")[0];
  const known = path === "/api/v1/auth/session" || Object.hasOwn(LISTS, path);
  if (req.method !== "GET" || !known) return problem(res, 404, "not_found");
  const token = /(?:^|;\s*)__Host-acube_session=([^;]+)/.exec(
    req.headers.cookie ?? "",
  )?.[1];
  const session = token && SESSIONS[token];
  if (!session) return problem(res, 401, "unauthenticated");
  res.writeHead(200, { "content-type": "application/json", etag: '"1"' });
  res.end(JSON.stringify(path === "/api/v1/auth/session" ? session : LISTS[path]));
}).listen(port, "127.0.0.1");
