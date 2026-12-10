"""Worst-case data page for 04-02 and 04-04 (break-ui review). Review aid only, not a screen: it is not in SCREENS.md.
Run: python stress.py  ->  zz-worst-case-04-02-04-04.html (states via #worst, #empty, #one; add &dark for the dark theme)."""
from build import *
LONG = "Aleksandra Wiśniewska-Kowalczyk"
TA = "சுப்பிரமணியன் வேங்கடராமன் கிருஷ்ணமூர்த்தி"
MAIL = "bartholomew.fitzgerald@northwind-industries-holdings.example.com"
ROLE = "Regional HR operations and compliance coordinator (South zone)"
BR = ["Chennai HQ", "Coimbatore", "Madurai", "Tiruchirappalli", "Salem", "Tirunelveli", "Vellore", "Erode", "Thoothukudi"]
chips = " ".join(chip(b) for b in BR)
eff = table(["Permission code", "Right", "Branch scope", "From"], [
 ("<span class=mono>employees.documents.manage</span> " + tag("Sensitive", "sens"), pill("Use", "pri nodot") + " " + pill("May assign", "info nodot"), chips, ROLE + ", Branch HR, Payroll"),
 ("<span class=mono>organization.structure.view</span>", pill("Use", "pri nodot"), chip("All branches"), "Employee"),
])
grants = table(["Role", "Branches", "Status", "Granted or requested", ""], [
 (ent("RH", ROLE, "Version 1,284 · sensitive"), chips, pill("Pending second approval", "warn"), "Requested by " + LONG + " · 7 Dec 2026", btn("View request", "sm")),
 (ent("JO", "HR", "Version 1"), chip("Madurai"), pill("Active", "ok"), "Granted by Jo · 1 Dec 2026", btn("Revoke", "sm")),
])
person = f'''<div class="tbox"><div class="card-h"><span class="avatar lg c3">சு</span><div class="t"><h2 class="h2">{TA} {pill("Active", "ok")} {pill("Recovery protected", "warn")}</h2><p class="cap">ATS-000087 · {MAIL} · {ROLE} · Tiruchirappalli</p></div>
<div class="actions" style="flex-basis:100%;justify-content:flex-start">{btn("Grant role", "sm pri", "plus")}{btn("Sign out everywhere", "sm")}{btn("Disable sign-in", "sm")}{btn("Recovery…", "sm")}</div></div>
<div class="card-b"><h3 class="h2">Effective permissions</h3></div>{eff}<div class="card-b" style="border-top:1px solid var(--ac-border)"><h3 class="h2">Grants</h3></div>{grants}</div>'''
req = table(["Request", "For", "Requested by", "Requested", "Status"], [
 (ent("RH", "Grant " + ROLE, "9 branches · version 1,284 · sensitive"), TA + " (" + MAIL + ")", LONG, "7 Dec 2026, 10:12", pill("Pending", "warn")),
 (ent("JO", "Grant HR", "Madurai · version 1"), "Jo", "Jo", "6 Dec 2026, 16:40", pill("Invalidated", "")),
])
reason = "Payroll access is not needed for this person's current responsibilities; the regional HR coordinator role already covers document checks for the South zone branches, and granting payroll as well would give access to bank details that the audit committee asked us to restrict to the payroll team only. " * 2
worst = hcard("Users & roles", UR_DESC, tabs=UR_TABS(2)) + tbox(toolbar(search("Search requests")), req, "<span>Showing 1–25 of 1,284</span><span>1,284 pending</span>") + person + \
  state("Reject reason at the 500-character limit", dialog("Reject this request?", field("Reason (required)", reason[:500]), btn("Cancel") + btn("Reject request", "danger")))
empty = hcard("Users & roles", UR_DESC, tabs=[("Roles & permissions", None, False), ("People", None, False), ("Security requests", None, True), ("Signed in now", None, False)]) + \
  '<div class="tbox"><div class="empty"><span class="ic">' + ic("check", 22) + '</span><b>No security requests</b><p class="cap">Requests that need a second administrator appear here.</p></div></div>'
one = hcard("Users & roles", UR_DESC, tabs=[("Roles & permissions", None, False), ("People", None, False), ("Security requests", "1", True), ("Signed in now", None, False)]) + \
  tbox("", table(["Request", "For", "Requested by", "Requested", "Status"], [(ent("JO", "Grant HR", "Madurai · version 1"), "Jo", "Jo", "6 Dec 2026", pill("Pending", "warn"))]), "<span>Showing 1 of 1 request</span><span>1 holder</span>")
body = f'<section id="s-worst">{worst}</section><section id="s-empty" hidden>{empty}</section><section id="s-one" hidden>{one}</section>'
js = '<script>const s=(location.hash.split("&")[0].slice(1)||"worst");document.querySelectorAll("section[id^=s-]").forEach(e=>e.hidden=e.id!=="s-"+s);if(location.hash.includes("dark"))document.documentElement.classList.add("dark")</script>'
html = document("Worst case · 04-02 and 04-04", shell(TENANT_NAV, "Users & roles", ["Administration", "Users & roles", "Worst case"], body) + js)
(HERE / "zz-worst-case-04-02-04-04.html").write_text(html, encoding="utf-8", newline="\n")
print("written")
