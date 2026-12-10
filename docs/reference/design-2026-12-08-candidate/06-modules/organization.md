# Organisation and branch management

**Who:** HR (edit), System admin (edit), IT admin (masters view). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/02-01_organisation-org-chart.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/02-02_organisation-branches.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/02-03_organisation-lists-help-desk-routing.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/02-04_companies-multi-company.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/02-05_companies-billing.png` — **deferred, unapproved** (candidate r1, X-24); kept in the import as an archive only
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/02-06_companies-branding.png` — **deferred, unapproved** (candidate r1, X-25); kept in the import as an archive only
- Candidate r1 additions: `02-07_platform-requests-c1.png`, `02-08_platform-company-security-c1.png` (see `security-and-access.md`)

## Tabs

1. **Org chart:** pan/zoom canvas.
   - Controls: zoom in/out/reset, d-pad, minimap. Drag to pan; Ctrl + wheel zooms.
   - Nodes show avatar, name, title and a team count; collapse/expand subtrees.
   - Clicking a node opens the employee preview sheet.
2. **Branches:** cards per branch with address, headcount, departments, branch head, PT state and LWF state.
3. **Departments:** table with head, headcount, open roles.
4. **Designations & grades:** grades G0–G6 with CTC bands (linked to Salary structures positions).
5. **Lists (masters):**
   - Value chips for employee statuses, separation types, banks, payment modes, visa types, countries, document categories, account types and relations.
   - Clicking a chip hides or shows it for new records (soft-disable, never delete). "+" adds a value.
   - **Help desk routing:** category → team email → handlers, editable in a drawer.

## Companies (system admin)

> **Candidate r1 corrections (X-23, X-24, X-25).** The platform administrator manages companies, never a company's data. "Super admin" is split into platform admin and org admin (X-14).

- Companies table (all, active, suspended) with company name, code, status and created date. *Plan, seats, billing state and the "trial" filter are removed: billing is deferred (X-24) and trial waits for BR-PLAT-001.*
- The company sheet has tabs **Overview · Settings · Security** (02-08). The Security tab holds suspend, reactivate and first-administrator invitation re-issue.
- Companies also has **Second-admin requests** and **Suspension requests** tabs (02-07). See `security-and-access.md` §6, §7, §13.
- **Billing (deferred, unapproved, X-24):** no screen, API dependency, rule or navigation item in the candidate. The 02-05 screenshots stay in the imported handoff as an archive and must not be built.
- **Branding (deferred, unapproved, X-25):** no tenant branding before sign-in. Tenant identity is never known or shown before authentication, so the sign-in page stays as approved (16-01) and nothing on it varies by company. The 02-06 screenshots stay in the import as an archive and must not be built.
- **"View as" is removed (X-23).** There is no support view, impersonation or tenant-data access from the platform (D2, PLAT-006). The platform overview shows platform-level aggregates only, which still need a contract operation.
