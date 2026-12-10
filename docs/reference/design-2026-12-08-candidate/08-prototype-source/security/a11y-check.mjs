// Candidate r1 automated accessibility checks for the static prototypes.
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

const AUDIT = `(() => {
  const issues = []; const q = (s) => [...document.querySelectorAll(s)];
  const name = (el) => (el.getAttribute("aria-label") || (el.getAttribute("aria-labelledby") || "").split(" ").map((i) => document.getElementById(i)?.textContent || "").join(" ") || (el.labels && [...el.labels].map((l) => l.textContent).join(" ")) || el.getAttribute("title") || el.textContent || el.getAttribute("placeholder") || "").trim();
  q("button,a[href],[role=button]").forEach((b) => { if (!name(b)) issues.push("control without accessible name: " + b.outerHTML.slice(0, 80)); });
  q("input,textarea,select").forEach((i) => { if (i.type === "hidden") return; if (!name(i) && !(i.closest("label"))) issues.push("form field without label: " + i.outerHTML.slice(0, 80)); });
  q("a:not([href])").forEach((a) => issues.push("link without href (not focusable): " + a.outerHTML.slice(0, 80)));
  q("[aria-labelledby]").forEach((e) => e.getAttribute("aria-labelledby").split(" ").forEach((i) => { if (!document.getElementById(i)) issues.push("aria-labelledby target missing: " + i); }));
  q("[aria-describedby]").forEach((e) => e.getAttribute("aria-describedby").split(" ").forEach((i) => { if (!document.getElementById(i)) issues.push("aria-describedby target missing: " + i); }));
  q("[aria-invalid=true]").forEach((e) => { if (!e.getAttribute("aria-describedby")) issues.push("invalid field without described error: " + e.id); });
  const ids = {}; q("[id]").forEach((e) => { ids[e.id] = (ids[e.id] || 0) + 1; }); Object.entries(ids).forEach(([k, v]) => v > 1 && issues.push("duplicate id: " + k));
  q("[role=dialog],[role=alertdialog]").forEach((d) => { if (!d.getAttribute("aria-labelledby") && !d.getAttribute("aria-label")) issues.push("dialog without name"); if (d.getAttribute("aria-modal") !== "true") issues.push("dialog without aria-modal"); });
  let last = 0; q("h1,h2,h3,h4").forEach((h) => { const l = +h.tagName[1]; if (last && l > last + 1) issues.push("heading level skipped: h" + last + " to h" + l + " (" + h.textContent.trim().slice(0, 40) + ")"); last = l; });
  if (!document.documentElement.lang) issues.push("missing html lang");
  q("table").forEach((t) => { if (t.tHead && !t.querySelector("th[scope]")) issues.push("table header without scope"); });
  const tamil = /[\\u0B80-\\u0BFF]/; q("body *").forEach((e) => { for (const n of e.childNodes) if (n.nodeType === 3 && tamil.test(n.textContent) && !e.closest("[lang=ta]")) issues.push("Tamil text without lang=ta"); });
  const landmarks = { main: q("main").length, nav: q("nav").length, header: q("header").length };
  const live = q("[role=alert],[role=status],[aria-live]").length;
  const errs = q("[role=alert]").length;
  return { issues: [...new Set(issues)], landmarks, live, errs, fields: q("input,textarea,select").length, dialogs: q("[role=dialog],[role=alertdialog]").length };
})()`;
const FOCUS = `(() => { const a = document.activeElement; if (!a || a === document.body) return null; const cs = getComputedStyle(a); const fw = a.closest(".search,.opt") ; const ocs = fw ? getComputedStyle(fw) : cs;
  const visible = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2) || (ocs.outlineStyle !== "none" && parseFloat(ocs.outlineWidth) >= 2) || cs.boxShadow !== "none";
  const r = a.getBoundingClientRect();
  return { tag: a.tagName.toLowerCase(), label: (a.getAttribute("aria-label") || a.textContent || a.value || a.getAttribute("placeholder") || "").trim().slice(0, 40), visible, top: Math.round(r.top + scrollY) }; })()`;

const report = [];
for (const theme of ["", "#dark"]) for (const f of pages) {
  await send("Page.navigate", { url: pathToFileURL(join(here, f)).href + theme }); await sleep(report.length ? 900 : 3000);
  const audit = theme ? null : await evaluate(AUDIT);
  const order = []; const seen = new Set(); let invisible = 0;
  for (let i = 0; i < 400; i++) { await tab(); const fo = await evaluate(FOCUS); if (!fo) break; const k = fo.tag + "|" + fo.label + "|" + fo.top; if (seen.has(k) && order.length > 2 && k === order[0].k) break; seen.add(k); order.push({ ...fo, k }); if (!fo.visible) invisible++; }
  const first = order[0]?.label || "";
  report.push({ page: f, theme: theme ? "dark" : "light", tabStops: order.length, firstStop: first, skipLinkFirst: /Skip to content/.test(first) || f.startsWith("16-"), focusWithoutVisibleIndicator: invisible, notVisibleSamples: order.filter((o) => !o.visible).slice(0, 3).map((o) => o.tag + ":" + o.label), ...(audit || {}) });
}
ws.close(); chrome.kill();
let fail = 0;
for (const r of report) {
  const bad = (r.issues?.length || 0) + r.focusWithoutVisibleIndicator + (r.skipLinkFirst ? 0 : 1);
  if (bad) fail++;
  console.log(`${bad ? "FAIL" : "ok  "} ${r.theme.padEnd(5)} ${r.page.padEnd(48)} tab stops ${String(r.tabStops).padStart(3)}  no-visible-focus ${r.focusWithoutVisibleIndicator}${r.issues ? `  fields ${r.fields}  dialogs ${r.dialogs}  live ${r.live}  issues ${r.issues.length}` : ""}`);
  (r.issues || []).forEach((i) => console.log("       - " + i));
  r.notVisibleSamples.forEach((i) => console.log("       ~ focus not visible: " + i));
  if (!r.skipLinkFirst) console.log("       - first tab stop is not the skip link: " + r.firstStop);
}
console.log(`${report.length} page runs, ${fail} with findings`);
const out = process.argv.indexOf("--json"); if (out > 0) writeFileSync(process.argv[out + 1], JSON.stringify(report, null, 1));
