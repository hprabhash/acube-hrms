# Organisation and branch management

**Who:** HR (edit), System admin (edit), IT admin (masters view). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/02-01_organisation-org-chart.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/02-02_organisation-branches.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/02-03_organisation-lists-help-desk-routing.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/02-04_companies-multi-company.png`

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

A multi-company table: company, employee code prefix, city, branches, licences (bar, warns at ≥ 90%) and status (Active / Trial / Suspended). The sheet shows overview and default settings. Actions: Add licences, Suspend/Reactivate, Add company (drawer: name, prefix, licences, city, admin email, 30-day trial).

Rules: every record in the system carries `companyId`; branch scope comes from the sidebar footer context.
