#!/usr/bin/env node
// Local demo for manual testing (docs/development/LOCAL_DEMO.md): the real Go API
// over a fresh copy of the synthetic test database, and the web app on
// http://localhost:3000. Nothing is kept: the database is dropped when the demo
// stops (Ctrl+C). Synthetic data only; never point this at real data.
//
//   pnpm demo           production build of the web app (closest to real use)
//   pnpm demo --dev     next dev, with hot reload
//
// pnpm runs through the shell (a .cmd on Windows); its commands are fixed text
// with a numeric port, never user input.
//
// Needs the local PostgreSQL (db/scripts/local-db.sh start) and the Go test
// template (db/scripts/go-test-template.sh).
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import process from "node:process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dev = process.argv.includes("--dev");
const webPort = Number(process.env.DEMO_WEB_PORT ?? 3000);
const apiPort = Number(process.env.DEMO_API_PORT ?? 3298);
// The web server listens on loopback only: the fixture password is public, so
// nobody else on the network may reach it (CX-S2W78-R1 M1).
const origin = `http://localhost:${webPort}`;
const apiOrigin = `http://127.0.0.1:${apiPort}`;
const secret = process.env.DEMO_SHUTDOWN_TOKEN ?? randomBytes(24).toString("hex"); // fixed only by scripted checks
const windows = process.platform === "win32";

// The fixture users (db/tests/_fixtures.sql) and the password the test
// environment gives them (apps/api/internal/apitest/apitest.go).
const PASSWORD = "Correct-Horse-Battery-9";

const children = [];
let stopping = false;

function log(msg) {
  process.stdout.write(`[demo] ${msg}\n`);
}

function prefixed(stream, tag, out) {
  let rest = "";
  const print = (line) => {
    if (line.includes("[demo email]")) out.write(`\n>>> ${line.trim()}\n\n`);
    else if (line.trim()) out.write(`[${tag}] ${line}\n`);
  };
  stream.on("data", (chunk) => {
    const lines = (rest + chunk.toString()).split(/\r?\n/);
    rest = lines.pop() ?? "";
    lines.forEach(print);
  });
  stream.on("end", () => print(rest));
}

function start(tag, command, args, options) {
  // Off Windows, each child leads its own process group, so stopping it reaches
  // the test binary and next-server too (M5).
  const child = spawn(command, args, {
    ...options,
    stdio: ["ignore", "pipe", "pipe"],
    shell: options.shell ?? false,
    detached: !windows,
  });
  prefixed(child.stdout, tag, process.stdout);
  prefixed(child.stderr, tag, process.stderr);
  child.on("exit", (code) => {
    if (!stopping && code === 0) {
      // Ctrl+C reaches the API too; it stops cleanly and drops its database.
      log(`${tag} stopped.`);
      void stop(0);
    } else if (!stopping) {
      log(`${tag} stopped unexpectedly (exit ${code}).`);
      if (tag === "api")
        log("Is PostgreSQL running (db/scripts/local-db.sh start) and the Go test template built (db/scripts/go-test-template.sh)?");
      void stop(1);
    }
  });
  children.push({ tag, child });
  return child;
}

async function waitFor(url, label, ms = 300_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (stopping) return false;
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status < 500) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  log(`${label} did not start within ${ms / 1000} seconds.`);
  return false;
}

function exited(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    child.once("exit", () => resolve());
  });
}

function killTree(child) {
  if (child.exitCode !== null) return;
  if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill("SIGTERM");
    }
  }
}

async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  log("stopping; the demo database is dropped when the API exits…");
  // The API drops its database only when it returns normally: ask it to.
  try {
    await fetch(`${apiOrigin}/__e2e/shutdown`, {
      method: "POST",
      headers: { "X-E2E-Shutdown": secret },
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // already gone, or interrupted directly by Ctrl+C
  }
  const api = children.find((c) => c.tag === "api")?.child;
  if (api) {
    const done = await Promise.race([exited(api).then(() => true), new Promise((r) => setTimeout(() => r(false), 30_000))]);
    if (!done) {
      log("the API did not stop in time; stopping it. Its database may be left behind (acube_test_go_*).");
      killTree(api);
    }
  }
  for (const { tag, child } of children) if (tag !== "api") killTree(child);
  process.exit(code);
}

process.on("SIGINT", () => void stop(0));
process.on("SIGTERM", () => void stop(0));

log("starting the API over a fresh synthetic database…");
start(
  "api",
  "go",
  ["test", "-tags", "integration", "-count=1", "-timeout", "0", "-v", "-run", "^TestServeDemo$", "./internal/serve"],
  {
    cwd: path.join(root, "apps", "api"),
    env: {
      ...process.env,
      ACUBE_DEMO_API_ADDR: `127.0.0.1:${apiPort}`,
      ACUBE_DEMO_ORIGIN: origin,
      ACUBE_DEMO_SHUTDOWN_TOKEN: secret,
    },
  },
);
if (!(await waitFor(`${apiOrigin}/healthz/live`, "The API"))) await stop(1);

const webEnv = { ...process.env, ACUBE_API_INTERNAL_URL: apiOrigin };
const web = path.join(root, "apps", "web");
if (dev) {
  log("starting the web app (next dev)…");
  start("web", `pnpm exec next dev --hostname 127.0.0.1 --port ${webPort}`, [], { cwd: web, env: webEnv, shell: true });
} else {
  log("building the web app (pnpm demo --dev skips this)…");
  const build = spawnSync("pnpm build", { cwd: web, env: webEnv, stdio: "inherit", shell: true });
  if (build.status !== 0) {
    log("the web build failed.");
    await stop(1);
  }
  log("starting the web app…");
  start("web", `pnpm exec next start --hostname 127.0.0.1 --port ${webPort}`, [], { cwd: web, env: webEnv, shell: true });
}
if (!(await waitFor(`${origin}/sign-in`, "The web app"))) await stop(1);

process.stdout.write(`
==================================================================
 ACUBE HRMS local demo: ${origin}
 Use Chrome or Edge (the session cookie is Secure; they allow it on
 localhost).

 Sign in as either user, with the password  ${PASSWORD}
   Asha A   asha@tenant-a.example  or  ATS-000001   (Tenant A Pvt Ltd)
   Bala B   bala@tenant-b.example                    (Tenant B Pvt Ltd)
   Lakshmi  lakshmi.sundaram@acubetech.example       (approves payroll)

 Password reset links are printed here, marked ">>> [demo email]".
 Data is temporary and synthetic. Press Ctrl+C to stop.
==================================================================
`);
