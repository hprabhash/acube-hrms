import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

// Browser journeys against the real Go API (KL-37): the web app's production
// build forwards /api/v1/* (proxy.ts) to the API served by the Go integration
// test TestServeForBrowserTests over a fresh, synthetic test database. Needs the
// local test PostgreSQL (db/scripts/local-db.sh) and its Go test template.
const port = Number(process.env.E2E_REAL_PORT ?? 3101);
const apiPort = Number(process.env.E2E_REAL_API_PORT ?? 3299);
const baseURL = `http://localhost:${port}`;
export const API_ORIGIN = `http://127.0.0.1:${apiPort}`;
// Only the global teardown may stop the API server (e2e/real-api/teardown.ts).
process.env.ACUBE_E2E_SHUTDOWN_TOKEN ??= randomBytes(24).toString("hex");

// The whole suite runs in one invocation (IMP-184, KL-115): each journey signs in with accounts of
// its own (apitest.SeedBrowser), and the only order the journeys need is explicit here (KL-113).
// payroll.spec.ts checks that nothing is saved before it sets payroll up, and the journeys after it
// need what it saves (settings, an approved and paid run), so they run in a project that depends on
// it; Playwright runs a dependency first even when a file filter names only the later journeys.
const PAYROLL = /[\\/]payroll\.spec\.ts$/;
const AFTER_PAYROLL = /[\\/](salary-template|settlements|statutory-filings)\.spec\.ts$/;
const browsers = [
  {
    name: "desktop-light",
    use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, colorScheme: "light" as const },
    metadata: { identifier: "ATS-000001", name: "Asha A" },
  },
  {
    name: "mobile-dark",
    use: {
      ...devices["Desktop Chrome"],
      viewport: { width: 390, height: 844 },
      colorScheme: "dark" as const,
      hasTouch: true,
      isMobile: true,
    },
    metadata: { identifier: "bala@tenant-b.example", name: "Bala B" },
  },
];

export default defineConfig({
  testDir: "./e2e/real-api",
  fullyParallel: false,
  workers: 1, // one API and one database; journeys share the per-address limits
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report-real-api" }]],
  outputDir: "test-results-real-api",
  globalTeardown: "./e2e/real-api/teardown.ts",
  use: { baseURL, trace: "retain-on-failure", screenshot: "only-on-failure" },
  // Per browser: "<name>" (every other journey), "<name>-payroll" (payroll.spec.ts) and
  // "<name>-after-payroll" (depends on it). Names start with the browser's, which the journeys read.
  projects: browsers.flatMap((b) => [
    { ...b, testIgnore: [PAYROLL, AFTER_PAYROLL] },
    { ...b, name: `${b.name}-payroll`, testMatch: PAYROLL },
    { ...b, name: `${b.name}-after-payroll`, testMatch: AFTER_PAYROLL, dependencies: [`${b.name}-payroll`] },
  ]),
  webServer: [
    {
      command: "go test -tags integration -count=1 -timeout 0 -run ^TestServeForBrowserTests$ ./internal/serve",
      cwd: "../api",
      url: `${API_ORIGIN}/healthz/live`,
      env: {
        ACUBE_E2E_API_ADDR: `127.0.0.1:${apiPort}`,
        ACUBE_E2E_ORIGIN: baseURL,
        ACUBE_E2E_SHUTDOWN_TOKEN: process.env.ACUBE_E2E_SHUTDOWN_TOKEN,
        // The server's own time limit (default 30 minutes) is a safety net for a run that never
        // reaches the teardown; the whole suite at one worker takes longer than that (IMP-184).
        ACUBE_E2E_TTL: process.env.ACUBE_E2E_TTL ?? "3h",
      },
      reuseExistingServer: false,
      timeout: 300_000,
    },
    {
      command: `${process.env.E2E_SKIP_BUILD ? "" : "pnpm build && "}pnpm start --port ${port}`,
      url: baseURL,
      env: { ACUBE_API_INTERNAL_URL: API_ORIGIN },
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
