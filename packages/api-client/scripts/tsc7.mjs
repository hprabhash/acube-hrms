// Runs the repository-wide TypeScript 7 compiler for this package. This package
// also holds TypeScript 5.9.3, but only for openapi-typescript code generation
// (see docs/api/TOOLING.md), so a bare `tsc` here would pick the wrong compiler.
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const require = createRequire(path.join(root, "package.json"));
const pkgFile = require.resolve("typescript/package.json");
const pkg = require(pkgFile);
if (!pkg.version.startsWith("7.")) {
  console.error(
    `tsc7: expected the repository's TypeScript 7, found ${pkg.version} at ${pkgFile}`,
  );
  process.exit(1);
}
const bin = path.join(
  path.dirname(pkgFile),
  typeof pkg.bin === "string" ? pkg.bin : pkg.bin.tsc,
);
const result = spawnSync(process.execPath, [bin, ...process.argv.slice(2)], {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
