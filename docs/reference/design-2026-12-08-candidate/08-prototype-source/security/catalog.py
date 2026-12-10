"""Regenerates 04-components/component-catalog.pdf for candidate r1 from 04-components/component-specifications.md (X-31).
The old PDF is not edited: this builds a new one from the current specification plus a live specimen board rendered
with the approved tokens and acube-proto.css. Run: python catalog.py"""
import re, html, subprocess, pathlib
from build import ic, pill, tag, chip, btn, note, check, avatar, CHROME, TOKENS
HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
SPEC = (ROOT / "04-components/component-specifications.md").read_text(encoding="utf-8")

def inline(t):
    t = html.escape(t, quote=False)
    t = re.sub(r"`([^`]+)`", r"<code>\1</code>", t)
    t = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", t)
    t = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<i>\1</i>", t)
    return t

def md(src):
    out, lines, i = [], src.split("\n"), 0
    lst = []  # stack of list indents
    def close(to=-1):
        while lst and lst[-1] > to: out.append("</ul>"); lst.pop()
    while i < len(lines):
        l = lines[i]
        if l.startswith("|") and i + 1 < len(lines) and re.match(r"^\|[\s:|-]+\|$", lines[i + 1]):
            close(); hd = [c.strip() for c in l.strip("|").split("|")]; i += 2; rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append([c.strip() for c in lines[i].strip("|").split("|")]); i += 1
            out.append("<table><thead><tr>" + "".join(f"<th>{inline(c)}</th>" for c in hd) + "</tr></thead><tbody>" +
                       "".join("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>" for r in rows) + "</tbody></table>")
            continue
        m = re.match(r"^(#{1,4}) (.*)", l)
        if m: close(); n = len(m.group(1)); out.append(f"<h{n}>{inline(m.group(2))}</h{n}>"); i += 1; continue
        m = re.match(r"^(\s*)[-*] (.*)", l)
        if m:
            ind = len(m.group(1))
            if not lst or ind > lst[-1]: out.append("<ul>"); lst.append(ind)
            else: close(ind)
            out.append(f"<li>{inline(m.group(2))}</li>"); i += 1; continue
        m = re.match(r"^\s*\d+\. (.*)", l)
        if m: close(); out.append(f"<p class=num>{inline(l.strip())}</p>"); i += 1; continue
        if l.startswith(">"): close(); out.append(f"<blockquote>{inline(l.lstrip('> '))}</blockquote>"); i += 1; continue
        if l.strip() == "---": close(); out.append("<hr>"); i += 1; continue
        if l.strip() == "": close(); i += 1; continue
        close(); out.append(f"<p>{inline(l)}</p>"); i += 1
    close(); return "\n".join(out)

def board(theme):
    nav = "".join(f'<a class="nav-item {c}"><span class="tile">{ic(i)}</span>{t}</a>' for i, t, c in [("home", "Default", ""), ("shield", "Selected", "on"), ("bell", "With count <span class=count>3</span>", "")])
    return f'''<section class="board {theme}"><h2>Specimens · {theme} theme</h2><div class="grid">
<div class="card"><div class="card-b stack"><b>Buttons (§1)</b><div class="row">{btn("Primary","pri")}{btn("Secondary")}{btn("Ghost","ghost")}{btn("Destructive","danger")}{btn("Disabled","",attrs="disabled")}</div></div></div>
<div class="card"><div class="card-b stack"><b>Pills and tags (§11, 12px)</b><div class="row">{pill("Active","ok")}{pill("Pending","warn")}{pill("Rejected","err")}{pill("Info","info")}{pill("Use","pri nodot")}{pill("Revoked")}{tag("Custom")}{tag("Sensitive","sens")}{chip("Chennai HQ")}</div></div></div>
<div class="card"><div class="card-b stack"><b>Sidebar item states (§22, tokens only)</b><nav class="nav" style="padding:0">{nav}</nav></div></div>
<div class="card"><div class="card-b stack"><b>Alerts (§15)</b>{note("Info","Informational note.")}{note("Warning","Needs approval.","warn","alert")}{note("Error","This can't be done.","err","alert")}</div></div>
<div class="card"><div class="card-b stack"><b>Avatars and checks (§12, §5)</b><div class="row">{avatar("DN")}{avatar("KR","c3")}{avatar("சு","c1")}{check(True)}{check(False)}</div></div></div>
<div class="card"><div class="card-b stack"><b>Type scale (typography.md, 12px minimum)</b><div class="h1">H1 24/32 600</div><div class="h2">H2 15/22 600</div><div>Body 13/20</div><div class="cap">Label and caption 12/18</div></div></div>
</div></section>'''

doc = f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ACUBE HRMS component catalogue (candidate r1)</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;650;700&amp;family=Noto+Sans+Tamil:wght@400;600&amp;family=JetBrains+Mono&amp;display=swap">
<link rel="stylesheet" href="{(HERE / TOKENS).resolve().as_uri()}"><link rel="stylesheet" href="{(HERE / 'acube-proto.css').as_uri()}">
<style>@page{{size:A4;margin:16mm 14mm}} body{{background:var(--ac-card);color:var(--ac-fg);font:13px/20px Inter,'Noto Sans Tamil',sans-serif}}
.cover{{height:250mm;display:flex;flex-direction:column;justify-content:flex-end;page-break-after:always}} .cover h1{{font-size:26px;line-height:32px;margin:0 0 8px}}
.board{{page-break-after:always;padding:16px;border-radius:14px;background:var(--ac-bg);color:var(--ac-fg)}} .board h2{{font-size:15px;margin:0 0 12px}}
.board .grid{{display:grid;grid-template-columns:1fr 1fr;gap:12px}} .board .card{{break-inside:avoid}}
.spec h1{{font-size:24px;line-height:32px}} .spec h2{{font-size:15px;line-height:22px;margin:22px 0 6px;break-after:avoid}} .spec table{{width:100%;border-collapse:collapse;margin:8px 0;break-inside:avoid}}
.spec th,.spec td{{border:1px solid var(--ac-border);padding:4px 8px;text-align:left;font-size:12px;vertical-align:top}} .spec th{{background:var(--ac-surface-2)}}
.spec code{{font:12px 'JetBrains Mono',monospace;background:var(--ac-surface-2);padding:0 3px;border-radius:4px}} .spec blockquote{{margin:8px 0;padding:8px 12px;border-left:3px solid var(--ac-primary);background:var(--ac-primary-soft)}}
.spec ul{{margin:4px 0 8px;padding-left:20px}}</style></head><body>
<section class="cover"><p class="cap">ACUBE HRMS · design handoff 2026-12-08 · candidate r1 (not approved)</p><h1>Component catalogue</h1>
<p class="desc">Regenerated on 2026-12-08 from <code>04-components/component-specifications.md</code> (candidate r1, X-31). Specimens are rendered live with the approved tokens. The candidate corrections are typography X-29 and tokens X-30. The 2026-12-08 PDF this replaces was not edited.</p></section>
{board("light")}<div class="dark">{board("dark").replace('class="board dark"','class="board"')}</div>
<section class="spec">{md(SPEC)}</section></body></html>'''
src = HERE / "_catalog.html"; src.write_text(doc, encoding="utf-8")
out = ROOT / "04-components/component-catalog.pdf"
subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--virtual-time-budget=8000", f"--print-to-pdf={out}", src.as_uri()], check=True, capture_output=True)
src.unlink(); print("written", out, out.stat().st_size)
