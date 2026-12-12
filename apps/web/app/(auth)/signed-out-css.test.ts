// signed-out.css is unlayered, so any rule not scoped to the signed-out frame would beat
// Tailwind everywhere in the app (CL-SO-1 #8). Every selector must start with `.ac-so` or
// `.dark .ac-so`; at-rules (@keyframes, @media) are allowed.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "signed-out.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function selectors(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let buf = "";
  const stack: boolean[] = []; // true when the open block is a keyframes block
  for (const ch of text) {
    if (ch === "{") {
      const head = buf.trim();
      const inFrames = stack.some(Boolean);
      if (head.startsWith("@")) stack.push(head.startsWith("@keyframes"));
      else {
        if (!inFrames) out.push(...head.split(",").map((s) => s.trim()));
        stack.push(false);
      }
      depth++;
      buf = "";
    } else if (ch === "}") {
      stack.pop();
      depth--;
      buf = "";
    } else if (ch === ";" && depth > 0) buf = "";
    else buf += ch;
  }
  return out.filter(Boolean);
}

describe("signed-out.css", () => {
  it("scopes every rule to the signed-out frame", () => {
    const all = selectors(css);
    expect(all.length).toBeGreaterThan(100);
    expect(all.filter((s) => !/^(\.dark )?\.ac-so\b/.test(s))).toEqual([]);
  });

  it("gives the submit button a visible keyboard focus ring", () => {
    expect(css).toMatch(/\.ac-so \[data-submit\]:focus-visible\s*\{[^}]*box-shadow/);
  });
});
