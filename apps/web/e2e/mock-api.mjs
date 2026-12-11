// A stand-in for the Go API in the layout and accessibility browser tests
// (behaviour runs against the real API: playwright.real-api.config.ts). It
// answers GET /api/v1/auth/session, /me/sessions and /me/trusted-devices, and POST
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
      "holidays.calendar.manage",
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
  const known = req.url === "/api/v1/auth/session" || Object.hasOwn(LISTS, req.url ?? "");
  if (req.method !== "GET" || !known) return problem(res, 404, "not_found");
  const token = /(?:^|;\s*)__Host-acube_session=([^;]+)/.exec(
    req.headers.cookie ?? "",
  )?.[1];
  const session = token && SESSIONS[token];
  if (!session) return problem(res, 401, "unauthenticated");
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(req.url === "/api/v1/auth/session" ? session : LISTS[req.url]));
}).listen(port, "127.0.0.1");
