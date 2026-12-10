// Writes the bundled contract (JSON) in the stable form that the Go API embeds
// (apps/api/internal/contract/openapi.json; IMP-039).
// Usage: node openapi/scripts/embed-json.mjs <bundled.json> <out.json>
import { readFileSync, writeFileSync } from "node:fs";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: embed-json.mjs <bundled.json> <out.json>");
  process.exit(2);
}
writeFileSync(
  output,
  JSON.stringify(JSON.parse(readFileSync(input, "utf8")), null, 1) + "\n",
);
