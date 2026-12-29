// UX-D-037: the kit is a client module, so a server component gets its exports only as client
// references; combining one (cn(buttonClass, ...)) on the server drops the class. Server files take
// the kit's class names from ./classes, a plain module, and this test keeps it that way.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import * as classes from "./classes";

const ROOT = join(__dirname, "..", "..");
const NAMES = Object.keys(classes);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "node_modules" ? [] : files(p);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

describe("the kit's class names", () => {
  it("are plain strings", () => {
    expect(NAMES.length).toBeGreaterThan(0);
    for (const n of NAMES) expect(typeof (classes as Record<string, unknown>)[n], n).toBe("string");
  });

  it("reach server files from ./classes, never from the client kit", () => {
    const wrong: string[] = [];
    for (const f of ["app", "features", "components"].flatMap((d) => files(join(ROOT, d)))) {
      const src = readFileSync(f, "utf8");
      if (/^\s*["']use client["']/.test(src)) continue;
      const named = [...src.matchAll(/import \{([^}]*)\} from "@\/components\/app\/kit";/g)].flatMap((m) => (m[1] ?? "").split(",").map((x) => x.trim()));
      if (named.some((n) => NAMES.includes(n))) wrong.push(relative(ROOT, f));
    }
    expect(wrong).toEqual([]);
  });
});
