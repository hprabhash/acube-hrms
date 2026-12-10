"""Builds the candidate security-workflow prototypes and their screenshots (design handoff 2026-12-08, candidate r1).

Reference prototypes only: static HTML, no data, no network calls except the Google Fonts stylesheet
used by every prototype in the handoff. Colours come from the approved tokens; copy follows design v16
(docs/security/TENANT_CONTEXT_DESIGN.md). Values marked "illustrative" are examples, not rules.

Usage:  python build.py            # write the HTML pages
        python build.py --render   # also render 1440/768/390 x light/dark screenshots with headless Chrome
"""
import os, re, subprocess, sys, pathlib

HERE = pathlib.Path(__file__).resolve().parent
SHOTS = HERE.parent.parent / "03-screenshots"
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
TOKENS = "../../02-design-system/variables.css"  # candidate r1 token overlay (--ac-input alias)

P = {  # lucide-style 24px stroke icons (subset)
 "home":"M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10",
 "user":"M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
 "users":"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
 "shield":"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
 "bell":"M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
 "org":"M3 21h18M5 21V7l7-4 7 4v14M9 9h1M9 13h1M14 9h1M14 13h1M10 21v-4h4v4",
 "sliders":"M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
 "log":"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8",
 "chart":"M3 3v18h18M18 17V9M13 17V5M8 17v-3",
 "grid":"M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z",
 "lock":"M5 11h14v10H5zM7 11V7a5 5 0 0 1 10 0v4",
 "mail":"M2 6h20v12H2zM2 6l10 7 10-7",
 "key":"M15.5 7.5l3 3L22 7l-3-3M21 2l-9.6 9.6M7.5 21a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z",
 "alert":"M12 9v4M12 17h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z",
 "info":"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01",
 "check":"M20 6 9 17l-5-5",
 "x":"M18 6 6 18M6 6l12 12",
 "clock":"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
 "search":"M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
 "plus":"M12 5v14M5 12h14",
 "pause":"M10 4H6v16h4zM18 4h-4v16h4",
 "usercheck":"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM16 11l2 2 4-4",
 "menu":"M4 6h16M4 12h16M4 18h16",
 "moon":"M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z",
 "laptop":"M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55A1 1 0 0 1 20.38 20H3.62a1 1 0 0 1-.9-1.45L4 16",
 "filter":"M22 3H2l8 9.46V19l4 2v-8.54z",
 "download":"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
 "building":"M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18zM6 12H4a2 2 0 0 0-2 2v8h4M18 9h2a2 2 0 0 1 2 2v11h-4M10 6h4M10 10h4M10 14h4M10 18h4",
}

def ic(name, size=16):
    return (f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
            f'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="{P[name]}"/></svg>')

def pill(t, tone=""): return f'<span class="pill {tone}">{t}</span>'
def tag(t, cls=""): return f'<span class="tag {cls}">{t}</span>'
def chip(t): return f'<span class="chip">{t}</span>'
def btn(t, kind="", icon=None, attrs=""):
    i = ic(icon, 15) if icon else ""
    return f'<button class="btn {kind}" {attrs}>{i}{t}</button>'
_ID = [0]
def uid(prefix="f"):
    _ID[0] += 1
    return f"{prefix}{_ID[0]}"
def note(title, text, tone="", icon="info"):
    role = {"err": 'role="alert"', "ok": 'role="status"'}.get(tone, 'role="note"')
    return f'<div class="note {tone}" {role}><span class="ni">{ic(icon)}</span><div><b>{title}</b><p>{text}</p></div></div>'
_GROUP = [0]
def state(label, html):
    _GROUP[0] += 1
    return f'<section class="state" aria-label="State: {label}"><span class="state-label" aria-hidden="true">{ic("info",14)}State: {label}</span>{html}</section>'
def card(title, cap, body, right=""):
    return f'<div class="card"><div class="card-h"><div class="t"><h2 class="h2">{title}</h2><p class="cap">{cap}</p></div>{right}</div><div class="card-b">{body}</div></div>'
def avatar(ini, cls=""): return f'<span class="avatar sm {cls}" aria-hidden="true">{ini}</span>'
def ent(ini, name, sub, cls=""): return f'<div class="ent">{avatar(ini, cls)}<div><b>{name}</b><span class="sub">{sub}</span></div></div>'
def table(heads, rows, cls="rt", caption="", rowlink=False):
    h = "".join(f'<th scope="col">{x}</th>' for x in heads)
    cap = f'<caption class="sr-only">{caption}</caption>' if caption else ""
    body = ""
    for r in rows:
        attrs = ' tabindex="0" aria-haspopup="dialog"' if rowlink else ""
        body += f"<tr{attrs}>" + "".join(f'<td data-l="{heads[i]}">{c}</td>' for i, c in enumerate(r)) + "</tr>"
    return f'<table class="{cls}">{cap}<thead><tr>{h}</tr></thead><tbody>{body}</tbody></table>'
def tbox(tool, tbl, foot=""):
    f = f'<div class="tfoot" role="status">{foot}</div>' if foot else ""
    return f'<div class="tbox">{tool}{tbl}{f}</div>'
def toolbar(*items): return '<div class="tool">' + "".join(items) + "</div>"
def search(ph): return f'<div class="search" role="search">{ic("search",15)}<input type="search" placeholder="{ph}" aria-label="{ph}"></div>'
def kv(pairs): return '<dl class="kv">' + "".join(f"<dt>{k}</dt><dd>{v}</dd>" for k, v in pairs) + "</dl>"
def sheet(title, sub, body, foot="", head_extra=""):
    i = uid("t")
    f = f'<div class="sheet-f">{foot}</div>' if foot else ""
    return (f'<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="{i}"><div class="sheet-h">{head_extra}<div class="t"><h2 class="h3" id="{i}">{title}</h2>'
            f'<p class="cap">{sub}</p></div>{btn("", "ghost icon", "x", "aria-label=\"Close\"")}</div><div class="sheet-b">{body}</div>{f}</div>')
def dialog(title, body, actions):
    i = uid("t")
    return f'<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="{i}"><h2 class="h3" id="{i}">{title}</h2>{body}<div class="row">{actions}</div></div>'
def field(label, value, cls="", helptext="", helpcls="", kind="text", multi=False, maxlen=None, auto=""):
    i = uid("f"); hid = f"{i}h"
    err = cls == "err" or helpcls == "err"
    desc = f' aria-describedby="{hid}"' if helptext or maxlen else ""
    inv = ' aria-invalid="true"' if err else ""
    dis = " disabled" if cls == "dis" else ""
    ac = f' autocomplete="{auto}"' if auto else ""
    if kind == "text" and "@" in value and " " not in value.strip(): kind = "email"
    if "••" in value: kind, value, ac = "password", "correct-horse-battery", ac or ' autocomplete="new-password"'
    if multi:
        ctl = f'<textarea class="input" id="{i}"{desc}{inv}{f" maxlength={maxlen}" if maxlen else ""}>{value}</textarea>'
    elif cls == "ph":
        ctl = f'<input class="input" id="{i}" type="{kind}" placeholder="{value}"{desc}{inv}{ac}>'
    else:
        ctl = f'<input class="input" id="{i}" type="{kind}" value="{value}"{desc}{inv}{dis}{ac}>'
    hparts = ""
    if helptext or maxlen:
        live = ' role="alert"' if err else ""
        counter = f'<span>{len(value)} / {maxlen}</span>' if maxlen else ""
        hparts = f'<span class="help {helpcls} {"count-help" if maxlen else ""}" id="{hid}"{live}><span>{helptext}</span>{counter}</span>'
    return f'<div class="field"><label for="{i}">{label}</label>{ctl}{hparts}</div>'
def opt(title, sub, on=False, dis=False):
    name = f"g{_GROUP[0]}"
    sb = f'<p class="cap">{sub}</p>' if sub else ""
    return (f'<label class="opt {"on" if on else ""} {"dis" if dis else ""}"><input type="radio" name="{name}"{" checked" if on else ""}{" disabled" if dis else ""}>'
            f'<span class="radio" aria-hidden="true"></span><div><b>{title}</b>{sb}</div></label>')
def radiogroup(label, *opts): return f'<div role="radiogroup" aria-label="{label}" class="stack" style="gap:8px">{"".join(opts)}</div>'
def checkbox(label, on=False): return f'<label class="cb"><input type="checkbox"{" checked" if on else ""}>{label}</label>'
def otp(label, digits="", n=6):
    g = uid("o")
    boxes = "".join(f'<input class="otp-d" inputmode="numeric" maxlength="1" aria-label="Digit {k+1} of {n}" value="{digits[k] if k < len(digits) else ""}"{" autocomplete=one-time-code" if k == 0 else ""}>' for k in range(n))
    return f'<fieldset class="field otp-f"><legend class="lbl">{label}</legend><div class="otp">{boxes}</div></fieldset>'
def gap(text): return f'<p class="cap gapnote">{ic("info",13)} {text}</p>'

def stats(items):
    out = ""
    for icon, tone, l, v, sub in items:
        out += f'<div class="stat"><span class="ic {tone}">{ic(icon)}</span><div><div class="l">{l}</div><div class="v">{v}</div><div class="sub">{sub}</div></div></div>'
    return f'<div class="stats">{out}</div>'
def hcard(title, desc, actions="", st="", tabs=None):
    t = ""
    if tabs:
        t = '<nav class="tabs" aria-label="Sections">' + "".join(
            f'<a href="#" class="tab {"on" if on else ""}" {"aria-current=page" if on else ""}>{label}{f"<span class=n>{n}</span>" if n else ""}</a>' for label, n, on in tabs) + "</nav>"
    return (f'<header class="hcard {"tabs-in" if tabs else ""}"><div class="hrow"><div class="t"><h1 class="h1">{title}</h1><p class="desc">{desc}</p></div>'
            f'<div class="actions">{actions}</div></div>{st}{t}</header>')
def timeline(items):
    out = ""
    for st_, title, sub in items:
        mark = {"done": ic("check", 12), "fail": ic("x", 12)}.get(st_, "")
        out += f'<div class="tl-i"><span class="dot {st_}">{mark}</span><div><b>{title}</b><p class="cap">{sub}</p></div></div>'
    return f'<div class="tl">{out}</div>'
def check(on): return f'<span class="check {"on" if on else ""}" role="img" aria-label="{"Yes" if on else "No"}">{ic("check",12) if on else ""}</span>'

TENANT_NAV = [("Workspace", [("home", "Home", None), ("user", "My profile", None), ("bell", "Notifications", "3")]),
              ("Administration", [("shield", "Users & roles", "3"), ("org", "Organisation", None), ("sliders", "Settings", None)]),
              ("Governance", [("log", "Audit log", None), ("chart", "Reports", None)])]
PLATFORM_NAV = [("Platform", [("grid", "Overview", None), ("building", "Companies", "3"), ("log", "Audit log", None)])]

def shell(nav, on, crumbs, body, foot=("All branches", "Divya Natarajan · Org admin")):
    items = ""
    for group, entries in nav:
        items += f'<div class="nav-group">{group}</div>'
        for icon, label, count in entries:
            c = f'<span class="count">{count}</span>' if count else ""
            cur = 'aria-current="page"' if label == on else ""
            items += f'<a href="#" class="nav-item {"on" if label == on else ""}" {cur}><span class="tile">{ic(icon)}</span>{label}{c}</a>'
    cr = ' <span class="sep" aria-hidden="true">/</span> '.join(crumbs[:-1] + [f"<b>{crumbs[-1]}</b>"])
    name = foot[1].split(" · ")[0]
    ini = "".join(w[0] for w in name.split()[:2]).upper()
    return f'''<a class="skip" href="#main">Skip to content</a><div class="shell"><aside class="sidebar" aria-label="Sidebar"><div class="logo"><span class="logo-mark">A</span><div class="logo-text"><b>ACUBE</b><span>Employee portal</span></div></div>
<nav class="nav" aria-label="Main">{items}</nav><div class="side-foot">{avatar(ini)}<div><b>{foot[0]}</b><span>{foot[1]}</span></div></div></aside>
<div class="panel"><div class="topbar">{btn("", "ghost icon", "menu", 'aria-label="Open navigation"')}<b>{crumbs[-1]}</b>{btn("", "ghost icon", "bell", 'aria-label="Notifications"')}{avatar(ini)}</div>
<header class="header">{btn("", "ghost icon", "menu", 'aria-label="Toggle sidebar"')}<nav class="crumbs" aria-label="Breadcrumb">{cr}</nav><span class="spacer"></span>{search("Search people, requests, pages")}
{btn("", "ghost icon", "moon", 'aria-label="Switch theme"')}{btn("", "ghost icon", "bell", 'aria-label="Notifications, 3 unread"')}{btn(avatar(ini), "ghost icon", attrs=f'aria-label="Account menu: {name}"')}</header>
<main class="body" id="main" tabindex="-1"><div class="page">{body}</div></main></div></div>'''

def _ta(html):
    parts = re.split(r"(<[^>]+>)", html)
    return "".join(x if x.startswith("<") else re.sub(r"([\u0B80-\u0BFF][\u0B80-\u0BFF\s]*[\u0B80-\u0BFF]|[\u0B80-\u0BFF])", r'<span lang="ta">\1</span>', x) for x in parts)
def document(title, inner):
    inner = _ta(inner)
    return f'''<!doctype html>
<html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} — ACUBE HRMS (candidate prototype)</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;650;700&amp;family=Noto+Sans+Tamil:wght@400;500;600&amp;display=swap">
<link rel="stylesheet" href="{TOKENS}"><link rel="stylesheet" href="acube-proto.css">
<script>if(location.hash==="#dark")document.documentElement.classList.add("dark")</script>
</head><body>{inner}</body></html>
'''

UR_TABS = lambda which: [("Roles & permissions", None, which == 0), ("People", None, which == 1), ("Security requests", "3", which == 2), ("Signed in now", None, which == 3)]
UR_DESC = "Grant roles and review security requests. The database checks every change; this screen only shows what you may do."

PAGES = {}

# 04-01 Roles and permissions: use versus may-assign, sensitive codes, role version
rows = [
 ("<span class=mono>employees.directory.view</span>", "See the employee directory", check(True), check(False), ""),
 ("<span class=mono>employees.records.view</span>", "View employee records", check(True), check(False), tag("Sensitive", "sens")),
 ("<span class=mono>employees.records.manage</span>", "Edit employee records", check(True), check(False), tag("Sensitive", "sens")),
 ("<span class=mono>employees.invitations.create</span>", "Invite employees to sign in", check(True), check(False), ""),
 ("<span class=mono>organization.structure.view</span>", "View branches and departments", check(True), check(False), ""),
 ("<span class=mono>holidays.view</span>", "View holiday calendars", check(True), check(True), ""),
 ("<span class=mono>projects.assignments.view</span>", "View project assignments", check(False), check(True), ""),
]
roles_list = "".join(f'<tr class="{"sel" if sel else ""}"><td data-l="Role">{ent(i, n, s)}</td><td data-l="Type">{t}</td></tr>' for i, n, s, t, sel in [
 ("OA", "Org admin", "2 holders · version 3", tag("Default"), False), ("HR", "HR", "3 holders · version 4", tag("Default"), True),
 ("PY", "Payroll", "2 holders · version 2", tag("Default"), False), ("IT", "IT admin", "2 holders · version 2", tag("Default"), False),
 ("FV", "Finance viewer", "1 holder · version 1", tag("Default"), False), ("EM", "Employee", "205 holders · version 1", tag("Default"), False)])
p = hcard("Users & roles", UR_DESC, btn("Grant role", "pri", "plus"), tabs=UR_TABS(0))
p += f'''<div class="grid2 wide-r"><div class="tbox"><div class="card-h"><div class="t"><h2 class="h2">Roles</h2><p class="cap">Pick a role to see its permissions</p></div></div><table class="rt"><tbody>{roles_list}</tbody></table></div>
<div class="stack"><div class="tbox"><div class="card-h"><div class="t"><h2 class="h2">HR <span class="tag">Default</span> <span class="tag sens">Sensitive role</span></h2><p class="cap">Version 4 · changed 2 Dec 2026 by Divya Natarajan · illustrative composition</p></div>{btn("Edit permissions", "sm")}</div>
<div class="card-b" style="padding-bottom:0">{note("Use and may assign are separate rights", "<b>Use</b> lets holders do the action. <b>May assign</b> lets holders give that permission to others; it never lets them use it. Branch scope belongs to each grant, not to the role.")}</div>
<div style="padding-top:12px">{table(["Permission code", "What it allows", "Use", "May assign", "Sensitivity"], rows)}</div>
<div class="tfoot"><span>7 permission codes · sensitive codes need a second approval when granted</span><span>Codes come from the permission catalogue</span></div></div>
{note("Changes to this role need approval", "Adding a sensitive code, or may assign for a sensitive code, creates a role-change request. Another organization administrator, who holds neither this role nor an approved grant of it waiting for acceptance, must approve it. Removing a code needs no second approval, but still needs may assign for that code and is refused if no active administrator would remain.", "warn", "alert")}</div></div>'''
PAGES["04-01_users-roles-permissions-c1"] = ("Users & roles · roles and permissions", shell(TENANT_NAV, "Users & roles", ["Administration", "Users & roles"], p))

# 04-02 Person: effective permissions, grants and their states, permission-aware actions
eff = table(["Permission code", "Right", "Branch scope", "From"], [
 ("<span class=mono>employees.records.view</span> " + tag("Sensitive", "sens"), pill("Use", "pri nodot"), chip("Chennai HQ") + " " + chip("Coimbatore"), "HR"),
 ("<span class=mono>employees.records.manage</span> " + tag("Sensitive", "sens"), pill("Use", "pri nodot"), chip("Chennai HQ") + " " + chip("Coimbatore"), "HR"),
 ("<span class=mono>employees.invitations.create</span>", pill("Use", "pri nodot"), chip("Chennai HQ") + " " + chip("Coimbatore"), "HR"),
 ("<span class=mono>holidays.view</span>", pill("Use", "pri nodot") + " " + pill("May assign", "info nodot"), chip("All branches"), "HR, Employee"),
 ("<span class=mono>projects.assignments.view</span>", pill("May assign", "info nodot"), chip("Chennai HQ") + " " + chip("Coimbatore"), "HR"),
])
grants = table(["Role", "Branches", "Status", "Granted or requested", ""], [
 (ent("HR", "HR", "Version 4"), chip("Chennai HQ") + " " + chip("Coimbatore"), pill("Active", "ok"), "Granted by Divya Natarajan · 12 Nov 2026", btn("Revoke", "sm")),
 (ent("EM", "Employee", "Version 1"), chip("All branches"), pill("Active", "ok"), "Granted at activation · 4 Jan 2026", btn("Revoke", "sm", attrs='disabled title="The employee role cannot be removed"')),
 (ent("PY", "Payroll", "Version 2 · sensitive"), chip("All branches"), pill("Pending second approval", "warn"), "Requested by Divya Natarajan · 7 Dec 2026", btn("View request", "sm")),
 (ent("FV", "Finance viewer", "Version 1"), chip("All branches"), pill("Rejected", "err"), "Rejected by Arun Prakash · 3 Dec 2026", ""),
 (ent("IT", "IT admin", "Version 2"), chip("Chennai HQ"), pill("Revoked", ""), "Revoked by Divya Natarajan · 1 Dec 2026 (from audit history)", ""),
])
person = f'''<div class="tbox"><div class="card-h"><span class="avatar lg c3">KR</span><div class="t"><h2 class="h2">Karthik Raman {pill("Active", "ok")} {pill("Recovery protected", "warn")}</h2><p class="cap">ATS-000087 · karthik.r@ats.example · HR executive · Chennai HQ</p></div>
<div class="actions" style="flex-basis:100%;justify-content:flex-start">{btn("Grant role", "sm pri", "plus")}{btn("Sign out everywhere", "sm")}{btn("Disable sign-in", "sm")}{btn("Recovery…", "sm")}</div></div>
<nav class="tabs" style="margin:0;padding:0 20px;border-top:0" aria-label="Person"><a href="#" class="tab on" aria-current="page">Access</a><a href="#" class="tab">Security</a><a href="#" class="tab">History</a></nav>
<div class="card-b"><h3 class="h2">Effective permissions</h3><p class="cap">Combined from every grant, active or approved but waiting for invitation acceptance. Pending requests give no access.</p></div>{eff}
<div class="card-b" style="border-top:1px solid var(--ac-border)"><h3 class="h2">Grants</h3><p class="cap">Revoking removes access at once and never needs a second approval. It still needs may assign for every code in the role, and is refused if no active administrator would remain.</p></div>{grants}</div>'''
side = state("You may act on this person", note("Actions available", "You hold may assign for every right Karthik has, across his branches, so you can disable, sign out or revoke.", "ok", "check")) + \
 state("Your rights are narrower", f'<div class="card"><div class="card-b row">{btn("Disable sign-in", "sm", attrs="disabled")}{btn("Sign out everywhere", "sm", attrs="disabled")}{btn("Revoke", "sm", attrs="disabled")}</div></div>' +
       note("You can't act on this person", "You can only act on people whose rights you can assign in full. Ask an administrator with broader rights.", "", "lock")) + \
 state("Viewing your own access", note("You can't change your own access", "Ask another administrator to grant or revoke your roles.", "", "lock")) + \
 state("Last organization administrator", dialog("Disable Divya Natarajan's sign-in?", note("This can't be done", "At least one active organization administrator must remain. Add or approve another administrator first.", "err", "alert"), btn("Close")))
p = hcard("Users & roles", UR_DESC, btn("Grant role", "pri", "plus"), tabs=UR_TABS(1)) + person + f'<div class="states">{side}</div>'
PAGES["04-02_user-access-and-grants-c1"] = ("Users & roles · person and grants", shell(TENANT_NAV, "Users & roles", ["Administration", "Users & roles", "Karthik Raman"], p))

# 04-03 Grant a role: may-assign subset, branch scope, approval trigger, single-admin company
def grant_sheet(body, foot_help, primary, pdis=False):
    return sheet("Grant a role", "To Karthik Raman · HR executive", body, f'<span class="help">{foot_help}</span>{btn("Cancel")}{btn(primary, "pri", attrs="disabled" if pdis else "")}')
scope = f'''<div class="lbl">Branches</div>{opt("All branches", "Not available: your assignment scope is Chennai HQ and Coimbatore", dis=True)}{opt("Selected branches", "Only branches inside your assignment scope", on=True)}
<div class="row">{chip("Chennai HQ " + ic("x", 12))}{chip("Coimbatore " + ic("x", 12))}<span class="help">Madurai is outside your scope</span></div>'''
s1 = grant_sheet(field("Role", "People manager · version 2") + scope + note("Granted immediately", "You may assign every permission in this role, and none of them is sensitive."), "Audited as user.role_granted", "Grant role")
s2 = grant_sheet(field("Role", "Finance viewer · version 1", "err", "This role can't be granted by you.", "err") + note("You can't assign this role", "It includes <span class=mono>projects.billing.view</span>, which you may not assign. The whole grant is refused; roles are never granted in part.", "err", "alert"), "Nothing is saved", "Grant role", True)
s3 = grant_sheet(field("Role", "Payroll · version 2") + opt("All branches", "Your assignment scope is all branches", on=True) +
      note("Needs a second approval", "This role includes sensitive permissions. Another organization administrator, who is neither you nor Karthik, must approve. Karthik gets no access until then.", "warn", "alert"), "The request records role version 2", "Request approval")
s4 = grant_sheet(field("Role", "Org admin · version 3") + opt("All branches", "Your assignment scope is all branches", on=True) +
      note("Would make Karthik an organization administrator", "This needs approval by another organization administrator.", "warn", "alert") +
      note("No one can approve yet", "You are the only active organization administrator, so the request will stay pending until a second administrator exists. See Add a second administrator.", "", "info"), "No time limit; no bypass", "Request approval")
s5 = '<div class="card"><div class="card-b">' + note("Request sent for approval", "Payroll for Karthik Raman is waiting for a second administrator. You can cancel it from Security requests.", "ok", "check") + '</div></div>'
p = hcard("Users & roles", UR_DESC, tabs=UR_TABS(1)) + '<div class="states">' + state("Assignable, branch-limited assigner", s1) + state("Role contains a code you can't assign", s2) + \
    state("Sensitive role: second approval", s3) + state("Would create an administrator, single-admin company", s4) + state("After requesting", s5) + '</div>'
PAGES["04-03_grant-role-delegation-c1"] = ("Grant a role · delegation states", shell(TENANT_NAV, "Users & roles", ["Administration", "Users & roles", "Grant a role"], p))

# 04-04 Security requests: approve with version binding, reject with reason, requester and target views
req = table(["Request", "For", "Requested by", "Requested", "Status"], [
 (ent("PY", "Grant Payroll", "All branches · version 2 · sensitive"), "Karthik Raman", "Divya Natarajan", "7 Dec 2026, 10:12", pill("Pending", "warn")),
 (ent("HR", "Change HR", "Adds employees.bank.view (use)"), "Role: HR", "Arun Prakash", "6 Dec 2026, 16:40", pill("Pending", "warn")),
 (ent("AJ", "Reset authenticator", "Recovery protected · needs approval", "c1"), "அனிதா ஜோசப் (Anitha Joseph)", "Arun Prakash", "6 Dec 2026, 09:05", pill("Pending", "warn")),
 (ent("FV", "Grant Finance viewer", "All branches · version 1"), "Meera Srinivasan", "Divya Natarajan", "3 Dec 2026, 11:20", pill("Rejected", "err")),
 (ent("HR", "Grant HR", "Role changed to version 4"), "Sanjay Kumar", "Arun Prakash", "1 Dec 2026, 15:02", pill("Invalidated", "")),
], caption="Security requests", rowlink=True)
detail = sheet("Grant Payroll to Karthik Raman", "Requested by Divya Natarajan · 7 Dec 2026, 10:12", kv([
 ("Person", "Karthik Raman · karthik.r@ats.example"), ("Role", "Payroll · version 2 · sensitive"), ("Branches", chip("All branches")),
 ("Why approval", "Gives sensitive use rights"), ("Account since request", "Unchanged"), ("Recovery restrictions", "None")]) +
 '<h3 class="h2">Recovery history</h3>' + timeline([("done", "Email changed by Arun Prakash", "Approved by Divya Natarajan · 14 Oct 2026"), ("done", "Recovery clearance completed", "By Karthik Raman · 2 Nov 2026")]),
 f'<span class="help">Approval binds role version 2</span>{btn("Reject")}{btn("Approve", "pri")}', avatar("PY"))
sv = [state("You may approve", detail),
 state("You requested it", '<div class="card"><div class="card-b stack">' + note("Waiting for another administrator", "You requested this, so you can't approve it. You can cancel it.", "", "clock") + f'<div class="row">{btn("Cancel request")}</div></div></div>'),
 state("You are the person concerned", note("No actions", "Requests about your own access are decided by other administrators.", "", "lock")),
 state("Role changed after the request", note("Request invalidated", "HR changed from version 3 to version 4 after this request. Ask for a new request if it's still needed.", "", "info")),
 state("Branch-limited administrator", note("You can't approve security requests", "Only organization administrators with all-branch access can approve.", "", "lock")),
 state("Reject", dialog("Reject this request?", field("Reason (required)", "Payroll access isn't needed for this role", multi=True, maxlen=500) + '<p class="cap">The reason is required and recorded in the audit log.</p>', btn("Cancel") + btn("Reject request", "danger"))),
 state("Already decided by someone else", note("This request was already decided", "Refresh to see the outcome. Nothing was changed.", "", "info"))]
p = hcard("Users & roles", UR_DESC, tabs=UR_TABS(2)) + tbox(toolbar(search("Search requests"), btn("Filter", "", "filter"), '<span class="spacer"></span>', btn("Pending", "sm pri"), btn("All", "sm ghost")), req, "<span>Showing 1–5 of 5</span><span>Grant · role change · account action</span>") + '<div class="states">' + "".join(sv) + "</div>"
PAGES["04-04_security-requests-c1"] = ("Users & roles · security requests", shell(TENANT_NAV, "Users & roles", ["Administration", "Users & roles", "Security requests"], p))

# 04-05 Account recovery and restricted actors
rec = sheet("Recovery for Anitha Joseph", "அனிதா ஜோசப் · ATS-000112 · Recovery protected", '<div class="lbl">Action</div>' +
 opt("Reactivate sign-in", "Only for a disabled account", dis=True) + opt("Change email address", "Sets a new address; she verifies it later") +
 opt("Reset two-step verification", "Removes her authenticator and signs her out everywhere", on=True) + opt("Unlink Google account", "She signs in with a password instead") +
 opt("Clear recovery protection", "Not available while she is protected now: she holds administrator or sensitive rights, or a request for them is pending. Clearing always needs a second approval", dis=True) +
 note("Needs approval", "Anitha is recovery protected. Another organization administrator, who is neither you nor Anitha, must approve. The approval is bound to her current account state.", "warn", "alert"),
 f'<span class="help">You become restricted for this account once it runs</span>{btn("Cancel")}{btn("Request approval", "pri")}')
imm = '<div class="card"><div class="card-b stack">' + note("Applies immediately", "Sanjay Kumar isn't recovery protected, so this runs now. It's recorded in the audit log, and you become restricted for his account.", "ok", "check") + "</div></div>"
restricted = note("You can't do this for Anitha Joseph", "You recovered this account earlier. Until she completes recovery clearance you can't recover it again, approve changes to it, disable it, sign it out or revoke its trusted devices. This attempt was recorded and other administrators were told.", "err", "lock")
contain = sheet("Request containment", "For Anitha Joseph · needs another administrator", '<div class="lbl">Actions to request</div>' +
 f'<div class="row">{check(True)} Disable sign-in</div><div class="row">{check(True)} Sign out everywhere</div><div class="row">{check(False)} Revoke trusted devices</div>' +
 note("Who can approve", "An all-branch organization administrator who is not you, not Anitha and not restricted for her account. Approval runs the actions at once.", "", "info"),
 f'{btn("Cancel")}{btn("Request containment", "pri")}')
blocked = note("Containment is paused", "Anitha is completing recovery clearance from a fresh sign-in. Containment requests can't be filed or approved until that attempt ends.", "", "clock")
noapp = note("No other administrator can approve", "You can still revoke roles now, add a second administrator, or request a company suspension. There's no bypass.", "warn", "alert")
p = hcard("Users & roles", UR_DESC, tabs=UR_TABS(1)) + '<div class="states">' + state("Protected target: approval needed", rec) + state("Unprotected target", imm) + \
    state("Restricted actor tries a protected action", restricted) + state("Restricted actor: containment request", contain) + state("Clearance attempt pending", blocked) + state("No eligible approver", noapp) + "</div>"
PAGES["04-05_account-recovery-restricted-actors-c1"] = ("Account recovery and restricted actors", shell(TENANT_NAV, "Users & roles", ["Administration", "Users & roles", "Recovery"], p))

# 04-06 Second administrator (tenant)
form = card("Add a second administrator", "You're the only active organization administrator",
 '<div class="form">' + note("Why this exists", "Approvals and recoveries need a second administrator. The platform team checks the request and sends the invitation; they never see the token.") +
 field("Email address", "arun.prakash@ats.example") + field("Display name", "Arun Prakash") +
 '<p class="cap">The request expires after 7 days if the platform team hasn\'t fulfilled it. Once fulfilled, the invitation is valid for 72 hours and can\'t be extended or re-sent.</p>' +
 f'<div class="row">{btn("Send request", "pri")}</div></div>')
status = card("Request status", "Request opened 2 Dec 2026, 10:00", timeline([("done", "Requested", "By Divya Natarajan · 2 Dec 2026, 10:00"), ("done", "Fulfilled by the platform team", "Invitation sent · 3 Dec 2026, 14:00"),
 ("now", "Waiting for Arun to accept", "Invitation expires 6 Dec 2026, 14:00"), ("", "Arun becomes an organization administrator", "Checked again when he accepts")]), btn("Cancel request", "sm"))
sv = [state("Expired before fulfilment", note("Request expired", "The platform team didn't fulfil it within 7 days. You can send a new request.", "", "clock")),
 state("Invitation expired (request void)", note("Invitation expired", "Arun didn't accept within 72 hours. His pending account can't sign in. You can send a new request, and the same email can be used again.", "", "clock")),
 state("Checks failed at acceptance", note("Arun's account is active, but not as administrator yet", "Something changed after the request, so his administrator role became an ordinary request that needs approval.", "warn", "alert")),
 state("Completed", note("Arun Prakash is now an organization administrator", "The request is complete.", "ok", "check")),
 state("Not available", note("Only for a single-administrator company", "There's already another active organization administrator, or a request is open. Requests can't be filed while the company is suspended.", "", "lock"))]
p = hcard("Users & roles", UR_DESC, tabs=UR_TABS(1)) + f'<div class="grid-eq">{form}{status}</div><div class="states">' + "".join(sv) + "</div>"
PAGES["04-06_second-administrator-request-c1"] = ("Second administrator request", shell(TENANT_NAV, "Users & roles", ["Administration", "Users & roles", "Second administrator"], p))

# 04-07 Company suspension request (tenant)
d = dialog("Request a company suspension?", '<p class="fg2">Use this only when no other administrator can approve containment for Anitha Joseph. The platform team decides. Anitha is not told and can\'t see this request.</p>' +
 '<div class="lbl">Reason</div>' + opt("Hostile or compromised account", "", on=True) + opt("Other", "") + '<p class="cap">No other details are collected.</p>', btn("Cancel") + btn("Send request", "danger"))
filed = card("Suspension request", "Filed 7 Dec 2026, 18:20", kv([("Status", pill("Open", "warn")), ("Reason", "Hostile or compromised account"), ("Concerns", "Anitha Joseph")]) +
 f'<div class="row" style="margin-top:12px">{btn("Cancel request")}</div><p class="cap" style="margin-top:8px">You, or another all-branch administrator restricted for Anitha, can cancel it. Anitha never can.</p>')
sv = [state("Request form", d), state("Open request", filed),
 state("Not available: an approver exists", note("Ask an administrator instead", "Another all-branch administrator can approve containment, so a suspension request isn't available.", "", "lock")),
 state("Already open", note("A request is already open", "Only one suspension request can be open for the company.", "", "info")),
 state("Decided", note("The platform team decided this request", "Outcome: dismissed. Nothing was suspended.", "", "info"))]
p = hcard("Users & roles", UR_DESC, tabs=UR_TABS(1)) + '<div class="states">' + "".join(sv) + "</div>"
PAGES["04-07_company-suspension-request-c1"] = ("Company suspension request", shell(TENANT_NAV, "Users & roles", ["Administration", "Users & roles", "Suspension request"], p))

# 02-07 Platform: second-admin and suspension requests
PFOOT = ("Platform", "Ravi Shankar · Platform admin")
sa = tbox(toolbar(search("Search companies")), table(["Request", "Company", "Requested", "Expires", ""], [
 ('<span class=mono>req-0193a7</span>', ent("TB", "Tamil Bytes", "TBX"), "5 Dec 2026, 09:30", "12 Dec 2026, 09:30", btn("Fulfil", "sm pri")),
 ('<span class=mono>req-0193a2</span>', ent("NS", "Northstar Labs", "NSL"), "2 Dec 2026, 17:05", "9 Dec 2026, 17:05", btn("Fulfil", "sm pri"))]), "<span>Showing 2 of 2 open requests · recipients are never shown</span>")
su = tbox(toolbar(search("Search companies")), table(["Company", "Reason", "Requested", "Status", ""], [
 (ent("TB", "Tamil Bytes", "TBX"), "Hostile or compromised account", "7 Dec 2026, 18:20", pill("Open", "warn"), btn("Dismiss", "sm") + " " + btn("Suspend company", "sm danger")),
 (ent("NS", "Northstar Labs", "NSL"), "Other", "1 Dec 2026, 11:00", pill("Dismissed", ""), "")]), "<span>The platform never sees who filed a request or whom it concerns</span>")
sv = [state("Fulfil", dialog("Fulfil the request for Tamil Bytes?", '<p class="fg2">The company\'s single administrator asked for a second one. The default org admin role is granted and an invitation, valid for 72 hours, is emailed to the recipient. You won\'t see the address or the token.</p>', btn("Cancel") + btn("Fulfil request", "pri"))),
 state("Can't be fulfilled", note("This request can't be fulfilled", "It may have expired, the company's administrators may have changed, or you may not be eligible to fulfil it.", "err", "alert")),
 state("Suspend from a request", dialog("Suspend Tamil Bytes?", '<p class="fg2">Everyone in the company is signed out and can\'t sign in. Pending recovery clearances are invalidated; recovery restrictions are kept.</p>', btn("Cancel") + btn("Suspend company", "danger"))),
 state("No longer eligible", note("Request dismissed: no longer eligible", "The conditions changed after it was filed. Nothing was suspended.", "", "info")),
 state("Already decided", note("This request was already decided", "Nothing was changed.", "", "info"))]
p = hcard("Companies", "Companies on the platform and the requests that need you. The platform never opens a company's data.", btn("Add company", "pri", "plus"),
          tabs=[("All companies", "24", False), ("Second-admin requests", "2", True), ("Suspension requests", "1", False)]) + \
    f'<h2 class="h2">Second-administrator requests</h2>{sa}<h2 class="h2">Suspension requests</h2>{su}<div class="states">' + "".join(sv) + "</div>"
PAGES["02-07_platform-requests-c1"] = ("Platform · companies · requests", shell(PLATFORM_NAV, "Companies", ["Platform", "Companies", "Requests"], p, PFOOT))

# 02-08 Platform: company security (first-admin re-issue, suspend, reactivate)
comp = sheet("Tamil Bytes", "TBX · created 28 Nov 2026 · Asia/Kolkata", f'''<nav class="tabs" style="margin:-20px -20px 0;padding:0 20px;border-top:0" aria-label="Company"><a href="#" class="tab">Overview</a><a href="#" class="tab">Settings</a><a href="#" class="tab on" aria-current="page">Security</a></nav>
{kv([("Status", pill("Active", "ok")), ("First administrator", "Invited · not yet accepted"), ("Last re-issue", "1 Dec 2026, 09:00")])}
{note("Re-issue the first administrator's invitation", "Revokes the open invitation and emails a new one to the same address. Allowed only while no administrator is active.")}
<div class="row">{btn("Re-issue invitation", "pri")}{btn("Suspend company", "danger")}</div>''', head_extra=avatar("TB"))
sv = [state("Company sheet: security tab", comp),
 state("Too soon to re-issue", note("Re-issue not available yet", "Available after 8 Dec 2026, 09:00 (shown from the server; the minimum interval is not decided).", "", "clock")),
 state("Re-issue not allowed", note("Re-issue not available", "An administrator has already activated their account, so the first administrator's invitation can't be re-issued.", "", "lock")),
 state("Suspended company", '<div class="card"><div class="card-b stack">' + kv([("Status", pill("Suspended", "err")), ("Since", "7 Dec 2026, 19:02")]) +
       note("Reactivation restores sign-in only", "Recovery restrictions stay. People who were clearing recovery start again. A second-admin request filed before the suspension can still be fulfilled.", "", "info") + f'<div class="row">{btn("Reactivate company", "pri")}</div></div></div>'),
 state("Add company (no roles chosen here)", sheet("Add company", "Default roles are copied from the approved set", field("Company name", "Tamil Bytes") + field("Employee code prefix", "TBX") + field("Time zone", "Asia/Kolkata") +
       field("First administrator email", "admin@tamilbytes.example") + field("First administrator name", "Kavitha Ramesh") + '<p class="cap">The invitation is emailed. You never see its token.</p>', f'{btn("Cancel")}{btn("Add company", "pri")}'))]
p = hcard("Companies", "Companies on the platform. Billing and branding are deferred and not shown.", tabs=[("All companies", "24", True), ("Second-admin requests", "2", False), ("Suspension requests", "1", False)]) + '<div class="states">' + "".join(sv) + "</div>"
PAGES["02-08_platform-company-security-c1"] = ("Platform · company security", shell(PLATFORM_NAV, "Companies", ["Platform", "Companies", "Tamil Bytes"], p, PFOOT))

# 16-03 Accept invitation (corrects the 2026-12-08 activation flow)
def auth(cards, art_title, art_sub):
    return f'''<div class="auth"><div class="auth-art"><p class="cap">ACUBE HRMS</p><h1 class="display">{art_title}</h1><p class="desc">{art_sub}</p></div><div class="stack">{cards}</div></div>'''
c1 = f'''<div class="auth-card"><div><h1 class="display">Join Acubetech Solutions</h1><p class="desc">Invitation for <b>karthik.r@ats.example</b> · expires 10 Dec 2026, 14:00</p><p class="cap">Company name, email and expiry come from the invitation link (inspectInvitation); nothing is shown before the link is checked.</p></div>
{btn("Continue with Google", "lg block")}<div class="divider">or set a password</div>{field("New password", "••••••••••••••", "", "At least 12 characters, with 3 of: lowercase, uppercase, number, symbol. Not your email.")}
{field("Confirm password", "••••••••••••••")}{btn("Activate account", "pri lg block")}<p class="cap">The link works once. Activating signs you in.</p></div>'''
c2 = f'''<div class="auth-card"><div><h1 class="display">Set up two-step verification</h1><p class="desc">Your role needs it before you can use administrator, HR or payroll features.</p></div>
<div class="row"><div style="width:120px;height:120px;border:1px solid var(--ac-border);border-radius:var(--radius-lg);display:grid;place-items:center" class="muted">QR code</div><div class="stack" style="gap:6px"><span class="lbl">Or enter this key</span><span class="mono">JBSW Y3DP EHPK 3PXP</span></div></div>
{otp("6-digit code from your authenticator app", "419")}{btn("Verify and continue", "pri lg block")}</div>'''
c3 = f'''<div class="auth-card"><h1 class="display">Save your recovery codes</h1><p class="desc">Each code works once if you lose your authenticator. They are shown only now.</p>
<div class="card"><div class="card-b mono" style="display:grid;grid-template-columns:1fr 1fr;gap:6px">{"".join(f"<span>{c}</span>" for c in ["7f3a-91c2-4be0-1d55", "c08e-2a71-9f34-6b12", "e5d1-0c9a-37f8-a420", "19b6-f2e3-8c07-5d91", "a4c7-63e0-1f2b-9d38", "2e90-b5d4-7a16-c3f0"])}<span class="muted">+ 4 more</span></div></div>
{btn("I've saved them", "pri lg block")}<p class="cap">Illustrative codes.</p></div>'''
c4 = note("This invitation link can't be used", "It may have expired or already been used, or the company may be suspended. Ask your HR team to send a new invitation.", "err", "alert")
p = '<div class="states" style="padding:24px">' + state("Accept: password or Google", c1) + state("Privileged role: two-step enrolment", c2) + state("Recovery codes", c3) + state("Expired, used or invalid link", c4) + "</div>"
PAGES["16-03_accept-invitation-c1"] = ("Accept invitation", auth(p, "Welcome to ACUBE", "Accepting your invitation activates your account in one step."))

# 16-04 Password reset by emailed link (corrects the code-based reset in 16-02)
r1 = f'<div class="auth-card"><h1 class="display">Reset your password</h1><p class="desc">Enter your work email or employee ID.</p>{field("Email or employee ID", "ATS-000087")}{btn("Send reset link", "pri lg block")}<a href="#">Back to sign in</a></div>'
r2 = f'<div class="auth-card">{note("Check your email", "If an active account matches, we\'ve sent a link to its email address. The link works once.", "ok", "mail")}<a href="#">Back to sign in</a></div>'
r3 = f'<div class="auth-card"><h1 class="display">Choose a new password</h1>{field("New password", "••••••••••••••", "", "At least 12 characters, with 3 of: lowercase, uppercase, number, symbol. Not your email.")}{field("Confirm password", "••••••••••••••")}<p class="cap">You\'ll be signed out on every device.</p>{btn("Set password", "pri lg block")}</div>'
r4 = note("This reset link can't be used", "It may have expired or already been used. Request a new link.", "err", "alert")
r5 = f'<div class="auth-card">{note("Password changed", "Sign in with your new password.", "ok", "check")}{btn("Sign in", "pri lg block")}</div>'
p = '<div class="states" style="padding:24px">' + state("Request", r1) + state("Generic confirmation", r2) + state("Set password from the link", r3) + state("Expired or used link", r4) + state("Done", r5) + "</div>"
PAGES["16-04_password-reset-link-c1"] = ("Password reset by emailed link", auth(p, "Forgot your password?", "We email a single-use link. We never say whether an account exists."))

# 01-10 Recovery clearance (the recovered user)
EFOOT = ("Chennai HQ", "Anitha Joseph · Employee")
banner = note("Recovery protection is still on", "An administrator recovered your account. To finish, verify your email from this session. Until then the administrators who recovered it can't change your account.", "warn", "shield")
v1 = card("Verify your email", "Step 2 of 2 · from this signed-in session", f'<div class="form"><p class="fg2">We\'ll send a link to <b>anitha.j@ats.example</b>.</p><div class="row">{btn("Send verification link", "pri")}{btn("Cancel clearance", "ghost")}</div></div>')
v2 = card("Choose a new email address", "Your email was changed during recovery", f'<div class="form">{field("New email address", "anitha.joseph@ats.example", "", "It can\'t be an address set during recovery.")}<div class="row">{btn("Send verification link", "pri")}</div></div>')
v3 = card("Confirm it's you", "Opened from the verification link", f'<div class="form">{opt("Password", "Your current password", on=True)}{opt("Authenticator code", "A new 6-digit code")}{field("Password", "••••••••••••", auto="current-password")}{btn("Finish clearance", "pri")}</div>')
v0 = note("Clearance started", "You signed in with a sign-in method you had before the recovery, so a clearance attempt started. You and your company's administrators were told. If this wasn't you, contact an administrator.", "", "info")
v4 = note("Recovery protection cleared", "Your account is back to normal. The administrators were told.", "ok", "check")
v5 = note("This clearance attempt ended", "It expired, was cancelled, or something changed, such as a sign-out or a suspension. Sign in again to start a new one.", "", "clock")
v6 = note("Finish on the device where you signed in", "Verification only works from the session that started it.", "", "laptop")
v7 = note("Recovery protection can't be cleared with your current sign-in methods", "Clearing needs a password or Google link and an authenticator you had before the recovery. There is no expiry and no administrator override; your administrators can still help you in other ways.", "warn", "lock")
p = hcard("Good morning, Anitha", "Here's what needs you today.") + banner + '<div class="states">' + state("Step 1 complete: attempt started", v0) + state("Email unchanged: confirm current address", v1) + state("Email changed by recovery: new address", v2) + \
    state("Re-authenticate to finish", v3) + state("Cleared", v4) + state("Attempt ended", v5) + state("Wrong session", v6) + state("No original sign-in methods left", v7) + "</div>"
PAGES["01-10_recovery-clearance-c1"] = ("Recovery clearance", shell(TENANT_NAV[:1], "Home", ["Home"], p, EFOOT))

# 01-11 Security and sessions (self)
sess = tbox("", table(["Device", "Signed in", "Last active", ""], [
 (ent("WC", "Chrome on Windows", "This device", "c1"), "8 Dec 2026, 09:02", "Now", pill("Current", "ok")),
 (ent("SA", "Safari on iPhone", "Kept signed in", "c3"), "1 Dec 2026, 20:15", "7 Dec 2026, 21:40", btn("Sign out", "sm"))]), "<span>Signing out a session ends it at once</span>")
dev = tbox("", table(["Trusted device", "Trusted on", "Expires", ""], [(ent("WC", "Chrome on Windows", "Skips two-step on this device", "c1"), "1 Dec 2026", "31 Dec 2026", btn("Forget", "sm"))]))
left = f'''{card("Password", "Last changed 4 Nov 2026", f'<div class="row">{btn("Change password")}</div><p class="cap" style="margin-top:8px">Changing it signs out your other sessions.</p>')}
{card("Two-step verification", "Required for your role", kv([("Status", pill("On", "ok")), ("Authenticator", "Added 12 Nov 2026"), ("Recovery codes", "8 left")]) + f'<div class="row" style="margin-top:12px">{btn("Regenerate recovery codes")}{btn("Remove authenticator", "ghost")}</div>')}'''
right = f'<h2 class="h2">Signed-in sessions</h2>{sess}<h2 class="h2">Trusted devices</h2>{dev}' + state("Admin view of another person's sessions", note("Pending a contract operation", "Listing someone else's sessions needs an operation and permission the owner hasn't confirmed. Signing them out everywhere already exists.", "", "info"))
p = hcard("My profile", "Karthik Raman · HR executive · Chennai HQ", tabs=[("Overview", None, False), ("Bank & IDs", None, False), ("Security", None, True)]) + f'<div class="grid2"><div class="stack">{right}</div><div class="stack">{left}</div></div>'
PAGES["01-11_security-and-sessions-c1"] = ("My profile · security", shell(TENANT_NAV, "My profile", ["Workspace", "My profile", "Security"], p, ("Chennai HQ", "Karthik Raman · HR")))

# 15-03 Audit log (tenant)
au = tbox(toolbar(search("Search events"), btn("Actor", "", "filter"), btn("Action"), btn("Date"), '<span class="spacer"></span>', btn("Export", "", "download")), table(["Time", "Actor", "Action", "Target", "Request ID"], [
 ("8 Dec 2026, 10:12:04", ent("DN", "Divya Natarajan", "User"), "<span class=mono>user.role_granted</span>", "Karthik Raman · People manager", "<span class=mono>req_7Hk2p9</span>"),
 ("8 Dec 2026, 09:58:41", ent("—", "Unauthenticated", "No user, no address", "c4"), "<span class=mono>auth.sign_in_failed</span>", "An account in this company", "<span class=mono>req_7Hj0aa</span>"),
 ("7 Dec 2026, 18:20:13", ent("AP", "Arun Prakash", "User"), "Company suspension requested " + tag("name pending"), "Anitha Joseph", "<span class=mono>req_7Gz81Q</span>"),
 ("7 Dec 2026, 16:02:55", ent("SY", "System", "Database"), "<span class=mono>user.sessions_revoked</span>", "Sanjay Kumar", "—"),
 ("6 Dec 2026, 11:47:30", ent("DN", "Divya Natarajan", "User"), "<span class=mono>branch.created</span>", "Madurai (MDU)", "<span class=mono>req_7Fq3Ld</span>")], caption="Audit events", rowlink=True),
 "<span>Showing 1–5 of 1,284</span><span>Audit records can't be edited or deleted</span>")
ev = sheet("user.role_granted", "8 Dec 2026, 10:12:04 · database time", kv([("Actor", "Divya Natarajan (user)"), ("Target", "Karthik Raman"), ("Role", "People manager · version 2"), ("Branches", "Chennai HQ, Coimbatore"),
 ("Request ID", "<span class=mono>req_7Hk2p9</span>"), ("Address", "Recorded from the trusted proxy (Prompt 07)")]) + note("No secrets are recorded", "Tokens, passwords, codes and hashes never appear in audit details.", "", "lock"))
p = hcard("Audit log", "Every security and administrative change in Acubetech Solutions.", tabs=[("Events", None, True), ("Signed in now", None, False)]) + au + '<div class="states">' + state("Event detail", ev) + \
    state("Unauthenticated event", note("Unauthenticated actor", "Failed sign-ins are recorded without a user. No IP address is recorded until the trusted-proxy rules exist. Attempts on unknown accounts can't be recorded here because they belong to no company.", "", "info")) + \
    state("Loading", '<div class="card"><div class="card-b stack">' + "".join('<div class="skel"></div>' for _ in range(5)) + "</div></div>") + \
    state("Filtered, nothing found", '<div class="card"><div class="empty"><span class="ic">' + ic("search", 22) + '</span><b>No events match these filters</b>' + btn("Clear filters", "sm") + "</div></div>") + "</div>"
PAGES["15-03_audit-log-c1"] = ("Audit log", shell(TENANT_NAV, "Audit log", ["Governance", "Audit log"], p))

# 15-06 Platform audit log
pa = tbox(toolbar(search("Search platform events"), btn("Admin", "", "filter"), btn("Action"), btn("Date")), table(["Time", "Platform admin", "Action", "Company", "Outcome"], [
 ("8 Dec 2026, 11:03:10", ent("RS", "Ravi Shankar", "Platform admin"), "<span class=mono>platform.tenant_created</span>", "Tamil Bytes (TBX)", pill("Done", "ok")),
 ("7 Dec 2026, 19:02:44", ent("RS", "Ravi Shankar", "Platform admin"), "<span class=mono>platform.tenant_suspended</span>", "Tamil Bytes (TBX)", pill("Done", "ok")),
 ("7 Dec 2026, 19:01:58", ent("RS", "Ravi Shankar", "Platform admin"), "Suspension request actioned " + tag("name pending"), "Tamil Bytes (TBX)", pill("Done", "ok")),
 ("7 Dec 2026, 08:55:12", ent("—", "Unknown", "Failed sign-in", "c4"), "<span class=mono>platform.sign_in_failed</span>", "—", pill("Refused", "err"))]),
 "<span>Platform events never name a company's users</span>")
p = hcard("Platform audit log", "Actions taken by platform administrators.") + pa
PAGES["15-06_platform-audit-log-c1"] = ("Platform audit log", shell(PLATFORM_NAV, "Audit log", ["Platform", "Audit log"], p, PFOOT))

# 01-05 Notifications
items = "".join(f'''<div class="card-b row" style="border-top:1px solid var(--ac-border);align-items:flex-start;flex-wrap:nowrap{";background:var(--ac-selected)" if unread else ""}"><span class="avatar sm {c}">{ic(i, 14)}</span>
<div style="flex:1;min-width:0"><b>{t}</b><p class="cap">{s}</p></div><span class="cap">{w}</span>{"<span class=sr-only>Unread</span>" if unread else ""}</div>''' for i, c, t, s, w, unread in [
 ("shield", "c1", "A security change needs approval", "Grant Payroll to Karthik Raman", "10:12", True),
 ("shield", "c1", "A security request was decided", "Finance viewer for Meera Srinivasan was rejected", "Yesterday", True),
 ("alert", "c1", "A restricted security action was refused", "An attempt on a recovery-protected account", "6 Dec", True),
 ("bell", "c3", "Leave approved", "Your leave on 24 Dec was approved", "5 Dec", False)])
lst = f'<div class="tbox"><div class="tool">{btn("All", "sm pri")}{btn("Unread · 3", "sm ghost")}<span class="spacer"></span>{btn("Mark all read", "sm")}</div>{items}</div>'
prefs = card("Notification preferences", "Types come from the server; security types await approval", table(["Type", "In app", "Email"], [("Security alerts " + tag("Illustrative"), check(True), check(True)), ("Leave and approvals", check(True), check(False))]))
p = hcard("Notifications", "Updates that need you or concern you.") + f'<div class="grid2">{lst}<div class="stack">{prefs}' + \
    state("Empty", '<div class="card"><div class="empty"><span class="ic">' + ic("bell", 22) + '</span><b>No notifications yet</b><p class="cap">Approvals, decisions and security alerts appear here.</p></div></div>') + \
    state("Security titles", note("Illustrative titles", "Security notification types and titles are pending the owner's approval (Stage D proposal, section 3).", "", "info")) + "</div></div>"
PAGES["01-05_notifications-c1"] = ("Notifications", shell(TENANT_NAV, "Notifications", ["Workspace", "Notifications"], p))

SIZES = [("desktop", 1440, 2600), ("tablet", 768, 6000), ("mobile", 390, 12000)]


# ---------------------------------------------------------------- candidate r1 final refinement: added coverage
# 04-08 Role editor (existing roles only, D18; v16 11.12 B; D-2, D-3, D-8)
def codebox(on, label, dis=False, why=""):
    t = f' title="{why}"' if why else ""
    return f'<label class="cb"{t}><input type="checkbox"{" checked" if on else ""}{" disabled" if dis else ""} aria-label="{label}"><span class="sr-only">{label}</span></label>'
ed_rows = [
 ("<span class=mono>employees.directory.view</span>", "See the employee directory", codebox(True, "Use: employees.directory.view"), codebox(False, "May assign: employees.directory.view"), "", ""),
 ("<span class=mono>employees.records.view</span>", "View employee records", codebox(True, "Use: employees.records.view"), codebox(False, "May assign: employees.records.view"), tag("Sensitive", "sens"), ""),
 ("<span class=mono>employees.bank.view</span>", "View bank details", codebox(True, "Use: employees.bank.view"), codebox(False, "May assign: employees.bank.view"), tag("Sensitive", "sens"), pill("Added: use", "warn nodot")),
 ("<span class=mono>employees.invitations.create</span>", "Invite employees to sign in", codebox(True, "Use: employees.invitations.create"), codebox(False, "May assign: employees.invitations.create"), "", ""),
 ("<span class=mono>holidays.view</span>", "View holiday calendars", codebox(True, "Use: holidays.view"), codebox(False, "May assign: holidays.view"), "", pill("Removed: may assign", "nodot")),
 ("<span class=mono>projects.billing.view</span>", "View project billing", codebox(False, "Use: projects.billing.view", True, "You may not assign this code"), codebox(False, "May assign: projects.billing.view", True, "You may not assign this code"), tag("Sensitive", "sens"), '<span class="help">You may not assign it</span>'),
]
editor = f'''<div class="tbox"><div class="card-h"><div class="t"><h2 class="h2">HR · permissions</h2><p class="cap">Editing version 4. The request records this version; if the role changes first, it is refused.</p></div></div>
{table(["Permission code", "What it allows", "Use", "May assign", "Sensitivity", "Change"], ed_rows, caption="Permissions in the HR role")}
<div class="tfoot"><span>2 changes · 1 adds a sensitive use right</span><span>Codes come from the permission catalogue; new codes can't be typed in</span></div></div>'''
effect = card("Who this affects", "Effective permissions after approval, by holder and branch", table(["Holder", "Branches (from each grant)", "Gains", "Loses"], [
 (ent("KR", "Karthik Raman", "Active grant"), chip("Chennai HQ") + " " + chip("Coimbatore"), "<span class=mono>employees.bank.view</span> use", "<span class=mono>holidays.view</span> may assign"),
 (ent("PV", "Priya Venkatesh", "Active grant", "c3"), chip("Chennai HQ"), "<span class=mono>employees.bank.view</span> use", "<span class=mono>holidays.view</span> may assign"),
 (ent("SM", "Senthil Murugan", "Approved, waiting for invitation acceptance", "c4"), chip("Madurai"), "<span class=mono>employees.bank.view</span> use", "<span class=mono>holidays.view</span> may assign"),
], caption="Holders affected by the change") + note("Branch scope isn't part of a role", "Each grant carries its own branches. Editing a role changes what holders can do inside the branches they already have."))
ed_main = hcard("Edit permissions · HR", "Default role · 3 holders · version 4", btn("Cancel") + btn("Request approval", "pri"), tabs=UR_TABS(0)) + \
    gap("Candidate design. The contract has no role-editing operation and the catalogue has no role-editing permission code (Prompt 07, owner decision). Existing roles only; custom roles are a later decision (ADR-008, D18).") + \
    f'<div class="grid2 wide-r"><div class="stack">{note("Use and may assign are separate rights", "Use lets holders do the action. May assign lets holders give that code to others and never lets them use it.")}' + \
    note("This change needs a second approval", "It adds a sensitive use right. Another organization administrator must approve: not you, and not anyone who holds HR or has an approved HR grant waiting for acceptance. Until then every holder keeps version 4.", "warn", "alert") + f'</div><div class="stack">{editor}{effect}</div></div>'
r1 = '<div class="card"><div class="card-b">' + note("Change requested", "Request for HR version 4 → adds employees.bank.view (use), removes holidays.view (may assign). Holders keep version 4 until it's approved.", "ok", "check") + \
    kv([("Status", pill("Pending", "warn")), ("Requested by", "Divya Natarajan · 8 Dec 2026, 10:40"), ("Bound to", "HR version 4"), ("Can approve", "Meera Srinivasan (holds neither HR nor an approved HR grant)")]) + f'<div class="row">{btn("Cancel request")}</div></div></div>'
r2 = '<div class="card"><div class="card-b">' + note("Change approved and applied", "HR is now version 5. Holders got the new permissions at once. Other open requests bound to HR version 4 were invalidated.", "ok", "check") + \
    kv([("Status", pill("Approved", "ok")), ("Approved by", "Meera Srinivasan · 8 Dec 2026, 11:05"), ("Audit", "Recorded in the audit log")]) + "</div></div>"
r3 = '<div class="card"><div class="card-b">' + note("Code removed", "You removed holidays.view (may assign) only. Removing needs no second approval, so it applied at once as version 5. It still needed may assign for that code, and it would have been refused if no active administrator remained.", "ok", "check") + "</div></div>"
r4 = '<div class="card"><div class="card-b">' + note("Change rejected", "Meera Srinivasan rejected it: “Bank details stay with Payroll.” Nothing changed; HR stays at version 4.", "", "x") + "</div></div>"
r5 = note("This role changed while you were editing", "HR moved from version 4 to version 5 before approval, so your request was invalidated. Open the role again and re-apply your changes.", "err", "alert")
r6 = note("You can't edit a role you hold", "You hold HR. Ask another administrator to change it.", "", "lock")
r7 = note("You can't add codes you may not assign", "projects.billing.view isn't in your may-assign rights, so its boxes are off. A change that includes it is refused as a whole.", "err", "alert")
r8 = note("This change would leave no active administrator", "Removing users.manage from Org admin would leave the company without an active administrator. Nothing was saved.", "err", "alert")
r9 = note("No changes to save", "Change at least one box. Request approval stays off until then.", "", "info")
r11 = '<div class="card"><div class="card-b"><div class="row"><button class="btn sm" aria-describedby="tip1" disabled>Use</button><span class="tooltip" role="tooltip" id="tip1">You may not assign projects.billing.view</span></div><p class="cap">Tooltip specimen: popover tokens in both themes.</p></div></div>'
r10 = f'<div class="card"><div class="card-b">{note("You can't approve this change", "You hold HR, or an HR grant approved for you is waiting for acceptance. Another organization administrator must decide.", "", "lock")}<div class="row">{btn("Approve", "pri", attrs="disabled")}{btn("Reject", attrs="disabled")}</div></div></div>'
p = ed_main + '<h2 class="h2" style="margin-top:8px">States</h2><div class="states">' + state("Requested, pending approval", r1) + state("Approved and applied", r2) + state("Removal only: applied at once", r3) + \
    state("Rejected with reason", r4) + state("Refused: stale role version", r5) + state("Refused: role you hold (D-2)", r6) + state("Refused: code you may not assign (D-8)", r7) + \
    state("Refused: last administrator (D-3)", r8) + state("Validation: nothing changed", r9) + state("Approver excluded: holds the role", r10) + state("Tooltip on a disabled control", r11) + "</div>"
PAGES["04-08_role-editor-c1"] = ("Edit role permissions", shell(TENANT_NAV, "Users & roles", ["Administration", "Users & roles", "HR", "Edit permissions"], p))

# 04-09 Invitation administration (inviteEmployee; listUsers status=invited)
inv_rows = [
 (ent("SM", "Senthil Murugan", "senthil.m@ats.example", "c4"), chip("Madurai"), pill("Invited", "info"), "Divya Natarajan", btn("Re-send", "sm") + " " + btn("Revoke", "sm", attrs='disabled title="No contract operation yet"')),
 (ent("LK", "Lakshmi Krishnan", "lakshmi.krishnan@ats.example", "c3"), chip("Chennai HQ"), pill("Invited", "info"), "Arun Prakash", btn("Re-send", "sm") + " " + btn("Revoke", "sm", attrs='disabled title="No contract operation yet"')),
 (ent("JO", "Jo", "jo@ats.example", "c5"), chip("Coimbatore"), pill("Invited", "info"), "Divya Natarajan", btn("Re-send", "sm") + " " + btn("Revoke", "sm", attrs='disabled title="No contract operation yet"')),
]
inv_list = tbox(toolbar(search("Search invited people"), btn("Branch", "", "filter")), table(["Person", "Branch", "Status", "Invited by", ""], inv_rows, caption="People with an open invitation"),
    "<span>3 invited people</span><span>Listed from people with status Invited</span>")
inv_main = hcard("Users & roles", UR_DESC, tabs=[("Roles & permissions", None, False), ("People", None, True), ("Security requests", "3", False), ("Signed in now", None, False)]) + \
    gap("Candidate design. Sending and re-sending use inviteEmployee (employees.invitations.create, branch or all scope). Listing uses people with status Invited. Revoking an invitation has no contract operation or permission code yet (Prompt 07). The expiry is shown only from the server's answer; invitation_max_seconds is undecided.") + inv_list
i1 = sheet("Invite to sign in", "Senthil Murugan · Madurai · from the employee record", field("Work email", "senthil.m@ats.example", "dis", "Comes from the employee record. The employee needs a work email.") +
    note("What happens", "We create the sign-in account if needed and email a single-use link. The link is never shown here. Roles are granted separately; approved grants are checked again when the invitation is accepted."),
    f'<span class="help">Audited as user.invited</span>{btn("Cancel")}{btn("Send invitation", "pri")}')
i2 = '<div class="card"><div class="card-b">' + note("Invitation sent", "Senthil Murugan can activate the account until 13 Dec 2026, 13:30 (from the server).", "ok", "check") + "</div></div>"
i3 = dialog("Re-send the invitation?", '<p class="fg2">This revokes the earlier link and emails a new one to <b>senthil.m@ats.example</b>. The address can\'t be changed here.</p>', btn("Cancel") + btn("Re-send", "pri"))
i4 = note("No work email", "Add a work email to the employee record before inviting.", "err", "alert")
i5 = note("Already active", "Lakshmi Krishnan already activated an account, so there's nothing to send.", "", "info")
i6 = note("You can't re-send this invitation", "It's outside your branch scope, or Senthil has rights broader than yours.", "", "lock")
i7 = note("Too many requests", "Wait a moment and try again.", "warn", "clock")
i8 = '<div class="card"><div class="card-b">' + kv([("Accepted", "Senthil Murugan activated the account · 9 Dec 2026, 09:12"), ("Grants", "HR executive: active"), ("Payroll", "Was approved, then failed the acceptance check; a new pending request was created")]) + \
     note("Some grants were checked again", "At acceptance every grant is checked again. A sensitive grant that no longer passes becomes a new pending request; other failed grants are removed and the administrators are told.", "", "info") + "</div></div>"
i9 = note("The earlier link no longer works", "Links stop working when they expire, are used, are re-sent, or when the company is suspended. The person sees the expired-link message.", "", "clock")
i10 = note("Revoke without re-sending", "Not available yet: there is no contract operation or permission code. Until then, disable the account from the person's page if access must stop.", "", "info")
p = inv_main + '<div class="states">' + state("Send from the employee record", i1) + state("Sent: expiry from the server", i2) + state("Re-send: revokes the earlier link", i3) + \
    state("Refused: no work email", i4) + state("Already active", i5) + state("Refused: scope or dominance", i6) + state("Rate limited", i7) + \
    state("Accepted: grants checked again", i8) + state("Invalidated link", i9) + state("Revoke: pending decision", i10) + "</div>"
PAGES["04-09_invitation-administration-c1"] = ("Invitations", shell(TENANT_NAV, "Users & roles", ["Administration", "Users & roles", "Invitations"], p))

# 16-05 Platform administrator sign-in (platform* operations; D22 values approved 2026-12-07)
pa1 = f'''<div class="auth-card"><div><h1 class="display">Platform sign-in</h1><p class="desc">For ACUBE platform administrators only. Company users sign in on their own page.</p></div>
{field("Email", "ravi.shankar@acube.example", auto="username")}{field("Password", "••••••••••••", auto="current-password")}{btn("Sign in", "pri lg block")}<p class="cap">No Google sign-in, no "keep me signed in", no trusted devices.</p></div>'''
pa2 = f'''<div class="auth-card"><div><h1 class="display">Two-step verification</h1><p class="desc">Enter the 6-digit code from your authenticator app.</p></div>{otp("Authenticator code", "419")}
{btn("Verify", "pri lg block")}{btn("Use a recovery code instead", "ghost block")}<p class="cap">Until you verify, this session can only sign out.</p></div>'''
pa3 = f'''<div class="auth-card"><div><h1 class="display">Set up your authenticator</h1><p class="desc">Required before you can use the platform.</p></div>
{field("Enrolment code", "", "ph", "From the operator who created your account. Needed only for the first set-up.")}
<div class="row"><div style="width:120px;height:120px;border:1px solid var(--ac-border);border-radius:var(--radius-lg);display:grid;place-items:center" class="muted" role="img" aria-label="QR code for the authenticator app">QR code</div><div class="stack" style="gap:6px"><span class="lbl">Or enter this key</span><span class="mono">KRUG S4ZA NFXG 2YLB</span></div></div>
{otp("6-digit code from your authenticator app")}{btn("Confirm and continue", "pri lg block")}{gap("The design requires the enrolment code (v16 11.6); startPlatformTotpEnrolment doesn't accept it yet: contract gap.")}</div>'''
pa4 = note("Email or password is incorrect", "Check them and try again.", "err", "alert")
pa5 = note("Sign-in is locked for 15 minutes", "After 5 failed attempts in 15 minutes, sign-in pauses. Try again later.", "err", "lock")
pa6 = note("That code didn't work", "2 attempts left.", "err", "alert")
pa7 = note("Verification is locked for 15 minutes", "After 3 wrong codes, verification pauses. Sign out and try again later.", "err", "lock")
pa8 = note("You've been signed out", "Platform sessions end after 30 minutes without activity, and always after 12 hours. Sign in again.", "", "clock")
pa9 = note("Your session ended", "It was revoked, or your account was changed. Sign in again.", "", "clock")
pa10 = '<div class="card"><div class="card-b">' + kv([("Signed in as", "Ravi Shankar · ravi.shankar@acube.example"), ("Two-step", pill("Verified", "ok")), ("Idle limit", "Ends at 15:40 without activity"), ("Absolute limit", "Ends at 22:10")]) + \
       f'<div class="row">{btn("Regenerate recovery codes")}{btn("Sign out", "pri")}</div></div></div>'
p = '<div class="states" style="padding:24px">' + state("Sign in", pa1) + state("Two-step verification", pa2) + state("First set-up: authenticator enrolment", pa3) + \
    state("Failed: wrong email or password", pa4) + state("Failed: sign-in locked", pa5) + state("Failed: wrong code", pa6) + state("Failed: verification locked", pa7) + \
    state("Signed out: idle or absolute limit", pa8) + state("Session revoked", pa9) + state("Session security (after verification)", pa10) + "</div>"
PAGES["16-05_platform-sign-in-c1"] = ("Platform sign-in", auth(p, "ACUBE platform", "Platform administrators manage companies. They never see company data."))
pnav = card("Platform-only navigation", "What a verified platform administrator sees", '<p class="fg2">Overview · Companies · Audit log. Nothing else: no company employees, records, payroll or view-as.</p>')
p = hcard("Platform", "Signed in and verified.") + gap("Navigation stays platform-only. There is no tenant-data access and no view-as.") + pnav
PAGES["16-06_platform-session-c1"] = ("Platform · session", shell(PLATFORM_NAV, "Overview", ["Platform", "Overview"], p, PFOOT))

# 15-01 Settings: security settings only (BR-SEC-001, ADR-007 defaults; getOrganizationSettings / updateOrganizationSettings)
SET_NAV = '<nav class="setnav" aria-label="Settings sections"><a href="#" class="on" aria-current="page">Security</a></nav>'
def numf(label, value, unit, helptext=""):
    i = uid("f")
    return f'<div class="field"><label for="{i}">{label}</label><div class="row" style="gap:8px"><input class="input num" id="{i}" type="number" inputmode="numeric" value="{value}" aria-describedby="{i}u{f' {i}h' if helptext else ''}"><span class="help" id="{i}u">{unit}</span></div>{f"<span class=help id={i}h>{helptext}</span>" if helptext else ""}</div>'
sec_pw = card("Passwords", "Applies when a password is next set", numf("Minimum length", 12, "characters", "12 to 128. Passwords also need 3 of 4 character classes and can't be the email (fixed)."))
sec_lock = card("Sign-in lockout", "Counts failed attempts per email or employee ID", '<div class="grid3">' + numf("Failed attempts", 5, "attempts") + numf("Within", 15, "minutes") + numf("Lock for", 15, "minutes") + "</div>")
sec_otp = card("Two-step verification", "Required for org admin, HR and payroll (fixed policy)", '<div class="grid3">' + numf("Wrong codes allowed", 3, "codes") + numf("Lock for", 15, "minutes") + "</div>")
sec_sess = card("Sessions", "Applies to new sign-ins and sessions", '<div class="grid3">' + numf("Idle limit, privileged roles", 30, "minutes") + numf("Idle limit, other roles", 480, "minutes") + numf("Absolute limit", 12, "hours") +
    numf("Keep me signed in", 30, "days", "0 turns it off. Not offered to privileged roles.") + numf("Trusted devices", 30, "days", "0 turns it off. Not offered to privileged roles.") + "</div>")
s_main = hcard("Settings", "Security settings for Acubetech Solutions.", btn("Discard") + btn("Save changes", "pri")) + \
    gap("Candidate coverage of approved settings only: the BR-SEC-001 security settings in getOrganizationSettings and updateOrganizationSettings. Values shown are the approved defaults. Company profile, branding, formats, payroll, attendance, notifications and IP allow-list sections are not designed here: they have no approved rules or contract operations (IP allow-list, tenant branding, billing and Aadhaar are deferred). The minimums a company can't go below are pending.") + \
    f'<div class="settings">{SET_NAV}<div class="stack">{sec_pw}{sec_lock}{sec_otp}{sec_sess}<p class="cap">Last changed 5 Dec 2026, 05:30 · changes are audited as organization.settings_updated</p></div></div>'
st1 = '<div class="card"><div class="card-b">' + field("Minimum length", "8", "err", "Enter a number from 12 to 128.", "err", kind="number") + "</div></div>"
st2 = note("2 fields need attention", "Fix the highlighted fields, then save.", "err", "alert")
st3 = note("Settings saved", "They apply to new sign-ins and sessions.", "ok", "check")
st4 = note("Someone else changed these settings", "Divya Natarajan saved changes at 10:42. Reload to see them, then make your changes again.", "err", "alert")
st5 = '<div class="card"><div class="card-b">' + note("View only", "You can see these settings but not change them.", "", "lock") + field("Minimum length", "12", "dis", kind="number") + "</div></div>"
st6 = dialog("Leave without saving?", '<p class="fg2">Your changes to the security settings will be lost.</p>', btn("Stay") + btn("Leave", "danger"))
p = s_main + '<div class="states">' + state("Field error", st1) + state("Error summary on save", st2) + state("Saved", st3) + state("Refused: changed by someone else", st4) + \
    state("View only (organization.settings.view)", st5) + state("Leaving with unsaved changes", st6) + "</div>"
PAGES["15-01_settings-security-c1"] = ("Settings · security", shell(TENANT_NAV, "Settings", ["Administration", "Settings", "Security"], p))

def render(names):
    from PIL import Image
    for name in names:
        url = (HERE / f"{name}.html").as_uri()
        for size, w, h in SIZES:
            for theme in ("light", "dark"):
                target = url + ("#dark" if theme == "dark" else "")
                win = w
                if w < 500:  # headless Chrome will not lay out narrower than 500px: frame the page at its true width
                    host = HERE / "_host.html"
                    host.write_text(f'<!doctype html><body style="margin:0"><iframe src="{target}" style="width:{w}px;height:{h}px;border:0;display:block"></iframe></body>', encoding="utf-8")
                    target, win = host.as_uri(), 520
                out = SHOTS / size / theme / f"{name}.png"
                out.parent.mkdir(parents=True, exist_ok=True)
                tmp = HERE / "_tmp.png"
                subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
                                f"--window-size={win},{h}", "--virtual-time-budget=6000", f"--screenshot={tmp}",
                                target], check=True, capture_output=True)
                im = Image.open(tmp).convert("RGB").crop((0, 0, w, h))
                px = im.load(); bg = px[w - 1, h - 1]; y = h - 1
                while y > 200 and all(px[x, y] == bg for x in range(0, w, 7)):
                    y -= 1
                im.crop((0, 0, w, min(h, y + 24))).save(out, optimize=True)
                tmp.unlink()
        print("rendered", name)
    (HERE / "_host.html").unlink(missing_ok=True)

if __name__ == "__main__":
    for name, (title, inner) in PAGES.items():
        (HERE / f"{name}.html").write_text(document(title, inner), encoding="utf-8", newline="\n")
    print(len(PAGES), "pages written")
    if "--render" in sys.argv:
        render(list(PAGES))
