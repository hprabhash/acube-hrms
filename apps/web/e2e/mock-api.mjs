// A stand-in for the Go API in browser tests, until the identity slice (S2)
// serves sessions. It answers only GET /api/v1/auth/session with contract-shaped
// Session fixtures (synthetic people, @ats.example), chosen by the session
// cookie; anything else is a 404 problem. Test infrastructure only: production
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

const problem = (res, status, code) => {
  res.writeHead(status, { "content-type": "application/problem+json" });
  res.end(JSON.stringify({ type: "about:blank", title: code, status, code }));
};

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/healthz") return res.end("ok");
  if (req.method !== "GET" || req.url !== "/api/v1/auth/session")
    return problem(res, 404, "not_found");
  const token = /(?:^|;\s*)__Host-acube_session=([^;]+)/.exec(
    req.headers.cookie ?? "",
  )?.[1];
  const session = token && SESSIONS[token];
  if (!session) return problem(res, 401, "unauthenticated");
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(session));
}).listen(port, "127.0.0.1");
