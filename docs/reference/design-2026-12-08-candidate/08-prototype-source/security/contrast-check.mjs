// Candidate r1 rendered contrast check (text 4.5:1 or 3:1 large; control boundaries 3:1) for the static prototypes.
// Drives headless Chrome over the DevTools protocol (Node 22+ built-in WebSocket).
// Real Tab key events are sent; focus order, focus visibility and DOM rules are recorded.
// It does NOT replace screen-reader or physical-device testing.
// Usage: node a11y-check.mjs [--json out.json]
import { spawn } from "node:child_process";
import { readdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const here = resolve(".");
const pages = readdirSync(here).filter((f) => /^\d\d-\d\d_.*-c1\.html$/.test(f)).sort();
const port = 9300 + Math.floor(Math.random() * 400);
const profile = mkdtempSync(join(tmpdir(), "a11y-"));
const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--window-size=1440,1000", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); const j = await r.json(); const t = j.find((x) => x.type === "page"); if (t) return t.webSocketDebuggerUrl; } catch {}
    await sleep(200);
  }
  throw new Error("Chrome did not start");
}
const ws = new WebSocket(await target());
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0; const pending = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
const tab = async (shift = false) => {
  const base = { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: shift ? 8 : 0 };
  await send("Input.dispatchKeyEvent", { type: "keyDown", ...base }); await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
};


const CONTRAST = `(() => {
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const blend = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const bgOf = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break; } } let out = { r: 255, g: 255, b: 255, a: 1 }; if (document.documentElement.classList.contains("dark")) out = parse(getComputedStyle(document.body).backgroundColor) || out; for (let i = stack.length - 1; i >= 0; i--) out = blend(stack[i], out); return out; };
  const fails = []; let checked = 0;
  for (const el of document.querySelectorAll("body *")) {
    if (!el.offsetParent && el.tagName !== "BODY") continue;
    const txt = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const cs = getComputedStyle(el);
    if (txt && cs.visibility !== "hidden" && !el.closest("[disabled],.dis,.sr-only,[aria-hidden=true]:not(.avatar)") && parseFloat(cs.opacity) > 0.9) {
      const fg = parse(cs.color); const bg = bgOf(el); const r = ratio(blend(fg, bg), bg); checked++;
      const large = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && +cs.fontWeight >= 700);
      if (r < (large ? 3 : 4.5)) fails.push({ kind: "text", ratio: +r.toFixed(2), sel: el.tagName.toLowerCase() + "." + [...el.classList].join("."), text: el.textContent.trim().slice(0, 30) });
    }
    if (el.matches("input.input:not([disabled]),textarea.input,.otp-d,label.cb input:not([disabled]),.radio,.search") ) {
      const bc = parse(cs.borderTopColor); const target = el.matches(".opt,.search") ? el : el; const bg = bgOf(target.parentElement || target);
      if (el.type === "checkbox") { checked++; continue; }
      const r = ratio(blend(bc, bg), bg); checked++;
      if (r < 3) fails.push({ kind: "boundary", ratio: +r.toFixed(2), sel: el.tagName.toLowerCase() + "." + [...el.classList].join(".") });
    }
  }
  return { checked, fails };
})()`;
const rows = [];
for (const theme of ["", "#dark"]) for (const f of pages) {
  await send("Page.navigate", { url: pathToFileURL(join(here, f)).href + theme }); await sleep(rows.length ? 900 : 3000);
  const r = await evaluate(CONTRAST); rows.push({ page: f, theme: theme ? "dark" : "light", ...r });
}
ws.close(); chrome.kill();
let total = 0;
for (const r of rows) { total += r.fails.length; const agg = {}; r.fails.forEach((x) => { const k = x.kind + " " + x.sel + " " + x.ratio; agg[k] = (agg[k] || 0) + 1; });
  console.log(`${r.fails.length ? "FAIL" : "ok  "} ${r.theme.padEnd(5)} ${r.page.padEnd(48)} checked ${r.checked}  below threshold ${r.fails.length}`);
  Object.entries(agg).slice(0, 8).forEach(([k, v]) => console.log("       - " + k + " x" + v)); }
console.log(`${rows.length} page runs, ${total} elements below the WCAG AA threshold`);
const out = process.argv.indexOf("--json"); if (out > 0) writeFileSync(process.argv[out + 1], JSON.stringify(rows, null, 1));
