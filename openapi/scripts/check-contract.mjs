// ACUBE HRMS contract rules (Prompt 05). Reads the bundled contract as JSON
// and fails on any rule breach. `--self-test` runs every rule against
// fixtures/bad-contract.json and fails unless each rule reports a breach,
// so a rule cannot silently stop working.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));

// Operations that may be called without a session (ADR-007). Anything else
// public is a breach.
const PUBLIC_ALLOWLIST = new Set([
  "POST /auth/sign-in",
  "GET /auth/oidc/google/authorize",
  "GET /auth/oidc/google/callback",
  // IMP-148: says only whether this server offers Google sign-in, for the sign-in page.
  "GET /auth/sign-in-methods",
  "POST /auth/password-reset",
  "POST /auth/password-reset/confirm",
  "POST /auth/invitations/inspect",
  "POST /auth/invitations/accept",
  "POST /platform/auth/sign-in",
]);
const UNSAFE = new Set(["post", "put", "patch", "delete"]);
// Platform two-step verification (BR-SEC-001, D3, Prompt 06).
const PLATFORM_TWO_STEP_OPS = [
  "POST /platform/auth/two-step",
  "POST /platform/auth/two-step/totp",
  "POST /platform/auth/two-step/totp/confirm",
  "POST /platform/auth/two-step/recovery-codes",
];
const PLATFORM_BEFORE_TWO_STEP = new Set([
  "POST /platform/auth/sign-out",
  "GET /platform/auth/session",
  "POST /platform/auth/two-step",
  "POST /platform/auth/two-step/totp",
  "POST /platform/auth/two-step/totp/confirm",
]);
// Modules whose business rules are not approved: no paths may exist for them. Leave left
// this list on 2026-12-11: the owner's autonomy directive authorizes it on provisional,
// recorded rules (IMP-066), and attendance and timesheets the same day (IMP-067, IMP-068).
// payroll, salary and salary-structures left on 2026-12-12: the owner unblocked payroll on
// provisional, versioned statutory defaults (IMP-077, IMP-078); payslips followed with the
// monthly runs (IMP-079, IMP-080). gratuity left on 2026-12-14 for the liability report, on the
// same provisional statutory defaults with their source (IMP-103, BR-GRT-001 open).
// tax-declarations left on 2026-12-15: declarations are built on the engine's provisional
// limits under the owner's autonomy directive (IMP-105, BR-TAX-001 and BR-TAX-002 open).
const RESERVED_SEGMENTS = [
  "tax",
  "advances",
  // "reimbursements" left when claims were built on provisional rules (IMP-111), as loans did.
  "claims",
  // "exits" left on 2026-12-15: exit cases, clearance and the end of sign-in are built on
  // provisional rules (IMP-124, BR-EXT-001 open). "settlements" left the same day with the
  // full-and-final settlement (IMP-125), on the same provisional rules.
  // "income" left on 2026-12-22: project income is built on owner decision D-26 (Z-36), under
  // the billing permission.
  // "licenses" left on 2026-12-22: software licences are built on owner decision D-27 (Z-37b),
  // spelt "licences" in paths. "custody" stays: a device's custody is read through its asset.
  "custody",
  // "maintenance" left on 2026-12-22: a device's maintenance log is built on D-27 (7) (Z-37c).
  "organizations",
  "switch-organization",
];
const METHODS = ["get", "put", "post", "patch", "delete"];
const PERMISSION = /^[a-z][a-z_]*(\.[a-z][a-z_]*)+$/;
const SENSITIVITY = new Set([
  "public",
  "internal",
  "personal",
  "sensitive",
  "secret",
]);
const TENANT_NAME =
  /^(x-)?(tenant|company|organi[sz]ation|org)[-_]?id$|^x-(tenant|company|org)/i;
const MONEY_PROP =
  /^(hourlyRate|rate|rates|income|amount|currency|billingRate)$/;
const WRITE_ONLY = new Set([
  "password",
  "currentPassword",
  "newPassword",
  "accountNumber",
  "otp",
  "recoveryCode",
  "token",
]);
// The approved exceptions to WRITE_ONLY, each by operation and field, with its decision.
// Q-28 (owner, 2026-12-13): the bank advice returns full account numbers, under run
// management plus bank-detail access covering everyone paid, audited per export.
const REVEALS = new Map([["exportPayrollBankAdvice", new Set(["accountNumber"])]]);
const EXAMPLE_EMAIL = /^[^@\s]+@(tenant-a|tenant-b|platform)\.example$/;
const EMPLOYEE_CODE = /^[A-Z][A-Z0-9]{1,9}-[0-9]{6}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Example IDs must be test-fixture IDs or listed in the example register that
// the Prompt 07 demo-data seeders must reproduce.
export function exampleIds() {
  const root = path.resolve(here, "../..");
  const files = [
    "db/tests/_fixtures.sql",
    "db/tests/06_project_billing.sql",
    "docs/api/EXAMPLES.md",
  ];
  const ids = new Set();
  for (const f of files)
    for (const m of readFileSync(path.join(root, f), "utf8").matchAll(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
    ))
      ids.add(m[0]);
  return ids;
}

export function check(doc, allowedIds = exampleIds()) {
  const errors = [];
  const fail = (rule, where, msg) => errors.push(`${rule} ${where}: ${msg}`);
  const resolve = (node) => {
    let seen = 0;
    while (node && node.$ref && seen++ < 20) {
      const parts = node.$ref
        .replace(/^#\//, "")
        .split("/")
        .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));
      node = parts.reduce((n, p) => (n ? n[p] : undefined), doc);
    }
    return node;
  };
  // Collect every property name reachable from a schema, with writeOnly flags.
  const walkSchema = (schema, visit, seen = new Set()) => {
    const s = resolve(schema);
    if (!s || typeof s !== "object" || seen.has(s)) return;
    seen.add(s);
    for (const [name, prop] of Object.entries(s.properties || {})) {
      visit(name, resolve(prop) || {});
      walkSchema(prop, visit, seen);
    }
    for (const key of ["items", "additionalProperties"])
      if (typeof s[key] === "object") walkSchema(s[key], visit, seen);
    for (const key of ["allOf", "oneOf", "anyOf"])
      for (const sub of s[key] || []) walkSchema(sub, visit, seen);
  };
  const walkExamples = (value, where) => {
    if (typeof value === "string") {
      if (
        value.includes("@") &&
        /^[^\s]+@[^\s]+$/.test(value) &&
        !EXAMPLE_EMAIL.test(value)
      )
        fail(
          "examples-fixtures",
          where,
          `email ${value} is not from the ATS/TBX test companies`,
        );
      if (EMPLOYEE_CODE.test(value) && !/^(ATS|TBX)-/.test(value))
        fail(
          "examples-fixtures",
          where,
          `employee ID ${value} is not from the ATS/TBX test companies`,
        );
      if (UUID.test(value) && !allowedIds.has(value))
        fail(
          "example-ids",
          where,
          `${value} is neither a test-fixture ID nor in docs/api/EXAMPLES.md`,
        );
    } else if (Array.isArray(value))
      value.forEach((v) => walkExamples(v, where));
    else if (value && typeof value === "object")
      Object.values(value).forEach((v) => walkExamples(v, where));
  };
  const mediaExamples = (media) => [
    ...(media.example !== undefined ? [media.example] : []),
    ...Object.values(media.examples || {}).map((e) => resolve(e)?.value),
  ];

  if (!String(doc.openapi || "").startsWith("3.1."))
    fail("openapi-version", "root", `expected 3.1.x, got ${doc.openapi}`);
  if (doc.servers?.[0]?.url !== "/api/v1")
    fail("versioning", "servers", "first server url must be /api/v1");
  const catalogue = doc["x-acube-permission-catalogue"] || {};
  const policies = doc["x-acube-rate-limit-policies"] || {};
  for (const [name, p] of Object.entries(policies)) {
    // D7: a policy is pending, or approved with the owner's decision named.
    // Numbers never live in the contract: they are in docs/api/README.md §4 and
    // the API's ratelimit package (IMP-041).
    if (p.status === "approved") {
      if (!/\bD7 P\d\b.*\d{4}-\d{2}-\d{2}/.test(p.decision || ""))
        fail(
          "rate-limits",
          `policy ${name}`,
          "an approved policy must name its D7 decision and approval date",
        );
    } else if (p.status !== "pending-owner-approval")
      fail(
        "rate-limits",
        `policy ${name}`,
        "status must be pending-owner-approval or approved (D7)",
      );
    for (const key of Object.keys(p))
      if (/limit|window|requests|count|quota/i.test(key))
        fail(
          "rate-limits",
          `policy ${name}`,
          `numeric field ${key} is not allowed`,
        );
  }
  const reserved = doc["x-acube-reserved-modules"] || [];
  if (reserved.length === 0)
    fail(
      "reserved-modules",
      "root",
      "x-acube-reserved-modules must list the blocked modules",
    );
  for (const m of reserved)
    if (!/BR-[A-Z]+-\d{3}/.test(m.decision || ""))
      fail(
        "reserved-modules",
        m.module || "?",
        "must reference the blocking BR- decision",
      );
  const problem = resolve(doc.components?.schemas?.Problem);
  for (const f of [
    "type",
    "title",
    "status",
    "detail",
    "instance",
    "code",
    "requestId",
  ])
    if (!problem?.properties?.[f])
      fail("problem-details", "components.schemas.Problem", `missing ${f}`);

  const opIds = new Set();
  for (const [p, item] of Object.entries(doc.paths || {})) {
    if (p.startsWith("/api/"))
      fail("versioning", p, "paths are relative to /api/v1");
    const segments = p.split("/").filter(Boolean);
    for (const seg of segments)
      if (RESERVED_SEGMENTS.includes(seg))
        fail(
          "reserved-modules",
          p,
          `"${seg}" belongs to a blocked or excluded module`,
        );
    const isPlatform = p.startsWith("/platform/");
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      const key = `${method.toUpperCase()} ${p}`;
      if (!op.operationId) fail("operation-id", key, "missing operationId");
      else if (opIds.has(op.operationId))
        fail("operation-id", key, `duplicate ${op.operationId}`);
      opIds.add(op.operationId);
      const params = [...(item.parameters || []), ...(op.parameters || [])].map(
        resolve,
      );
      // Authorization
      let carriesRates = false;
      const isPublic = Array.isArray(op.security) && op.security.length === 0;
      if (isPublic) {
        if (!PUBLIC_ALLOWLIST.has(key))
          fail("authorization", key, "public operation not on the allowlist");
        if (!op["x-acube-public"]?.reason)
          fail(
            "authorization",
            key,
            "public operation needs x-acube-public.reason",
          );
      } else {
        const auth = op["x-acube-authorization"];
        if (!auth) fail("authorization", key, "missing x-acube-authorization");
        else {
          if (
            auth.permission !== "self" &&
            !PERMISSION.test(auth.permission || "")
          )
            fail("authorization", key, `bad permission ${auth.permission}`);
          if (auth.permission !== "self" && !catalogue[auth.permission])
            fail(
              "authorization",
              key,
              `permission ${auth.permission} not in x-acube-permission-catalogue`,
            );
          if (!Array.isArray(auth.scopes) || auth.scopes.length === 0)
            fail("authorization", key, "scopes required");
          if (!auth.resourceCheck)
            fail("authorization", key, "resourceCheck required (BOLA/IDOR)");
        }
        if (!op.responses?.["401"])
          fail("responses", key, "secured operation must declare 401");
        const schemes = (op.security || doc.security || []).flatMap((req) =>
          Object.keys(req),
        );
        const challengeOnly =
          schemes.length > 0 &&
          schemes.every((n) => /twoStepPending$/i.test(n));
        if (
          UNSAFE.has(method) &&
          !challengeOnly &&
          !schemes.some((n) => /csrf/i.test(n))
        )
          fail(
            "csrf",
            key,
            "signed-in unsafe operation must require the CSRF token",
          );
        if (auth && auth.permission !== "self" && !op.responses?.["403"])
          fail(
            "responses",
            key,
            "permission-checked operation must declare 403",
          );
      }
      if (!policies[op["x-acube-rate-limit"]])
        fail("rate-limits", key, "x-acube-rate-limit must name a policy");
      if (!SENSITIVITY.has(op["x-acube-sensitivity"]))
        fail("sensitivity", key, "x-acube-sensitivity missing or invalid");
      if (typeof op["x-acube-audit"] !== "string")
        fail("audit", key, "x-acube-audit must be an event name or none");
      if (!op.responses?.["429"]) fail("responses", key, "must declare 429");
      if (!op.responses?.default)
        fail("responses", key, "must declare a default problem response");
      if (params.some((x) => x.in === "path") && !op.responses?.["404"])
        fail(
          "responses",
          key,
          "operation with path parameters must declare 404",
        );
      if (op.requestBody && !op.responses?.["422"])
        fail("responses", key, "operation with a body must declare 422");
      for (const [status, r0] of Object.entries(op.responses || {})) {
        const r = resolve(r0);
        if (!r?.headers?.["X-Request-Id"])
          fail(
            "correlation",
            `${key} ${status}`,
            "response must declare X-Request-Id",
          );
        if (
          (/^[45]/.test(status) || status === "default") &&
          !r?.content?.["application/problem+json"]
        )
          fail(
            "problem-details",
            `${key} ${status}`,
            "errors use application/problem+json",
          );
        for (const [type, media] of Object.entries(r?.content || {})) {
          if (
            /^2/.test(status) &&
            type === "application/json" &&
            mediaExamples(media).length === 0
          )
            fail(
              "examples",
              `${key} ${status}`,
              "success response needs an example",
            );
          mediaExamples(media).forEach((v) =>
            walkExamples(v, `${key} ${status}`),
          );
          walkSchema(media.schema, (name, prop) => {
            if (WRITE_ONLY.has(name) && !prop.writeOnly && !REVEALS.get(op.operationId)?.has(name))
              fail(
                "sensitive-data",
                `${key} ${status}`,
                `${name} must be writeOnly`,
              );
            if (MONEY_PROP.test(name)) carriesRates = true;
            if (MONEY_PROP.test(name) && !p.includes("/billing"))
              fail(
                "billing",
                `${key} ${status}`,
                `${name} appears outside billing endpoints`,
              );
            if (TENANT_NAME.test(name) && !isPlatform)
              fail(
                "tenant-context",
                `${key} ${status}`,
                `${name} exposes company context outside the platform zone`,
              );
          });
        }
      }
      if (op.requestBody) {
        const body = resolve(op.requestBody);
        for (const media of Object.values(body?.content || {})) {
          if (mediaExamples(media).length === 0)
            fail("examples", key, "request body needs an example");
          mediaExamples(media).forEach((v) => walkExamples(v, key));
          walkSchema(media.schema, (name) => {
            if (TENANT_NAME.test(name) && !isPlatform)
              fail(
                "tenant-context",
                key,
                `request field ${name}: company comes from the session only`,
              );
            if (MONEY_PROP.test(name)) carriesRates = true;
            if (MONEY_PROP.test(name) && !p.includes("/billing"))
              fail("billing", key, `${name} appears outside billing endpoints`);
          });
        }
      }
      for (const x of params) {
        if (
          TENANT_NAME.test(x.name) &&
          !(isPlatform && x.in === "path" && x.name === "tenantId")
        )
          fail(
            "tenant-context",
            key,
            `${x.in} parameter ${x.name}: company comes from the session only`,
          );
        if (
          x.in === "path" &&
          /Id$/.test(x.name) &&
          resolve(x.schema)?.format !== "uuid"
        )
          fail("identifiers", key, `${x.name} must be a uuid`);
        if (x.in === "path" && /code/i.test(x.name))
          fail(
            "identifiers",
            key,
            `${x.name}: URLs use internal UUIDs, not codes`,
          );
      }
      // Billing rates are guarded by the approved billing permissions only (BR-PRJ-001).
      if (carriesRates || p.includes("/billing")) {
        const allowed =
          method === "get"
            ? ["projects.billing.view", "projects.billing.manage"]
            : ["projects.billing.manage"];
        const permission = op["x-acube-authorization"]?.permission;
        if (!allowed.includes(permission))
          fail(
            "billing-permission",
            key,
            `rate data needs ${allowed.join(" or ")}, not ${permission ?? "no permission"}`,
          );
      }
      if (method === "patch") {
        if (!params.some((x) => x.in === "header" && x.name === "If-Match"))
          fail("concurrency", key, "PATCH requires If-Match");
        for (const s of ["412", "428"])
          if (!op.responses?.[s])
            fail("concurrency", key, `PATCH must declare ${s}`);
      }
      if (
        method === "post" &&
        op.responses?.["201"] &&
        !params.some((x) => x.in === "header" && x.name === "Idempotency-Key")
      )
        fail("idempotency", key, "creating POST must accept Idempotency-Key");
    }
  }
  // Platform admins must complete two-step verification (BR-SEC-001, D3).
  // Every platform operation behind the platform session declares whether it
  // is allowed before two-step is complete; only sign-out, the session read
  // and the two-step operations themselves may be.
  const platformKeys = [];
  for (const [p, item] of Object.entries(doc.paths || {}))
    if (p.startsWith("/platform/"))
      for (const method of METHODS)
        if (item[method])
          platformKeys.push([`${method.toUpperCase()} ${p}`, item[method]]);
  if (platformKeys.length) {
    const have = new Map(platformKeys);
    for (const k of PLATFORM_TWO_STEP_OPS)
      if (!have.has(k))
        fail(
          "platform-two-step",
          k,
          "required platform two-step operation is missing",
        );
    for (const [k, op] of platformKeys) {
      if (Array.isArray(op.security) && op.security.length === 0) continue;
      const value = op["x-acube-two-step"];
      const expected = PLATFORM_BEFORE_TWO_STEP.has(k)
        ? "pending-allowed"
        : "verified";
      if (value !== expected)
        fail(
          "platform-two-step",
          k,
          `x-acube-two-step must be ${expected}, got ${value ?? "nothing"}`,
        );
      if (
        PLATFORM_TWO_STEP_OPS.includes(k) &&
        op["x-acube-rate-limit"] !== "two-step"
      )
        fail(
          "platform-two-step",
          k,
          "two-step operations use the two-step rate limit",
        );
    }
    const session = resolve(doc.components?.schemas?.PlatformSession);
    for (const f of ["twoStepVerified", "twoStepEnrolled"])
      if (!session?.required?.includes(f))
        fail(
          "platform-two-step",
          "components.schemas.PlatformSession",
          `must require ${f}`,
        );
  }
  // Request bodies are closed (r5 §C.2a rows 3 and 7; IMP-039): every object
  // schema reachable from a request body declares additionalProperties: false,
  // so the runtime validator, which executes this contract, refuses any
  // property the contract does not name.
  for (const [p, item] of Object.entries(doc.paths || {}))
    for (const [m, op] of Object.entries(item || {})) {
      const body = resolve(op?.requestBody);
      for (const [ct, media] of Object.entries(body?.content || {})) {
        const seen = new Set();
        const walk = (schema, ptr) => {
          const s = resolve(schema);
          if (!s || typeof s !== "object" || seen.has(s)) return;
          seen.add(s);
          if (s.type === "object" || s.properties) {
            if (s.additionalProperties !== false)
              fail(
                "closed-request-bodies",
                `${m.toUpperCase()} ${p} ${ct} ${ptr || "/"}`,
                "request objects must declare additionalProperties: false",
              );
            for (const [k, v] of Object.entries(s.properties || {}))
              walk(v, `${ptr}/${k}`);
          }
          if (typeof s.items === "object") walk(s.items, `${ptr}/0`);
          for (const k of ["allOf", "oneOf", "anyOf"])
            for (const sub of s[k] || []) walk(sub, ptr);
        };
        walk(media.schema, "");
      }
    }
  return errors;
}

const load = (file) => JSON.parse(readFileSync(file, "utf8"));
if (process.argv.includes("--self-test")) {
  const errors = check(load(path.join(here, "fixtures", "bad-contract.json")));
  const expected = [
    "openapi-version",
    "versioning",
    "rate-limits",
    "reserved-modules",
    "problem-details",
    "operation-id",
    "authorization",
    "responses",
    "sensitivity",
    "audit",
    "correlation",
    "examples",
    "examples-fixtures",
    "sensitive-data",
    "billing",
    "tenant-context",
    "identifiers",
    "concurrency",
    "idempotency",
    "csrf",
    "example-ids",
    "billing-permission",
    "platform-two-step",
    "closed-request-bodies",
  ];
  const missed = expected.filter(
    (rule) => !errors.some((e) => e.startsWith(rule + " ")),
  );
  if (missed.length) {
    console.error(
      `FAIL contract self-test: rules that did not fire on the bad fixture: ${missed.join(", ")}`,
    );
    process.exit(1);
  }
  // Cases a rule's other breaches would hide.
  const messages = [
    "an approved policy must name its D7 decision and approval date",
    "status must be pending-owner-approval or approved (D7)",
  ];
  const unseen = messages.filter((m) => !errors.some((e) => e.endsWith(m)));
  if (unseen.length) {
    console.error(
      `FAIL contract self-test: breaches not reported: ${unseen.join("; ")}`,
    );
    process.exit(1);
  }
  console.log(
    `PASS contract self-test: all ${expected.length} rules fire on the bad fixture (${errors.length} breaches)`,
  );
} else {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: check-contract.mjs <bundled.json> | --self-test");
    process.exit(2);
  }
  const errors = check(load(file));
  if (errors.length) {
    for (const e of errors) console.error(e);
    console.error(`FAIL contract rules: ${errors.length} breaches`);
    process.exit(1);
  }
  const ops = Object.values(load(file).paths || {}).flatMap((i) =>
    METHODS.filter((m) => i[m]),
  ).length;
  console.log(`PASS contract rules: ${ops} operations checked`);
}
