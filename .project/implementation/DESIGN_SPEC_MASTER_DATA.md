# Master data, designations and grades: design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/Organisation.dc.html`, 2,556 lines), which stays the visual source of truth; re-read the anchors below before building each region. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv` L13): row 02-03 "Organisation · lists & help-desk routing", state `{"tab": "lists"}`, route `/org`, primary role hr, roles "HR, Super admin", notes `06-modules/organization.md`. The "Designations & grades" tab (`tab` = `grade`) has no mapping row of its own; rows 02-01 (org chart) and 02-02 (branches) share the route. Candidate notes `organization.md` L3 ("HR (edit), System admin (edit), IT admin (masters view)"), L20 ("grades G0–G6 with CTC bands (linked to Salary structures positions)"), L21-24 (value chips for nine lists; "Help desk routing: category → team email → handlers, editable in a drawer"). One file: `shared:["hr","admin","superadmin"]`, default role hr (L2433). All three roles see the same tabs, actions and forms.

PRD: ORG-005 "Departments, designations and grades" (Must, MVP, Proposed, L162: "The design's grades G0 to G6 with CTC bands are examples, not approved values."); ORG-006 "Master lists" (Should, MVP, Proposed, L163: "Values are hidden for new records, never deleted. Help desk routing maps categories to team emails and handlers."). Help desk itself is HELP-001 (Could, Post-MVP, L399) with BR-HELP-001 open, default in use (`BUSINESS_RULE_DECISIONS.md` L64).

Already built (IMP-059, `IMPLEMENTATION_DECISIONS.md` L1050-1061): the Org chart, Branches and Departments tabs and a designations list. They are mentioned below only where they meet this extract. Every list value, grade, band, CTC figure, count, email address and name in the design is illustrative, not approved: no business rule fixes the list contents, the grades or the bands (grades wait for BR-PAY-002, `openapi/src/paths/organization.yaml` L280). A build takes them from data or from configurable, versioned provisional defaults with their source, and labels sample data (X-32). See "Illustrative constants".

## Anchors

- Page `.ac-page` L1002; support-view banner L1003; header L1005-1016 (title L1007, subtitle L1008, actions L1010-1015); tabs `.ac-tabs` L1017-1019. Org chart pane from L1021; kit table section for Departments and Grades (`isTbl`) from L1104.
- Master data pane (`isLists`) L1402-1520: inline CSS for the side list `.slib` L1403-1429; side list `nav.slib` L1430-1481; list card `section.md-card` L1482-1519 (head L1483-1487, add row L1489-1492, values table L1493-1507, foot note L1508, routing table L1510-1516, routing foot L1517).
- CSS: `.md-*` L560-581 (value row grid L562, hidden value L569, "New"/"Default" tags L570-572, icon buttons L574-577, foot L578, routing row grid L579); media queries L162, L204, L310, L326, L341, L364, L385-386; reduced motion L235.
- Script: `NAVSETS` L1899-1930 (hr "Organisation › Branches & departments" L1913; admin "Masters › Organisation" L1923; superadmin "Masters › Organisation" L1928); `toastRun` L2131; `flash` L2144; `drawerVals` L2319-2349 (required message L2325, modal when ≤ 4 fields L2340, width 480px modal / 520px drawer L2345); `tabsOf` L2420-2428 (360 ms tab loading).
- `class Component` L2430-2552: role and crumbs L2433; tab list L2435-2436; lists `LS` L2437-2445; routing `RT` L2446; side groups `GRP` L2448; `itemsOf` L2450; `usedBy` L2451; side list `v.sl` L2452-2454; list card `v.md` L2455-2465 (`addVal` L2456); routing rows L2466-2467; header action L2509-2510; departments L2518-2524; grades `G` L2526-2531; drawers L2533-2549 (branch L2534-2538, `item` L2539-2540, `rename` L2541-2542, `route` L2543-2544, `dept` L2545-2546, `grade` L2547-2548).

## Shared frame

- Header: h1 "Organisation" (24/32, 600, L1007); subtitle "Branches, departments, designations and grades. Branch settings drive holidays, Professional Tax and geofencing." (L1008).
- Breadcrumbs: "Organisation › Branches & departments" for every role and every tab (L2433).
- Tabs (L2435), each with icon and count chip: "Org chart" (no count), "Branches" (3), "Departments" (9), "Designations & grades" (8), "Master data" (10). Default tab "Org chart". Counts are hard-coded.
- One primary header action (plus icon, L2509-2510), label by tab: Master data → "Add value" (focuses the add input `.md-add input`; no drawer) or, when "Help desk routing" is the selected list, "Add category" (opens the routing drawer); Org chart and Branches → "Add branch"; Departments → "Add department"; Designations & grades → "Add grade".
- Support view (superadmin, other tenant): banner "Support view · {company}" / "You're seeing this company's data as Super admin. Every action is recorded in their audit log." with "Exit support view" (L1003).
- Built tabs, briefly: Org chart (pannable tree, L1021 onwards, data L2468-2508); Branches (three cards with state, head, shift, geofence radius, Professional Tax; drawer "Branch" with radius check "Use a radius between 50 and 500 m.", L2534-2538); Departments (table with Department, Head, Group, Headcount, Open roles; drawer "Department" with "Department name", "Head", "Group", L2518-2524, L2545-2546).

## Master data tab (L1402-1520, L2437-2467)

Two panes side by side: a side list of lists (left) and the selected list's card (right). Selected list is remembered in state `mdCur`, default "Employee statuses".

### Side list (L1430-1481, L2452-2454)

- `nav` labelled "Master data"; title "Master data", sub "Values used in forms", count chip "10" (fixed); search input, placeholder "Search lists" (filters list names); "Collapse all"/"Expand all" button (shown when not searching); empty text "Nothing matches “{query}”.".
- Four collapsible groups, each with an icon tile and a count of lists; each item shows the list name and a description "{n} values" plus " · {n} hidden" when any are hidden, or "{n} categories" for routing. The current item is highlighted (primary-soft, 2px primary bar).

| Group (tone) | Lists, in order |
|---|---|
| People & HR (info) | Employee statuses, Separation types, Family relations, Document categories |
| Payroll & banking (ok) | Banks, Bank account types, Payment modes |
| Travel & immigration (warn) | Visa types, Countries |
| Help desk (neutral) | Help desk routing |

### Lists and sample values (L2437-2445)

| Key | List name (verbatim) | Sub-text (verbatim) | Sample values, in order | Count |
|---|---|---|---|---|
| st | Employee statuses | "Shown on profiles and used in filters" | Probation, Confirmed, Contract, Intern, On notice, Relieved, Absconding | 7 |
| sep | Separation types | "Picked when an exit is recorded" | Resignation, Termination, Retirement, End of contract, Absconding, Medical, Death | 7 |
| bank | Banks | "For salary accounts and the bank file" | HDFC Bank, ICICI Bank, State Bank of India, Axis Bank, Kotak Mahindra Bank, Indian Bank, Canara Bank | 7 |
| pm | Payment modes | "How salary and settlements are paid" | Bank transfer, Cheque, Cash | 3 |
| visa | Visa types | "Used on the passport & visa section" | B1/B2 business, H-1B, L-1, UK Standard visitor, UK Skilled worker, Schengen Type C, Dubai employment | 7 |
| cty | Countries | "For passports, visas and client locations" | India, United States, United Kingdom, Germany, UAE, Singapore, Australia | 7 |
| doc | Document categories | "Folders on each employee's Documents tab" | Identity, Education, Previous employment, Offer & contracts, Payroll, Letters | 6 |
| acct | Bank account types | "Shown when people add a bank account" | Savings, Current, Salary | 3 |
| rel | Family relations | "For family members and nominees" | Spouse, Child, Father, Mother, Sibling, Other | 6 |
| route | Help desk routing | "Which team gets each kind of ticket" | (routing table below) | 4 categories |

### List card (L1482-1509, L2455-2465)

- Head: 38px icon tile, h2 = list name, sub-text; stat pills "{n} active" (success) and, when any, "{n} hidden" (neutral).
- Add row (`.md-add`): text input (visually hidden label "New value"; placeholder "Add to {list name, lower case}…"), primary button "Add value" (disabled and 50% opacity while the input is blank). Enter also adds.
- Values table (`role="table"`, label "{list} values"), columns (grid `22px minmax(0,1fr) 120px 130px 74px`, L562): drag grip (aria-hidden, no reorder logic), "Value", "Used by" (right-aligned), "Status", actions (no header).
  - Value: name; tag "New" (info) for values added in this session; tag "Default" on the first value when it is active. No way to choose the default is drawn.
  - Used by: "{n} records" / "1 record" (Indian grouping) or "Not used". The counts are computed from a hash of the value (`usedBy`, L2451); new values are "Not used".
  - Status: switch (`role="switch"`, aria "{value} active") with text "Active" (success) or "Hidden" (muted); a hidden value's name is struck through and muted (L569).
  - Actions: "Rename" (pencil, aria "Rename {value}") and "Delete" (bin, aria "Delete {value}"), disabled when the value is in use, with tooltip "In use · hide it instead" (else "Delete").
- Foot note (L1508): "Hidden values stay on existing records but can't be picked for new ones. Values in use can't be deleted, only hidden."
- Toasts (flash, title / description):
  - add: "{value} added" / "Available in {list, lower case} right away."
  - duplicate (case-insensitive match among current values): "{value} is already in the list" / "Values must be unique." Nothing is added.
  - hide: "{value} hidden" / "Existing records keep it; new ones can't use it."
  - show: "{value} is active again" / "People can pick it again."
  - delete (unused only): "{value} deleted" / "Removed from {list, lower case}."

### Rename value (modal, L2541-2542)

- Title "Rename value"; sub "In {list}. Existing records update too."; one field "Value" * (prefilled); save "Rename".
- Validation after a save attempt only: "Value is required." No uniqueness check on rename.
- Toast: loading "Renaming…" (600 ms), success "Renamed to {value}".

### Help desk routing (L1510-1517, L2446, L2466-2467)

- Table (label "Help desk routing"), columns (grid `minmax(160px,1fr) minmax(200px,1.2fr) minmax(200px,1.4fr) 44px`, L579): "Category" (28px initials tile, tone cycling info/ok/warn/neutral, then the name), "Team email" (monospace), "Handled by", edit button (aria "Edit {category}").

| Category | Team email | Handled by |
|---|---|---|
| IT & hardware | it.support@acubetechnologies.in | Suresh Babu, Karthik M (IT) |
| HR & policies | hr.desk@acubetechnologies.in | Priya Venkatesh, Divya R (HR) |
| Payroll & tax | payroll@acubetechnologies.in | Lakshmi Sundaram, Arvind P (Payroll) |
| Facilities & travel | admin@acubetechnologies.in | Ganesh K (Admin), travel desk |

- Foot: "New tickets are emailed to the team and assigned in turn." with ghost button "Add category". No hide, delete or reorder for categories.
- Drawer "route" (3 fields → 480px modal): title "Help desk category"; sub "New tickets in this category are emailed to the team and assigned in turn"; fields "Category" *, "Team email" * (type email), "People who handle these tickets" * (hint "Separate names with commas"); save "Save category". Validation: "{Label} is required." only (no email format, no person picker). Toast: loading "Saving routing…", success "{category} routing saved" / "New tickets go to {email}." The saved values are not written back to the table.

### Unused drawer

`item` ("Add a value" / "Available in forms right away", fields "List" *, "Value" *, save "Add", toast "Adding…" → "{value} added to {list}", L2539-2540) is defined but never opened.

## Designations & grades tab (L2525-2531, L2547-2548)

- Kit table (label "Grades", min width 960px, search placeholder "Search grades or designations", no filters, not selectable).
- Columns:

| Column | Width | Cell |
|---|---|---|
| Grade | `minmax(190px,1.3fr)` | entity: monospace code tile, band name, sub "Level {n} of 8"; tile tone neutral (G1-G2), info (G3-G4), ok (G5-G6), warn (G7-G8) |
| Designations | `minmax(260px,2.2fr)` | first designation, the rest as sub-line |
| CTC band (annual) | `minmax(170px,1.2fr)` | meter at upper bound ÷ ₹60 L, label = band text |
| People | `minmax(150px,1fr)` | meter at people ÷ 52, label "{n} people", sub "{n ÷ 214}%" |
| (none) | 70px | "Edit" (aria "Edit {code}") opens the grade drawer |

- Rows (L2526-2527):

| Grade | Band name | Designations | CTC band (annual) | People |
|---|---|---|---|---|
| G1 | Associate | Associate Software Engineer, QA Associate | ₹3.6 – 6 L | 18 |
| G2 | Engineer I | Software Engineer, QA Engineer | ₹6 – 10 L | 46 |
| G3 | Engineer II | Software Engineer II, Product Designer | ₹10 – 15 L | 52 |
| G4 | Senior | Senior Software Engineer, Senior QA Engineer | ₹15 – 24 L | 44 |
| G5 | Lead | Tech Lead, Account Manager | ₹22 – 32 L | 22 |
| G6 | Manager | Engineering Manager, HR Business Partner | ₹28 – 42 L | 16 |
| G7 | Senior manager | Delivery Manager, Payroll Lead | ₹38 – 55 L | 9 |
| G8 | Head | Head of IT & Platform | ₹50 L + | 7 |

- No separate designations table: designations appear only as text inside a grade row.
- Drawer "Grade" (4 fields → 480px modal; title "Grade", no sub): "Grade code" * (half width, placeholder "G9"), "Band name" * (half), "CTC from" (number, suffix "₹", half), "CTC to" (number, suffix "₹", half); save "Save grade". Edit prefills code and band name only (the band text is passed as `ctc`, which no field reads). Validation: "Grade code is required.", "Band name is required."; no check that "CTC from" ≤ "CTC to", no unique code. Toast: loading "Saving grade…", success "Grade {code} saved". Nothing changes in the table.
- No designation drawer, no way to assign a designation to a grade, no deactivate or hide for a grade, and no link to Salary structures is drawn.

## Lifecycle and rules applied by the script

- List value: Active ↔ Hidden (switch); Hidden keeps existing records and blocks new picks. Delete only when "Not used"; values in use can only be hidden. Rename changes the value on existing records ("Existing records update too."). Added values are unique within the list, ignoring case. No ordering, default selection, translation or audit trail is shown.
- Routing category: create or edit only; no deactivate.
- Grade: create or edit only; no deactivate, no versioning or effective date.
- All changes are local state; nothing persists across reload.

## Responsive behaviour

- Master data pane: flex row with wrap and 20px gap (L1402); side list `flex:1 1 300px`, max 340px, sticky at top 84px with max height `calc(100vh - 108px)` and its own scroll (L1404-1405); card `flex:999 1 600px`, so the card drops below the side list when the row cannot fit both. No media query changes the value row grid (fixed 120/130/74px columns) or the routing grid (minimum ≈ 604px plus gaps); narrow screens are not specially drawn.
- Grades table keeps its 960px minimum and scrolls sideways; card view follows the kit (L385-386 at ≤1100px and ≤640px).
- ≤900px: app shell stacks, tabs stick at 68px (L204, L364). ≤720px: toolbar search full width (L162). Reduced motion turns animations off (L235).

## Illustrative constants (not approved)

- All list values and counts in the lists table above; side count "10"; tab counts 3, 9, 8, 10.
- "Used by" counts: hash-derived from bases st 228, sep 46, bank 228, pm 228, visa 18, cty 40, doc 228, acct 228, rel 180 (L2451).
- Grades G1-G8, band names, designations, CTC bands (₹3.6 L to "₹50 L +", meter scale ₹60 L) and people counts (total 214); "Level n of 8".
- Routing categories, team emails on `acubetechnologies.in`, handler names.
- People: Suresh Babu, Karthik M, Priya Venkatesh, Divya R, Lakshmi Sundaram, Arvind P, Ganesh K: fictional sample data.

## Inconsistencies and open questions

- Roles: the file is shared with hr, admin and superadmin with identical edit actions. `docs/product/ROLE_PERMISSION_MATRIX.md` L79 ("Organization: branches, departments, grades, lists") gives employee "V (directory data)", hr "V C E a", payroll "V", it_admin "V", org_admin "V", people and project managers nothing. The design lets it_admin ("admin", nav "Masters › Organisation", L1923) edit lists and grades, and lets the platform role edit tenant master data; the candidate says "IT admin (masters view)" (`organization.md` L3) and "System admin (edit)". Payroll and org_admin have no access in the design, though payroll owns banks, payment modes and the bank file, and help-desk routing touches queue configuration (BR-HELP-001 defaults: IT admins handle IT and Facilities). Contract permissions `organization.structure.view/manage` (`openapi/src/openapi.yaml` L598-609) say "branches, departments and designations" while their matrix text includes grades and lists.
- Delete versus "never deleted": PRD ORG-006 says values are "hidden for new records, never deleted"; the design deletes unused values (and some seeded values compute to "Not used", e.g. small visa counts). IMP-059 revokes DELETE on departments and designations (`IMPLEMENTATION_DECISIONS.md` L1053). Owner decision needed, or follow the PRD.
- Rename rewrites history: "Existing records update too." conflicts with keeping what a record said at the time (separation type on a closed exit, document category on a stored file). Not specified whether values carry a stable key separate from the label.
- Grades: PRD and candidate say G0 to G6; the design draws G1 to G8. The candidate links grades to Salary structures positions; the design draws no link, and the CTC band is a meter with no currency or period setting beyond "(annual)". Bands overlap (G4 ₹15-24 L vs G5 ₹22-32 L; G6/G7; G7/G8). Whether a CTC outside the band is blocked, warned or allowed is not specified (BR-PAY-002 open). Designations are text inside grades with no many-to-one rule (can one designation sit in two grades?); "Software Engineer" (G2) and "Software Engineer II" (G3) differ only by suffix.
- Counts: grades and departments sum to 214 people while the org chart root says "228 people" and list bases use 228.
- Employee statuses: the design's seven (Probation, Confirmed, Contract, Intern, On notice, Relieved, Absconding) mix lifecycle state with worker type; the database has four fixed states (`db/migrations/00005_people.sql` L20: probation, active, on_notice, exited) that drive behaviour. Whether this list is editable labels over fixed states, a separate employment-type list, or both, is open.
- Separation types: seven here, six in the Exits filter (`DESIGN_SPEC_EXITS.md`); the database fixes seven (`00055_exits.sql` L147). An editable list conflicts with a CHECK enum that drives the exit flow.
- Document categories: six "folders" here (Identity, Education, …) versus ten fixed document types in the database (`00056_uploads.sql` L53-54: offer_letter … other) and free sample names on the Profile Documents tab (`DESIGN_SPEC_DOCUMENTS.md`); "Folders on each employee's Documents tab" implies grouping that the Documents tab does not draw.
- Help desk routing: categories "IT & hardware", "HR & policies", "Payroll & tax", "Facilities & travel" differ from the ticket categories IT, HR, Payroll, Facilities (`DESIGN_SPEC_TICKETS.md` L97-98, L127); "emailed to the team and assigned in turn" (round robin) conflicts with the built self-assignment queues and permission-based handlers (`00053_helpdesk.sql` L8-13, L178); handlers are free-text names, not users; a new category has no queue permission. BR-HELP-001 covers categories and handlers by default; the team email and round-robin are not in it.
- Banks and account types: the bank account table stores IFSC only, no bank name or account type (`00005_people.sql` L68-82); whether the bank is derived from IFSC or picked from this list is open. "Payment modes" includes "Cash", while Profile says cheque or cash only with HR approval for full and final settlement (`DESIGN_SPEC_EXITS.md`).
- Visa types, countries and family relations feed Profile sections (passport and visa, family and nominees) that have no tables yet.
- Default: the first active value is tagged "Default" with no control to change it, and the drag grip implies reordering with no behaviour.
- Validation gaps: rename has no uniqueness check; routing email has no format check; grade has no from ≤ to check or unique code; no maximum length on any value.
- Audit: none of the list, routing or grade changes shows an audit entry, though the matrix suffix "a" (all records) and principle of audited configuration changes apply.
- Breadcrumb stays "Branches & departments" on every tab; tab counts are fixed.

## Build notes

Existing API and tables:
- Designations: `listDesignations`, `createDesignation`, `updateDesignation` (`openapi/src/paths/organization.yaml` L368-459; names unique ignoring case; "Deactivating keeps history"); table `designations` (id, name, status active/inactive, `db/migrations/00003_organization.sql` L37-48). Departments: `listDepartments`, `createDepartment`, `updateDepartment` (L277-366); table `departments` (name, parent, status; L20-35; no head or group column). Permissions `organization.structure.view` / `.manage`, scope all (`organization.yaml` L68-75). Writes need the permission in the database and DELETE is revoked (`00017_structure_write_policies.sql` L1-39; IMP-059). Positions reference designations (`00005_people.sql` L39-64).
- Values held as fixed CHECK lists, not editable: employee status (`00005_people.sql` L20), separation type (`00055_exits.sql` L147), document type (`00056_uploads.sql` L53-54), help-desk category (`00053_helpdesk.sql` L178, with handler permissions `helpdesk.{category}.handle`, L149-157). Help-desk settings API covers SLA targets, reopen window and due-soon threshold only (`openapi/src/paths/helpdesk.yaml` L486-523).
- KL-72 (`KNOWN_LIMITATIONS.md` L79) already records that the Lists tab and help-desk routing are not in the contract.

New API and tables needed:
- Grades: a `grades` table (code, band name, CTC from/to, status, tenant), a designation-to-grade link (column on `designations` or a join table), and list/create/update operations; none exist (grep finds no "grade" in `db/migrations`; `organization.yaml` L280 "Grades wait for BR-PAY-002").
- Master lists: a tenant lookup-value store (list key, stable value key, label, active flag, order, default) with list/add/rename/hide operations and audit events, plus a usage count per value ("Used by") and a rule for delete versus hide. Lists that today are CHECK enums (statuses, separation types, document types, help-desk categories) need a decision whether they become editable labels over fixed codes or truly configurable values; the latter means migrating those CHECKs and the code that branches on them.
- Banks, account types, payment modes, visa types, countries and relations have no tables or columns to reference yet (no matches in `db/migrations`); they arrive with the bank, passport/visa, family and settlement features.
- Help-desk routing: team email and handler list per category have no storage or API; round-robin assignment and team emails need new tables, a notification path (email adapter not built, KL-28) and a reconciliation with the permission-based queues.
