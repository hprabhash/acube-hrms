# Profile changes (self-service edits and change requests): design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/`), which stays the visual source of truth; re-read the anchors below before building each region. Main file: `Profile.dc.html` (2,722 lines). Also searched: `Approvals.dc.html` (1,731 lines) and `Employees.dc.html` (2,278 lines), which draw no profile-change approval, plus the related cues in `HRDashboard.dc.html`, `Audit.dc.html` and `SuperAdmin.dc.html`. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv`): L3 row 01-02 "My profile · Overview" (`/profile`, primary role employee, roles "All roles (own); HR/admin (others)", notes `06-modules/employee-portal.md`); L4 row 01-03 "My profile · Bank & IDs" (tab `bank`, roles "All roles"); L26 row 05-01 "Approvals inbox" (`/team/approvals`, people_manager / project_manager, "Managers, HR", notes `06-modules/approvals.md`); L17 row 03-01 "HR dashboard" (`/hr`); L18-19 rows 03-02/03-03 "Employee directory" (`/hr/employees`, "HR, Super admin"); L70 row 15-03 "Audit log & sessions" (revised 15-03-c1). No mapping row exists for a change request or its review. Candidate notes: `employee-portal.md` L34 (header actions: employee **Request a change**; HR **Initiate exit** + **Edit profile**; others **Message**), L41 (About "Request a change"), L49 (Bank & IDs: Aadhaar waits for BR-DATA-002, reveal needs a server-side audited operation, passport and visa have no contract operation), L55 ("Each section has an Edit drawer (own data) or is read-only. HR-owned fields show "Ask HR to change". Changes to bank details and IDs require approval and are audit-logged."). `approvals.md` has no profile, bank or identity change type.

Roles: `Profile.dc.html` is shared with `["employee","manager","hr","payroll","admin","superadmin"]`, default employee, crumbs "People › Divya Natarajan" (L2594). Flags (L2595): `isHR` = hr or superadmin; `self_` = employee; `canSee` (Bank & IDs tab) = HR, payroll or employee. The design treats "employee" as "viewing my own profile" and every other role as "viewing Divya's profile"; it has no case of a manager or HR person viewing their own profile.

PRD: HR-008 "Self-service profile edits. Employees edit their own non-HR-owned profile sections. HR-owned fields show 'Ask HR to change'. Bank and identity changes need approval and are audited." (Must, MVP, Proposed, `docs/product/PRD.md` L193). Related: PORT-002 "My profile" (built read-only, `REQUIREMENTS_IMPLEMENTATION_MATRIX.csv` L55, IMP-063 point 2 at `IMPLEMENTATION_DECISIONS.md` L1114: "Self-service edits and bank changes wait for BR-APR-001 (HR-008, contract descriptions), so each tab says to ask HR"); HR-009 (sensitive-field reveal). HR-008 is "Not started" (`REQUIREMENTS_IMPLEMENTATION_MATRIX.csv` L45). The blocking decision is BR-APR-001 "Approval steps, out-of-range approvers, delegation and overdue period", Open (`.project/BUSINESS_RULE_DECISIONS.md` L66).

Every name, number, bank, IFSC, address, date, turnaround and payroll month in the design is illustrative, not approved. Which fields are HR-owned, which changes need approval, who approves and when a bank change takes effect are not decided (BR-APR-001 open; no row in `BUSINESS_RULE_DECISIONS.md` for HR-owned fields). A build takes them from data or from configurable, versioned provisional defaults with their source, and labels sample data (X-32). See "Illustrative constants".

## Anchors

- Profile component `class Component`: `baseVals` and role flags L2594-2595; tab list L2598-2600; About/header edit helpers `editAbout` L2601; header actions L2605-2606 (HR "Initiate exit" + "Edit profile"; employee "Request a change"; others "Message"); pane flags L2607 (`canEditSelf` = employee or HR); `masked()` reveal helper L2608-2612; section data `SECT` L2613-2633 (each section's `canEdit` and `edit`); section defaults L2634.
- Drawers (`drawerVals(this, {...})` L2681-2715): skill L2682-2684, cert L2685-2687, passport L2688-2690, visa L2691-2693, resign L2694-2696 (see DESIGN_SPEC_EXITS.md), family L2697-2699, nominee L2700-2703, **contact L2704-2706**, **bank L2707-2710**, reveal L2711-2714.
- Kit: `drawerVals` L2472-2507 (required check and message L2478, custom `validate` L2479, drawer-or-modal rule L2493: modal when ≤ 4 non-heading fields, widths L2498: modal 480px, drawer 520px; save path L2501-2505 runs `toastRun` with default 1100 ms).
- Markup: About panel header button "Request a change" L1120 (unconditional, calls `editAbout`); data-list sections L1133-1150 (section header L1136-1139: title, lock-icon note, ghost "Edit" button when `sec.canEdit`; `dl` grid `repeat(auto-fit, minmax(200px, 1fr))` L1141; "Reveal" button on masked values L1145); Employment sections L1151-1166 (same header, L1158); Skills "Add skill" L1378 and Certifications "Add certification" L1398, both gated by `canEditSelf`.
- Elsewhere: `Approvals.dc.html` `baseVals` shared `["manager","hr","superadmin"]` L1623, tabs L1630 (Timesheets, Leave, Work from home only); `Employees.dc.html` shared L2222, `canAdd` L2223, preview-sheet "Edit" L2252, "Add employee" drawer L2264-2271; `HRDashboard.dc.html` "Pending HR approvals" card L1085-1092 (header link "Open" → `Approvals.dc.html` L1086), items L1564-1570, activity L1575; `Audit.dc.html` bank change-request event L2251-2255, alert L2319; `SuperAdmin.dc.html` L2076.

## Shared frame

- Profile header card (see DESIGN_SPEC_DOCUMENTS.md for tabs). Header actions (L2605-2606), buttons 32px, pencil icon:
  - hr, superadmin: "Initiate exit" (undo icon) and "Edit profile" (primary). "Edit profile" opens the **contact** drawer in its HR form (below). There is no other HR "edit the whole profile" form.
  - employee: "Request a change" (primary). Opens the **contact** drawer in its employee form.
  - manager, payroll, admin: "Message" (mail) → flash "Opening your email app…".
- Overview › About panel (L1120): title "About", sub "Role, location and key dates", ghost button "Request a change" shown to **every** role; it calls the same contact drawer, so for manager, payroll and admin it opens the HR wording ("Edit contact details", "Save changes").
- Section cards on the data-list tabs (Personal, Bank & IDs, Family, Education; Employment uses the same header): title (14px/600), optional note with a lock icon (12px muted), and a 28px ghost "Edit" button only when the section's `canEdit` is true. No "Ask HR to change" text, lock badge or read-only hint appears anywhere in the export (grep finds "Ask HR" only in `Handbook.dc.html` L1169 and `SystemPages.dc.html` L2248, unrelated).

## Which sections can be edited, by whom (`SECT`, L2613-2633)

| Tab | Section | Edit shown to | Drawer | Wording for employee |
|---|---|---|---|---|
| Personal | Personal (name, DOB, gender, marital status, blood group, nationality, father, spouse) | nobody | — | — |
| Personal | Contact (work email, mobile, personal email, emergency contact) | employee, hr, superadmin | contact | change request ("Send to HR") |
| Personal | Address (current, permanent) | nobody (the contact drawer has "Current address") | — | — |
| Employment | Role, Work location | nobody | — | — |
| Bank & IDs | Bank account (note "Visible to payroll, HR and you · every reveal is audit-logged") | employee only | bank | "Submit for verification" |
| Bank & IDs | Other bank accounts (note "Used only if payroll can't credit the primary account") | employee only | bank | same |
| Bank & IDs | Statutory IDs (note "Masked by default"; PAN, Aadhaar, UAN, ESI, voter ID, driving licence) | nobody | — (only "Reveal") | — |
| Bank & IDs | Passport (note "Needed for client travel and visa processing") | employee, hr, superadmin | passport | "Passport details sent to HR" |
| Bank & IDs | Visas (note "2 active") | employee, hr, superadmin | visa | added at once |
| Family | Family members | employee, hr, superadmin | family | added at once |
| Family | Nominations (note "A guardian is required when a nominee is under 18") | employee, hr, superadmin | nominee | saved at once |
| Education | Education, Previous employment | nobody | — | — |
| Skills | Skills ("Add skill", remove ×), Certifications ("Add certification") | employee, hr, superadmin (`canEditSelf`) | skill, cert | added at once; certification "Pending verification" |

Payroll sees Bank & IDs but no Edit on any of it; manager and admin do not see the tab.

## Forms

All are kit drawers: fields marked * are required; errors appear only after a save attempt, as "{Label} is required." (L2478) or the custom message; the first error is not focused (no tabs). Save shows busy dots then a toast (loading → success, 1100 ms unless stated).

### Contact: "Request a change to your details" / "Edit contact details" (L2704-2706)

- Entry: employee header "Request a change", About "Request a change" (all roles), Personal › Contact "Edit" (employee, hr, superadmin); HR header "Edit profile".
- Title: employee "Request a change to your details"; others "Edit contact details". Sub: employee "HR verifies changes before they're saved"; others "Saved immediately and audit-logged".
- Prefill (L2606): Mobile "98401 23456", Personal email "divya.n@gmail.com", Current city "Chennai". Four fields → centred 480px modal.

| Field | Type | Width | Required |
|---|---|---|---|
| "Mobile" | tel | half | * ("Mobile is required.") |
| "Personal email" | email | half | no |
| "Current city" | text | full | no |
| "Current address" | multi-line | full | no |

- No validation of the phone or email format, no "reason for change", no effective date, no attachment (address proof), no diff of old vs new.
- Save: employee "Send to HR"; others "Save changes".
- Toast: loading "Sending to HR…" / "Saving…"; success employee "Change request sent" / "Priya Venkatesh in HR will verify it."; others "Profile updated" / "The change is recorded in the audit log."
- Nothing on the page changes after either save; no "pending change" badge or banner is drawn on the Contact section.

### Bank: "Change bank account" (L2707-2710)

- Entry: "Edit" on Bank account or Other bank accounts; employee only (HR, payroll and superadmin have no bank edit on the profile).
- Title "Change bank account"; sub "Takes effect from the next payroll run after HR verifies it". Nine fields → 520px right-hand drawer. Opens empty (no prefill).

| Field | Type | Width | Required / hint |
|---|---|---|---|
| "Bank name" | text | half | * |
| "Branch" | text | half | no |
| "Account number" | text | half | * (no format or confirm-number field) |
| "IFSC" | text | half | * ; hint "11 characters, e.g. HDFC0001234"; error "That doesn't look like a valid IFSC." when not `^[A-Z]{4}0[A-Z0-9]{6}$` after upper-casing (L2709) |
| "Name as per bank" | text | half | * |
| "Account type" | segmented: "Savings", "Current", "Salary" | half | * |
| "Payment mode" | segmented: "Bank transfer", "Cheque", "Cash" | full | * |
| "Make this my primary account for salary" | switch | full | no |
| "Upload a cancelled cheque or bank statement" | switch (flag only, no file picker; see DESIGN_SPEC_DOCUMENTS.md) | full | no |

- Save "Submit for verification". Toast: loading "Submitting bank change…"; success "Bank change submitted" / "HR will verify it before the December payroll run. Your current account stays active until then."
- No way to edit or retire an existing account, choose which account the request replaces, or cancel a submitted request. No pending state is shown on the Bank account section afterwards.

### Passport: "Update passport details" (L2688-2690)

- Entry: Passport "Edit" (employee, hr, superadmin). Title "Update passport details"; sub "Visible to you, HR and the travel desk"; foot "Upload the first and last pages of your passport."; save "Save". Five fields → 520px drawer. Prefill Place of issue "Chennai".
- Fields: "Passport number" * (half, monospace), "Place of issue" * (half), "Date of issue" * date (half), "Valid until" * date (half), "Attach scanned copy" switch.
- No check that "Valid until" is after "Date of issue", nor of the number format.
- Toast (same for every role): loading "Saving passport details…"; success "Passport details sent to HR" / "They'll verify the scan before it's updated." So a passport update is drawn as a change request for HR too.

### Visa: "Add a visa" (L2691-2693)

- Title "Add a visa"; sub "Used by the travel desk for client trips"; save "Add visa". Fields: "Country" * (half), "Visa type" * (half, placeholder "e.g. B1/B2"), "Valid from" * date (half), "Valid until" * date (half), "Entries" * segmented "Single", "Double", "Multiple" (prefill "Multiple"), "Attach visa copy" switch.
- Toast: loading "Adding visa…"; success "{country} visa added" / "Valid until {to}. We'll remind you 60 days before it expires." Saved directly; no verification. Only "Add": no edit or remove of an existing visa.

### Family and nominee (L2697-2703)

- "Add a family member" / "Used for insurance, nominations and emergencies", save "Add member": "Full name" *, "Relation" * ("Spouse", "Child", "Father", "Mother", "Sibling", "Other"; prefill "Child"), "Date of birth" * date, "Gender" ("Female", "Male", "Other"), "Blood group", "Profession", "Nationality", "Mobile" tel, "Address" multi-line. Toast "Adding {name}…" → "{name} added" / "You can now add them as a nominee."
- "Add or change a nominee" / "Each purpose's shares must add up to 100%", save "Save nominee": "Nominee for" * ("EPF", "Gratuity", "Group insurance"; prefill "EPF"), "Family member" * (the three sample members), "Share %" * number, "Nominee is under 18" switch, "Guardian's name (if under 18)", "Guardian's relation", "Nominee mobile" tel, "Nominee email" email. Validation: "Add a guardian for a nominee under 18." when the switch is on and no guardian (L2702). The 100% rule is stated but not checked. Toast "Saving nominee…" → "{purpose} nominee saved" / "HR will file the updated nomination form."
- Both save directly for employee and HR; no approval.

### Skills and certifications (L2682-2687, L2661-2662)

- "Add a skill" (no approval; toast "{name} added" / "Karthik Raman can endorse it from your profile."); remove × with flash "{name} removed" and "Undo".
- "Add a certification": new card status "Pending verification" (info); toast "Certification added" / "HR will verify it within 2 working days." Fields and attachment flag in DESIGN_SPEC_DOCUMENTS.md. No HR verify action is drawn.

### Reveal (adjacent, HR-009; L2711-2714, L2608-2612)

- Employee: "Reveal" shows their own masked value at once. Other roles: drawer "Reveal sensitive field" / "Your name, the reason and the time are recorded in the audit log", "Reason" * ("Payroll processing", "Statutory filing", "Employee request", "Background verification"), "Note"; save "Reveal"; toast "Checking access…" (700 ms) → "Field revealed" / "Logged as “{reason}”. It will be masked again when you leave this page." Not a change flow; listed because it shares the Bank & IDs tab.

## Approval view

None is drawn. Searched for "change", "bank", "profile", "Request" and "verify":

- `Approvals.dc.html` (manager, hr, superadmin; L1623) has only the tabs "Timesheets", "Leave" (2), "Work from home" (1) (L1630). No profile, contact, bank, passport or certification item.
- `Employees.dc.html` has no pending-change column, filter, badge or sheet tab; its preview-sheet "Edit" (hr, superadmin; L2252) reopens the **"Add employee"** drawer pre-filled (title "Add employee", save "Create and invite", L2264-2271), so HR has no drawn edit form for job or personal fields either.
- `HRDashboard.dc.html` "Pending HR approvals" / "Items that need HR action" (L1086) lists "Bank detail changes" / "Need verification before next payroll" (count 5, warning tone) (L1565) and "Document verification" (6); the card's "Open" link goes to `Approvals.dc.html`, which has no such tab. Activity feed: "Farhan Ahmed" "requested a bank account change" (L1575, tone "Change").
- `Audit.dc.html` L2251-2255 shows what a bank change request records: action "Requested bank account change", code `employee.bank.change_request`, module "Employees", record "Own profile", record type "Bank account", id "BANK-0602-02", result "Pending", severity "Medium", API `POST /api/v1/me/bank-accounts/change-requests`; diff rows Bank, Account (masked "••••2281" → "••••9054"), IFSC, Name as per bank; note "Pending HR verification before the December payroll run."; extra: reason "Moved salary account", field "Primary salary account", proof "cancelled-cheque.pdf · 214 KB", policy "Changes need HR verification · penny-drop check passed", prior "First bank change since joining (Mar 2024)"; related events "Penny-drop check passed" "HDFC0001234 · ₹1 credited". The detail sheet shows a warning alert "Sensitive data change requested" with "Reason given: {reason}." (L2319). `SuperAdmin.dc.html` L2076 repeats "requested a bank account change" in a sensitive-activity list.

## Lifecycle as drawn

- Contact (employee): submitted → (HR verifies; no screen) → saved. Contact (HR and, through About, manager/payroll/admin): saved at once and audited.
- Bank (employee only): submitted → HR verifies (implied penny-drop check, Audit L2254) → effective "from the next payroll run"; the current account "stays active until then". No rejected, cancelled or superseded state is drawn; the audit result "Pending" is the only state named.
- Passport (any editor): sent to HR, verified from the scan, then updated.
- Certification: "Pending verification" → (verified; no action drawn).
- Visa, family member, nominee, skill: saved at once; nominee "HR will file the updated nomination form".
- Statutory IDs, personal details, address, employment, education: no change path for anyone on the profile.

## Responsive behaviour

- Section key-values use `repeat(auto-fit, minmax(200px, 1fr))` (L1141) and reflow to one column on narrow widths; the section header keeps title, note and "Edit" on one row (note may wrap).
- Drawers: modal 480px centred (contact) or 520px right-hand drawer, height `calc(100% - 24px)` (L2497-2498); half-width fields pair up in a two-column grid (span 1 of 2). Escape closes (L2500).
- Profile tabs scroll sideways; ≤900px the app shell stacks; reduced motion turns animation off (as in DESIGN_SPEC_DOCUMENTS.md).

## Illustrative constants (not approved)

- Turnarounds and timing: bank change effective "from the next payroll run", "before the December payroll run"; certification "within 2 working days"; visa reminder "60 days before it expires".
- Prefills: "98401 23456", "divya.n@gmail.com", "Chennai"; bank and IFSC samples "HDFC Bank, Velachery", "HDFC0001234", "50100 2468 4417", "ICICI Bank, Adyar" "•••• 2290"; passport "T4829173"; visas US B1/B2, UK Standard visitor, Schengen Type C.
- Option lists: account types "Savings", "Current", "Salary"; payment modes "Bank transfer", "Cheque", "Cash"; relations, nominee purposes ("EPF", "Gratuity", "Group insurance"), reveal reasons, visa entries.
- HR verifier "Priya Venkatesh"; manager "Karthik Raman"; employees Divya Natarajan (ACU-0418), Farhan Ahmed (ACU-0602): fictional sample data. Dashboard counts 5 and 6.

## Inconsistencies and open questions

- No approval screen: the design submits change requests ("Send to HR", "Submit for verification", "sent to HR") but nowhere draws where HR sees, compares, approves or rejects them. The HR dashboard tile "Bank detail changes" links to an Approvals page that has only timesheets, leave and WFH. Who approves (HR, payroll, a second person), in how many steps, and the rejection path wait for BR-APR-001 (Open, L66); matrix principle 6 "Nobody approves their own request" (`docs/product/ROLE_PERMISSION_MATRIX.md` L17) applies to an HR user's own bank change, which the design does not consider.
- "Ask HR to change": required by HR-008 and candidate `employee-portal.md` L55, but drawn nowhere. HR-owned sections (Personal, Address, Employment, Education, Statutory IDs) simply have no "Edit" button. The list of HR-owned fields is not defined anywhere (no BR row).
- Matrix row "Own profile (non-HR fields)" gives every role "V E o" (L72), i.e. direct edit, while the design routes the employee's contact edit through HR verification ("HR verifies changes before they're saved"). Either contact fields are HR-owned (then "Ask HR to change" or a change request is right) or they are non-HR fields (then a direct edit is right); not decided.
- Matrix row "Own bank and identity details" gives every role "V R C o (change request)" (L73). The design gives the bank change only to the `employee` role; an HR or payroll user changing their own account has no path, and no identity (PAN, UAN, etc.) change request exists. Passport is a change request for HR too; visas save directly for the employee although they are identity-like documents.
- HR editing other people: the design shows HR saving another person's contact details "immediately", and through the About button the manager, payroll and admin roles do too, while the matrix gives people_manager "V t (limited)", payroll "V b (payroll fields)" and org_admin nothing on employee records (L74). Candidate security wins: the About button must be role-gated. HR has no drawn bank edit for another employee, though the contract has `addEmployeeBankAccount` (`employees.bank.manage`); principle 7 (L18) requires the explicit bank permission, which the default payroll role does not hold (`BUSINESS_RULE_DECISIONS.md` L158).
- Address: the employee can change "Current address" through the contact drawer, but the Address section has no "Edit", and no address-proof upload is asked for, although the Documents tab shows "Address proof (current)" "Pending review".
- Bank form: "Payment mode" offers "Cheque" and "Cash" to the employee, while the profile says "Cheque or cash" is "Only with HR approval for full & final settlement" (L2623); "Account type" offers "Salary" though the sample account type is "Savings · salary account"; no confirm-account-number field; the proof is a flag only; "Make this my primary account" vs which account it replaces is unspecified; the penny-drop check appears only in the audit sample (vendor not chosen, KL-28-style dependency).
- Effective date: "next payroll run after HR verifies it" interacts with payroll: a run computed before the change cannot be approved until recomputed (IMP-101, `BUSINESS_RULE_DECISIONS.md` L171, "bank accounts" among the inputs). Whether a change approved after a run is computed goes into that run is not stated.
- Audit sample uses `employee.bank.change_request` and `POST /api/v1/me/bank-accounts/change-requests`; neither is in the contract (below).
- Aadhaar is shown as a stored, masked identifier while BR-DATA-002 is open (L44) and the product does not store Aadhaar numbers (L168).
- No pending indicator, withdraw/cancel, resubmit, notification to the employee on decision, or history of past change requests is drawn.

## Build notes

Existing API (facts):

- `openapi/src/paths/me.yaml`: `getMyProfile` (L70; description "Self-service edits wait for BR-APR-001 (HR-008)"), `listMyBankAccounts` (L351; masked, own scope; "Changes go through a change request, which waits for BR-APR-001"). No own-profile write and no change-request operation.
- `openapi/src/paths/people.yaml`: `updateEmployee` PATCH (L238; `recordsManage`, audit `employee.updated`, If-Match) with `EmployeePatch` fields firstName, middleName, lastName, preferredName, workEmail, mobilePhone, birthDate, gender, joiningDate (`openapi/src/components/people.yaml` L180-215): covers HR editing name and mobile, not personal email, address, emergency contact, passport, visa, family or nominees. `listEmployeeBankAccounts` (L344, `employees.bank.view`, audited view) and `addEmployeeBankAccount` (L374, `employees.bank.manage`, audit `employee.bank_account_added`, stored encrypted, returned masked with `verifiedAt`). `listMyDocuments` (L633), `attachMyDocument` (L657, own upload pending HR review), `verifyEmployeeDocument` (L566, nobody verifies their own) and `rejectEmployeeDocument` (L595) cover the proof-document side; `revealEmployeePan` (L813) the PAN reveal.
- `openapi/src/paths/approvals.yaml`: `listApprovalInbox` (L85; "The only request type today is `leave.request` … other modules add types when their decisions are made"), `getApprovalRequest` (L124), `decideApprovalStep` (L162; `approvals.decide`, caller is the step's approver and not the requester; resignation type `exit.resignation` already added, IMP-124).

Existing tables (facts):

- `db/migrations/00005_people.sql`: `employees` (L7-30) has mobile_phone, work_email, names, birth_date, no personal email, address, emergency contact, marital status, blood group or nationality; `employee_bank_accounts` (L68-82) with encrypted number, last4, `ifsc` CHECK `^[A-Z]{4}0[A-Z0-9]{6}$` (same rule as the design's IFSC check), `is_primary` (one per employee, unique index L84), `verified_at`; no bank name, branch, account type or payment mode columns; `employee_documents` (L111).
- `db/migrations/00006_approvals_projects.sql`: generic `approval_requests` (L6-18; `request_type` dotted code, `subject_id` points to the owning module's record, one pending request per type and subject L20) and `approval_steps` (L24-41) with approver, decider and comment.
- `db/migrations/00019_employee_reads.sql`: `app.current_user_covers_employee` (branch-scope read checks). `00020_employee_bank_and_links.sql`: bank accounts read and added only within branch scope; the app may update only `is_primary` and never deletes (L19-20). `00021_own_bank_accounts.sql`: the employee reads their own accounts; "Writes are unchanged (people do not add their own accounts: changes wait for a change request, BR-APR-001)" (L6-7). `00009_delegation_approval.sql` has role-change requests (`role_change_requests`, dropped and rebuilt later in the same file, L1154, L4867), a pattern for immutable requests decided by a second person, not for profile data. `00056_uploads.sql` L53: `employee_documents` type list includes `passport`. `00052_onboarding.sql` L136 stores a joiner's `personal_email` on the onboarding record only.

What would be new (needs BR-APR-001 and an HR-owned-field decision first):

- A profile change-request store (e.g. a request table holding the proposed values per section, requester, status pending/approved/rejected/cancelled, reason, linked proof `file_id`, decided by/at) registered as new `approval_requests.request_type` codes (for example a contact change and a bank change), with own-scope operations to submit, list and cancel (`/me/...`) and HR operations to list, approve and reject, reusing `decideApprovalStep` or dedicated endpoints. On approval for a bank change: insert through the `addEmployeeBankAccount` path with `verified_at` set and move `is_primary` (00020 allows only that update).
- New columns or tables for fields the design edits but the schema lacks: personal email, current and permanent address, emergency contact, bank name/branch/account type/payment mode, passport, visas, family members and nominations (with the 100% share and guardian rules, which are not decided), skills and certifications. None exists in `db/migrations/`.
- Audit event names (the design's `employee.bank.change_request`) and notification templates for submitted/decided requests are not in the contract.
