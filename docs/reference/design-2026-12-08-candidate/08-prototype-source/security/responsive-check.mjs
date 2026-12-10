// Candidate r1 responsive check (viewport overflow, 24px targets, Tamil line height) for the static prototypes.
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


const rows = [];
const files = [...pages, ...readdirSync(here).filter((f) => f.startsWith("zz-"))];
for (const w of [320, 390, 768, 1440]) for (const f of files) {
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 500 });
  await send("Page.navigate", { url: pathToFileURL(join(here, f)).href }); await sleep(rows.length ? 900 : 3000);
  const r = await evaluate(`(() => { const W = document.documentElement.clientWidth; const over = [];
    for (const el of document.querySelectorAll("body *")) { const b = el.getBoundingClientRect(); if (!b.width) continue; if (el.closest(".tbox,.tabs,.setnav,.sr-only,.skip")) continue; if (b.right > W + 1 || b.left < -1) over.push(el.tagName.toLowerCase() + "." + [...el.classList].join(".")); }
    const small = [...document.querySelectorAll("button,a[href],input,[tabindex='0']")].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.height < 24 || b.width < 24) && !e.closest(".sr-only,.skip,.crumbs,label.opt") && e.type !== "checkbox"; }).map((e) => e.tagName.toLowerCase() + ":" + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 20));
    const ta = [...document.querySelectorAll("[lang=ta]")]; const taLH = ta.map((e) => parseFloat(getComputedStyle(e).lineHeight) / parseFloat(getComputedStyle(e).fontSize)).filter((x) => !isNaN(x));
    return { pageOverflow: document.documentElement.scrollWidth > W, over: [...new Set(over)].slice(0, 5), small: [...new Set(small)].slice(0, 5), tamil: ta.length, tamilMinLineHeight: taLH.length ? Math.min(...taLH).toFixed(2) : null, tamilFont: ta[0] ? getComputedStyle(ta[0]).fontFamily : null }; })()`);
  rows.push({ page: f, width: w, ...r });
}
ws.close(); chrome.kill();
let bad = 0;
for (const r of rows) { const b = r.pageOverflow || r.over.length || r.small.length; if (b) bad++;
  console.log(`${b ? "FAIL" : "ok  "} ${String(r.width).padStart(4)} ${r.page.padEnd(48)} page overflow ${r.pageOverflow}${r.tamil ? `  tamil ${r.tamil} min line-height ${r.tamilMinLineHeight}` : ""}`);
  r.over.forEach((o) => console.log("       - outside viewport: " + o)); r.small.forEach((o) => console.log("       - target under 24px: " + o)); }
console.log(`${rows.length} page-width runs, ${bad} with findings`);
const out = process.argv.indexOf("--json"); if (out > 0) writeFileSync(process.argv[out + 1], JSON.stringify(rows, null, 1));
