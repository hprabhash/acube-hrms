# Builds DEMO_ACCOUNTS.pdf at the project root from the demo seed's accounts (docs/demo/DEMO_GUIDE.md).
# Usage: python docs/demo/make_demo_accounts_pdf.py DEMO_ACCOUNTS.pdf   (needs reportlab)
import sys
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

out = sys.argv[1]
st = getSampleStyleSheet()
body = ParagraphStyle("b", parent=st["BodyText"], fontSize=9, leading=11.5, spaceAfter=2)
small = ParagraphStyle("s", parent=body, fontSize=8.5, leading=11)
cell = ParagraphStyle("c", parent=body, fontSize=8.3, leading=10.3, spaceAfter=0)
mono = ParagraphStyle("m", parent=cell, fontName="Courier", fontSize=7.8, leading=10)
h1, h2 = ParagraphStyle("t", parent=st["Title"], fontSize=17, spaceAfter=4), ParagraphStyle("h2", parent=st["Heading2"], fontSize=11.5, spaceBefore=6, spaceAfter=3)

def P(t, s=cell): return Paragraph(t, s)
def table(rows, widths):
    t = Table(rows, colWidths=widths, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1f3a68")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#c9ced6")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f3f5f8")]),
        ("TOPPADDING", (0, 0), (-1, -1), 2.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
    ]))
    return t
W = lambda *f: [x * mm for x in f]
hdr = lambda *c: [P(f"<b>{x}</b>", ParagraphStyle("h", parent=cell, textColor=colors.white)) for x in c]

accounts = [
 ("Asha A", "asha@tenant-a.example<br/>or ATS-000001", "Organisation admin, HR, payroll maker, appraisals. Also an employee who reports to Priya. Manages the Internal HR system project. <b>Start here.</b>"),
 ("Priya Venkatesh", "priya.venkatesh@acubetech.example", "HR manager and approver (bank and PAN changes, exits, documents, announcements, onboarding, policies). Line manager of Asha and Suresh."),
 ("Lakshmi Sundaram", "lakshmi.sundaram@acubetech.example", "Accountant: approves payroll runs (the checker) and handles the payroll help desk queue."),
 ("Suresh Babu", "suresh.babu@acubetech.example", "IT support: IT and facilities help desk, onboarding IT items, exit IT clearance."),
 ("Arjun Subramanian", "arjun.subramanian@acubetech.example", "Employee (Engineering)."),
 ("Meena Krishnan", "meena.krishnan@acubetech.example", "Employee (QA, Coimbatore). Her resignation is pending."),
 ("Farhan Ahmed", "farhan.ahmed@acubetech.example", "Employee on probation. His resignation has been accepted."),
 ("Company owner", "owner@tenant-a.example", "The real Organisation admin role. Asks for two-step verification first."),
 ("Kavitha Rao", "kavitha.rao@acubetech.example", "Second organisation admin. Approves or rejects the pending security request. Authenticator key: <font name='Courier'>GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ</font>"),
 ("Bala B", "bala@tenant-b.example", "A different company. Use it to confirm no Acubetech data is visible."),
]
platform = [
 ("Ravi Menon", "ravi@platform.example", "Has an authenticator: add key <font name='Courier'>KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU</font> to any authenticator app and enter its 6-digit code."),
 ("Nila Iyer", "nila@platform.example", "No authenticator yet: enrol with the one-time code <font name='Courier'>e10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10c</font>."),
]

s = [Paragraph("ACUBE HRMS: demo sign-in details", h1),
     P("Local demo only. These are synthetic accounts that exist only in the demo database "
       "created by <b>pnpm demo</b>. They are not compiled into the real API and never reach a real deployment.", body),
     Spacer(1, 4),
     table([hdr("Every account", "Value"),
            [P("Password (same for all accounts, every time)"), P("<b>Correct-Horse-Battery-9</b>", mono)],
            [P("Start the demo"), P("pnpm demo   (in the project root)", mono)],
            [P("Open"), P("http://localhost:3000", mono)],
            [P("Platform admin sign-in"), P("http://localhost:3000/platform/sign-in", mono)]], W(62, 112)),
     Paragraph("Company accounts (Acubetech demo company)", h2),
     table([hdr("Person", "Sign in with", "Role in the demo")] + [[P(a), P(b, mono), P(c)] for a, b, c in accounts], W(28, 70, 76)),
     Paragraph("Platform administration (separate sign-in page)", h2),
     table([hdr("Person", "Sign in with", "Two-step")] + [[P(a), P(b, mono), P(c)] for a, b, c in platform], W(30, 50, 94)),
     Paragraph("Good to know", h2),
     P("&bull; <b>Sign-in limit:</b> 10 sign-ins per account in 15 minutes. The demo's own start-up uses up to 7 for Asha and Priya, "
       "so if a sign-in says \"too many attempts\" right after start-up, wait 15 minutes or use another account.", body),
     P("&bull; Use a private or incognito window to be signed in as two people at once (for example Asha and Priya for an approval).", body),
     P("&bull; Every <b>pnpm demo</b> starts from a fresh database, so these details never change, and anything you did in the last demo is reset.", body),
     P("&bull; If your browser offers a saved login for another site, clear the email field first: autofill can replace the address.", body),
     P("&bull; The full walkthrough is <font name='Courier'>docs/demo/DEMO_GUIDE.md</font>.", body),

     P("Source of truth: apps/api/internal/apitest (the demo seed) and docs/demo/DEMO_GUIDE.md. Generated 25 December 2026.", small)]
SimpleDocTemplate(out, pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=12*mm, bottomMargin=10*mm,
                  title="ACUBE HRMS demo sign-in details", author="ACUBE HRMS").build(s)
print("written", out)
