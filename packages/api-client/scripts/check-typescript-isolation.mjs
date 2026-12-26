// Fails if TypeScript 5.9.3, kept only for code generation in
// @acube/api-client and, by owner decision D-69 (2026-12-26), for ESLint
// parsing in @acube/eslint-config, leaks into any other workspace package, or
// if anything other than generation resolves it in the API client.
import { createRequire } from "node:module";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const ISOLATED = "packages/api-client";
// D-69: typescript-eslint parses TypeScript with its own 5.9.3 (it supports no
// TypeScript 7); no type checking, a development dependency of the lint config only.
const LINT_PARSER = "packages/eslint-config";
const GENERATOR_TS = "5.9.3";
const errors = [];
const resolveFrom = (dir, mod) =>
  createRequire(path.join(root, dir, "package.json"))(`${mod}/package.json`)
    .version;

const workspaces = ["."];
for (const group of ["apps", "packages"])
  for (const d of readdirSync(path.join(root, group)))
    if (existsSync(path.join(root, group, d, "package.json")))
      workspaces.push(`${group}/${d}`);

for (const ws of workspaces) {
  const pkg = JSON.parse(
    readFileSync(path.join(root, ws, "package.json"), "utf8"),
  );
  const declared = {
    ...pkg.dependencies,
    ...pkg.devDependencies,
    ...pkg.peerDependencies,
  }.typescript;
  let resolved;
  try {
    resolved = resolveFrom(ws, "typescript");
  } catch {
    resolved = "none";
  }
  if (ws === ISOLATED || ws === LINT_PARSER) {
    if (
      pkg.devDependencies?.typescript !== GENERATOR_TS ||
      pkg.dependencies?.typescript
    )
      errors.push(
        `${ws}: typescript must be devDependency ${GENERATOR_TS} only`,
      );
    if (resolved !== GENERATOR_TS)
      errors.push(
        `${ws}: resolves typescript ${resolved}, expected ${GENERATOR_TS}`,
      );
  } else {
    if (declared && !declared.startsWith("7."))
      errors.push(
        `${ws}: declares typescript ${declared}; only ${ISOLATED} and ${LINT_PARSER} may use TypeScript 5`,
      );
    if (resolved !== "none" && !resolved.startsWith("7."))
      errors.push(`${ws}: resolves typescript ${resolved}, expected 7.x`);
  }
}
// The generator resolves 5.9.3.
const otsDir = path.dirname(
  createRequire(path.join(root, ISOLATED, "package.json")).resolve(
    "openapi-typescript/package.json",
  ),
);
const genTs = createRequire(path.join(otsDir, "package.json"))(
  "typescript/package.json",
).version;
if (genTs !== GENERATOR_TS)
  errors.push(
    `openapi-typescript resolves typescript ${genTs}, expected ${GENERATOR_TS}`,
  );
// The package's type check runs TypeScript 7.
const tsc = spawnSync(
  process.execPath,
  [path.join(root, ISOLATED, "scripts/tsc7.mjs"), "--version"],
  { encoding: "utf8" },
);
if (!/Version 7\./.test(tsc.stdout))
  errors.push(
    `api-client type check does not run TypeScript 7: ${tsc.stdout.trim() || tsc.stderr.trim()}`,
  );
// Lockfile: TypeScript 5 appears only under the isolated importer.
const lock = readFileSync(path.join(root, "pnpm-lock.yaml"), "utf8");
const importers = lock.split(/\nimporters:\n/)[1]?.split(/\n\S/)[0] ?? "";
for (const block of importers.split(/\n {2}(?=\S)/)) {
  const name = block.split(":")[0].trim();
  const m = block.match(
    /\n {6}typescript:\n {8}specifier: ([^\n]+)\n {8}version: ([^\n]+)/,
  );
  if (!m) continue;
  const version = m[2].trim();
  if (name === ISOLATED || name === LINT_PARSER ? version !== GENERATOR_TS : !version.startsWith("7."))
    errors.push(`pnpm-lock.yaml importer ${name}: typescript ${version}`);
}
if (!/\n {2}typescript@5\.9\.3:/.test(lock))
  errors.push("pnpm-lock.yaml: typescript@5.9.3 package entry missing");

if (errors.length) {
  for (const e of errors) console.error(e);
  console.error("FAIL TypeScript isolation");
  process.exit(1);
}
console.log(
  `PASS TypeScript isolation: ${workspaces.length - 2} workspaces on TypeScript 7; only ${ISOLATED} generation and ${LINT_PARSER} parsing use ${GENERATOR_TS}`,
);
