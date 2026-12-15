# Documents and file uploads: design extract (2026-12-15)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/`), which stays the visual source of truth; re-read the anchors below before building each region. Main files: `Profile.dc.html` (2,719 lines; the "Documents" tab) and `Employees.dc.html` (2,279 lines; HR directory). Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv`): row 01-02 "My profile · Overview" (`/profile`, "All roles (own); HR/admin (others)", notes `06-modules/employee-portal.md`); row 01-03 "My profile · Bank & IDs"; rows 03-02 "Employee directory (table)" and 03-03 "Employee directory · preview sheet" (`/hr/employees`, "HR, Super admin", notes `06-modules/hr.md`); row 03-04 "Onboarding pipeline"; row 09-03 "Investment proof verification" (`/payroll/proofs`, Payroll); row 09-04 "Investment proofs (employee upload)" (`Payslips.dc.html` tab `proof`, "payroll blocked; route unresolved (X-28)"); row 16-03 "Account activation (new joiner)" (`Activate.dc.html`, "superseded by 16-03-c1 (X-26)"). No mapping row exists for the Documents tab itself; candidate `employee-portal.md` L36 lists "Documents (count)" among the profile tabs and L52 has the heading "**Documents**" with no content.

Roles: `Profile.dc.html` is shared with `["employee","manager","hr","payroll","admin","superadmin"]` (L2594), default employee, crumbs "People › Divya Natarajan". `Employees.dc.html` is shared with `["hr","manager","payroll","admin","superadmin"]` (L2222), default hr. Neither file has an HR document-upload view: HR sees the same read-only Documents tab on the profile (see "Employees" below).

Every document type, status, date, file name, size, deadline and name in the design is illustrative, not approved: the list of document categories is not defined (contract `DocumentType`, `openapi/src/components/people.yaml` L367-370; PRD ORG-006 "document categories" master list, L163), Aadhaar storage waits for BR-DATA-002, retention for BR-DATA-001. A build takes them from data or from configurable, versioned provisional defaults with their source, and labels sample data (X-32). See "Illustrative constants".

## Anchors

- Profile: tab list built L2598-2600 (Documents tab `["docs","Documents","6","folder"]` L2600); role flags L2595 (`isHR` = hr or superadmin, `self_` = employee, `canSee` gates only Bank & IDs, L2599); header actions L2605-2606; pane flags L2607 (`isTable` = docs tab); tab bar markup `.ac-tabs` L1112-1114 (inside the profile card).
- Profile Documents pane: section L1171-1374 (sticky header row L1172-1183, card view L1184-1326 with empty state L1324, table body L1327-1366 with empty state L1363, footer L1367-1373); data and cells L2640-2643.
- Profile attachment-flag drawers (`drawerVals`): certification L2685-2687, passport L2688-2690, visa L2691-2693, bank change L2707-2710; drawer/modal rule L2493 (modal when ≤ 4 non-heading fields). Certifications list L1397-1403, card logic L2665-2667. "Profile strength" checklist L1125; "Coming up" L1128.
- Kit: `toastRun` L2284-2296, `flash` L2297-2300, `TONE` L2302-2303, `P.upload`/`P.download` icons L2304, cells `C` L2310-2331 (`C.strong` L2312, `C.badge` L2315, `C.btn` L2329-2330), `tableVals` L2345-2464 (footer "Showing n of N" L2458).
- Employees: bulk "Send document request" L2236; preview sheet tabs L2253 (no documents tab); sheet actions L2252; Add employee drawer L2264-2271.
- Reusable upload patterns: `Activate.dc.html` documents step L1252-1264, CSS L929-931 and L1010-1016, data `DOCS` L1837, logic L1878 and L1907-1916, done text L1268; `Payslips.dc.html` proofs tab L1489-1513, CSS `.pf-*` L953-974, data `PR` L2638, logic L2641-2649; advance "Supporting document" L1589-1592, CSS `.dropz` L855-856, logic L2690-2691; `ProofVerification.dc.html` sheet L2262-2267.

## Profile: "Documents" tab (all six roles)

- Tab: label "Documents", folder icon, count chip "6" (hard-coded, L2600). Order: Overview · Personal · Employment · Skills (4) · Bank & IDs (only employee, HR, superadmin, payroll) · Family · Education · Documents (6) · Separation. Switching shows the 360ms tab loading state.
- Pane: one card (10px radius, border, shadow) holding a table `aria-label="Documents"` (L2642), `minW` 640px, no toolbar (no search, filter, sort, group, status segment or view toggle are drawn in this pane), not selectable.
- Columns (L2642): "Document" `minmax(220px,2fr)` (`C.strong`: name 600 with a 12px muted sub-line); "Status" 140px (badge); action column 120px, no header.
- Rows (L2641), name · sub-line · status (tone):

| Document | Sub-line | Status | Tone |
|---|---|---|---|
| Offer letter | Signed 28 Jun 2021 | Verified | ok |
| Aadhaar card | Uploaded 1 Jul 2021 | Verified | ok |
| PAN card | Uploaded 1 Jul 2021 | Verified | ok |
| Degree certificate | Uploaded 1 Jul 2021 | Verified | ok |
| Relieving letter, Zentrix | Uploaded 14 Jul 2021 | Verified | ok |
| Address proof (current) | Uploaded 26 Nov 2026 | Pending review | warn |

- Statuses shown: "Verified" (ok) and "Pending review" (warn) only. Badges 22px, 4px radius, 12px/600 with a dot.
- Row action (every row, every role): button "Download" (aria "Download {name}", L2643) → `toastRun` loading "Preparing {name}…", success "{name} ready" with action "Download" (primary). No preview, view, upload, replace, delete, verify, reject or "request" action on any row, and no "Upload document" button anywhere in the pane or header.
- Footer: "Showing 6 of 6" with previous/next page buttons (previous disabled).
- Empty state (kit, not reachable with the sample): "Nothing matches" / "Try a different filter or search." No "no documents yet" state is drawn.
- Header actions on the profile (L2605-2606): HR/superadmin "Initiate exit" and "Edit profile" (primary); employee "Request a change" (primary); manager, payroll and admin "Message". None is document-related.
- Related cues on the Overview tab: "Profile strength" lists "Address proof · in review" (todo) and "Passport (optional)" (L1125); "Coming up" shows "Investment proofs due" / "Upload before Jan payroll" (L1128).

## Profile: attachment flags in drawers (no file picker)

All are kit `toggle` fields (switch row, `role="switch"`): an on/off flag only, with no picker, type, size, progress or preview.

| Drawer (anchor) | Title / sub | Attachment field label | Footer text | Success toast |
|---|---|---|---|---|
| Certification (L2685-2687; "Add certification" on the Skills tab, employee and HR) | "Add a certification" / "Upload the certificate so HR can verify it" | "Attach certificate (PDF or image)" | — | "Saving certification…" → "Certification added" / "HR will verify it within 2 working days." (new card status "Pending verification", info) |
| Passport (L2688-2690; Bank & IDs, employee and HR) | "Update passport details" / "Visible to you, HR and the travel desk" | "Attach scanned copy" | "Upload the first and last pages of your passport." | "Saving passport details…" → "Passport details sent to HR" / "They'll verify the scan before it's updated." |
| Visa (L2691-2693) | "Add a visa" / "Used by the travel desk for client trips" | "Attach visa copy" | — | "Adding visa…" → "{country} visa added" / "Valid until {to}. We'll remind you 60 days before it expires." |
| Bank change (L2707-2710; employee only) | "Change bank account" / "Takes effect from the next payroll run after HR verifies it" | "Upload a cancelled cheque or bank statement" | — | "Submitting bank change…" → "Bank change submitted" / "HR will verify it before the December payroll run. Your current account stays active until then." |

None of the flags is required or validated. Certification cards (L2665-2667) offer "View" (toast "Opening credential…" → "{name}" / "Credential {id} verified with {issuer}.") or, when expiring, "Renew" (flash "Renewal reminder set" / "{name} · we'll remind you 30 days before expiry."); no certificate file is shown.

## Employees (HR directory): no document view

- The directory table, cards and preview sheet have no Documents column, tab or upload. Sheet tabs: "Overview", "Attendance", "Leave" (1), "Assets" (2) (L2253); sheet actions "View profile" (link to `Profile.dc.html`), "Message", and for hr/superadmin "Edit" (L2252). HR reaches an employee's documents through "View profile", which renders the same read-only Documents tab above (crumbs still "People › Divya Natarajan").
- Bulk action (selection bar, L2236): "Send document request" (folder icon) → flash "Document request sent" / "{n} people asked to upload address proof." No document type is chosen; nothing else changes.
- "Add employee" drawer (L2264-2271) has no document fields.
- `HRDashboard.dc.html` L1567: approvals tile "Document verification" / "New joiner ID and education proofs" (count 6, neutral tone); no target screen is drawn.

## Upload interaction (the patterns a shared component can follow)

No `<input type="file">`, drop handler, real progress, type check or size check exists anywhere in the export; every "upload" sets a sample file name after a delay. Three visual patterns are drawn:

1. **Drop button, card-sized** (`Payslips.dc.html` proofs, L1502; CSS `.pf-drop` L967-970): full-width button, 14px padding, 1.5px dashed border-strong, 12px radius, transparent; hover primary border, primary-soft background and primary text. Upload icon 18px, title "Upload PDF" (13px, fg), sub "Drag a file here or click to choose · up to 10 MB" (11.5px muted).
2. **Drop zone, centred** (`Payslips.dc.html` advance, L1590; CSS `.dropz` L855-856): column, centred, 18px padding, 1.5px dashed border-strong, 12px radius, surface-2; hover ring border and primary-soft. Title "Drop a file here or browse" (13px/600); sub "Hospital estimate, FIR copy, wedding invitation or rental agreement · PDF or image, up to 10 MB" (12px muted). Field label above: "Supporting document" (L1589).
3. **Required-document rows** (`Activate.dc.html` L1252-1263; CSS L929-931, L1010-1016): heading "Upload documents"; sub "PDF, JPG or PNG up to 5 MB each. Clear photos are fine." Each row `.v2-doc` (flex, 9px 10px padding, 10px radius, border, card bg; hover nudges 2px right): 30px icon tile (file icon; tick drawn in success colours when uploaded; error colours when missing after a submit attempt), label 13px/500 plus muted "· optional" for optional ones, sub-line 11.5px (states below), ghost button 30px "Upload" / "Replace" (aria "Upload {label}" / "Replace {label}", disabled and 50% opacity while uploading). An uploaded row turns success-tinted (border 35% success, background 45% success-soft).
   - Sub-line states (L1909): uploading "Uploading {file name}…" with a 3px progress bar (`.v2-upbar`, fills over 0.9s, L1014-1016); uploaded "{file name} · {size}"; required and missing "Required"; optional "If you worked before".
   - Simulated upload takes 950ms (L1912-1913).
   - Validation (only after "Submit for verification", L1878, L1916): `role="alert"` "Upload the 4 required documents to continue." (L1263).
   - Done text: "HR will verify your documents by 30 Dec. We'll email you if anything needs a fix." (L1268).

**Selected file** (Payslips proofs L1503; CSS `.pf-file` L971-974): row with 10px 12px padding, border, 12px radius, surface-2; 34px tile "PDF" (error-soft background, error text, 10px/800); file name 12.5px/600 (ellipsis); sub "Ready to submit" in success colour; icon button × (aria "Remove file") clears it. Advance variant (L1591): file icon in error colour, name 13px, ghost button "Remove".

**Submit step** (Payslips proofs L1504, L2646-2648): footer note "Add the amount and upload the PDF" → "Ready to submit" → after submit "Payroll verifies within 5 working days"; primary "Submit proof" disabled until both file and amount are set (and after submit), busy dots while saving; toast "Submitting {section} proof…" → "Proof submitted" / "Payroll usually verifies within 5 working days." (prefixed "Proof is higher than declared; HR will verify up to the eligible limit. " when above the declared amount). Tips list (L1494): "One self-attested PDF per item", "Amount should match the documents", "Re-uploading replaces the old file".

**Errors drawn**: only "required" errors ("Upload the 4 required documents to continue."; advance "Attach proof for the reason you selected.", L1592, shown after a submit attempt when a reason other than "Other" is chosen). No wrong-type, too-large, upload-failed, scan-pending, infected/rejected or network error text exists in the export.

Accepted types and size as drawn: Activate "PDF, JPG or PNG up to 5 MB each"; proofs "Upload PDF … up to 10 MB" (PDF only); advance "PDF or image, up to 10 MB"; certification "PDF or image" (no size); Settings company logo "SVG or PNG, at least 512 px wide" (`Settings.dc.html` L2129).

## Preview and download

- Profile Documents: "Download" only, through a "Preparing…" → "{name} ready" toast with a "Download" action (fits a download-link request). No in-page preview.
- `ProofVerification.dc.html` (payroll) sheet tab "Document" (L2265-2267): neutral alert "Preview" / "The PDF opens here in the live product. In this prototype, use Download to check it." with button "Download" (flash "Downloading proof"). Tab "Proof" shows key-values "Documents": "Uploaded" (description, e.g. "ELSS statement, LIC receipt"), "File" ("{section}_TY2026-27.pdf"), "Self-attested" ("Yes"/"No").
- `Reimbursements.dc.html` sheet: "Bill" "{id}_bill.pdf" or "Not attached" (see DESIGN_SPEC_REIMBURSEMENTS.md).

## Delete, replace, verify

- Employee documents: no delete, replace or verify action is drawn for any role; verification state appears only as the "Verified"/"Pending review" badge.
- Replace is drawn in Activate ("Replace" button) and stated for proofs ("Re-uploading replaces the old file"). Remove-before-submit is drawn for proofs (×) and the advance ("Remove"). Settings images use "Replace"/"Change" (flash "{Replace} · {name}" / "Pick a file to upload. It replaces the current one on new documents.", L2192).
- Verification UIs exist only for tax proofs: `ProofVerification.dc.html` sheet actions "Ask for info", "Reject", "Verify {amount}" (primary), and "Undo" when verified (L2264); statuses "Under review" (info), "Verified" (ok), "Needs info" (warn), "Rejected" (err) (L2245). `Declarations.dc.html` review drawer (L2238-2242) uses toggles per proof plus decision "Verify" / "Ask for more proof" / "Reject" with "Tell the employee what's missing." when not verifying.

## Lifecycle as drawn

- Employee document: uploaded (date) → "Pending review" → "Verified". No rejected, expired, superseded or deleted state; who uploads (employee or HR) is not shown, except "Signed 28 Jun 2021" on the offer letter.
- Contract (`openapi/src/components/files.yaml` L24-26): file `pending` → `ready` or `rejected`, plus `deleted`; `EmployeeDocument` (`people.yaml` L353-366) has `id`, `documentType`, `file`, `createdAt` and no verification status, uploader or verifier.
- Flow in the contract: `POST /files/uploads` (`createUpload`, purpose `employee_document`, returns a pre-signed `PUT` URL, example expiry 15 minutes) → direct upload → `POST /files/{fileId}/complete` (`completeUpload`, checks size and checksum; `ready` or `rejected`) → `POST /employees/{employeeId}/documents` (`attachEmployeeDocument`, `fileId` + `documentType`, "A file can be attached once"); list `GET /employees/{employeeId}/documents` (`listEmployeeDocuments`); download `GET /files/{fileId}/download-link` (`getDownloadLink`, audited per request, example expiry 5 minutes). No delete, replace or verify operation exists.
- Storage (`docs/architecture/OBJECT_STORAGE.md`): private bucket, key `tenants/{company}/{purpose}/{file}`, quarantine prefix until scan and content checks pass, attachment `Content-Disposition` with safe (including Tamil) names; S3 adapter not built (KL-28); production scanner not chosen.

## Permissions (contract and matrix)

- `createUpload`, `completeUpload`, `getDownloadLink`: `employees.documents.manage`, scopes `[branch, all]`; "A file is visible only to its uploader until attached, then to whoever may see the record it is attached to" (`files.yaml` L77-83). Rate limit `upload` (A18: 30/hour per session) for uploads, `standard-read` for links.
- `listEmployeeDocuments`: `employees.documents.view`, `[branch, all]`, "The employee must be within the caller's branch scope", audit none (`people.yaml` L458-464). `attachEmployeeDocument`: `employees.documents.manage`, `[branch, all]`, employee and file in the caller's organization and the file the caller's upload (L494-497), audit `employee.document_attached`.
- `ROLE_PERMISSION_MATRIX.md` has no separate documents row: "Employee records" — hr "V C E X b", people_manager "V t (limited)" (L115: not sensitive fields), payroll "V b (payroll fields)", it_admin "V b (name, assets)" (L74); "Own profile (non-HR fields)" all roles "V E o" (L72). `employees.documents.view` and `employees.documents.manage` are sensitive permissions needing a second admin to grant (L141-148).

## Proposed limits (SECURITY_CONTROLS §10, D8)

`docs/security/SECURITY_CONTROLS.md` L244-257, for `employee_document`: maximum 10 MiB; `.pdf` (`application/pdf`), `.png` (`image/png`), `.jpg`/`.jpeg` (`image/jpeg`), no archives, Office files, SVG or HTML; first bytes must match the declared type, mismatch is `rejected`; malware scan before `ready` (`error` keeps it pending); upload URL 15 minutes, download URL 5 minutes; rejected objects deleted. Approval status: see open questions.

## Responsive behaviour

- Profile tabs scroll sideways inside the card (`.ac-tabs` overflow-x, hidden scrollbar; sticky top 72px, 68px at ≤900px). The Documents table keeps its 640px minimum and scrolls sideways; header scroll syncs with the body. ≤900px the app shell stacks; reduced motion disables animation (L235).
- Proof cards: 2 columns, 1 column at ≤1000px (`.pf-grid`, Payslips L953-954). Activate: single column at ≤899px.
- No touch-specific upload affordance (camera capture) is drawn.

## Illustrative constants (not approved)

- Document list and dates in the Profile table (above); count "6".
- Activate list (L1837): "Passport-size photo" (required, "arjun-photo.jpg · 412 KB"), "PAN card" (required, "pan-card.pdf · 180 KB"), "Aadhaar card" (required, "aadhaar.pdf · 236 KB"), "Highest degree certificate" (required, "btech-degree.pdf · 1.2 MB"), "Relieving letter" (optional, "relieving-letter.pdf · 310 KB"), "Last 3 payslips" (optional, "payslips-sep-nov.pdf · 640 KB"); "5 MB"; "by 30 Dec".
- Onboarding checklist (`Onboarding.dc.html` L2096-2097) "Documents (handbook 2.2)": "Proof of age", "Attested education certificates", "Release letter from previous employer", "Acknowledge HR policies and Code of Conduct"; plus "Previous employer's salary this year" ("upload Form 16 or payslips"). Handbook 2.2 (`Handbook.dc.html` L2643-2644) lists the same four.
- Turnaround texts: "within 2 working days" (certifications), "within 5 working days" (proofs), reminders "60 days before it expires" (visa), "30 days before expiry" (renewal) and "Expiry reminders are sent 60 days ahead." (L1398).
- Sizes "up to 10 MB" (proofs, advance) and "5 MB" (activation); proof file names "{SECTION}_proofs_TY2026-27.pdf"; advance "{reason}_document.pdf".
- People: Divya Natarajan, Arjun Mehta, Priya Venkatesh (HR): fictional sample data.

## Inventory: other upload or file surfaces

| File | Anchor | What is drawn |
|---|---|---|
| Activate.dc.html | L1252-1264, L1837, L1907-1914 | Joiner "Upload documents" step with required/optional rows, progress, Upload/Replace (superseded: candidate `security-and-access.md` L144 says no document collection before activation, X-26). |
| Payslips.dc.html | L1489-1513, L2638-2649; tab "Proofs" (2) L2548 | Employee investment-proof cards: drop button, selected file, amount, "Submit proof"; statuses Not submitted / Under review / Verified / Not declared. |
| Payslips.dc.html | L1589-1592, L2690-2691 | Salary-advance "Supporting document" drop zone, Remove, required-proof error. |
| ProofVerification.dc.html | L2241-2267 | Payroll review table and sheet; "Document" tab preview placeholder and Download. |
| Declarations.dc.html | L2238-2242 | Payroll review drawer: proofs as toggles, decision and comment. |
| Reimbursements.dc.html | L2353-2354, L2366 | "Attach bill or receipt" toggle, "Upload bill" on the sheet, "{id}_bill.pdf" (see DESIGN_SPEC_REIMBURSEMENTS.md). |
| Tickets.dc.html | L2333, L2336 | New ticket "Attach a screenshot or file" and reply "Attach a file" toggles; sample "updated address proof attached" (L2279). |
| Onboarding.dc.html | L2096-2097, L2124, L2134 | Joiner checklist document items (checkboxes), "certificates not attested … no upload yet" with "Remind"; stage "Documents verified". |
| Employees.dc.html | L2236 | Bulk "Send document request". |
| HRDashboard.dc.html | L1567 | "Document verification" approvals tile. |
| Settings.dc.html | L1196, L2129, L2137, L2192 | Company logo, seal, signature image and banner image file fields with "Replace"/"Change". |
| Companies.dc.html | L2329 | Tenant logo "Upload logo" (kit brand row, e.g. Profile L1857-1862) → "Logo uploaded". |
| Integrations.dc.html | L2252, L2301 | TRACES "Manual" integration with an "Upload" button (TDS certificates). |
| AssetInventory.dc.html | L2269 | "Import CSV" → flash "Choose a CSV" / "Columns: tag, model, type, serial, branch, warranty." |
| Approvals.dc.html | L1632 | Sick-leave request note "Fever, certificate attached" (no attachment UI in Leave.dc.html). |
| Audit.dc.html | L2254, L2324 | Audit detail "Proof uploaded" "cancelled-cheque.pdf · 214 KB". |
| Handbook.dc.html | L2643-2644, L2675 | Policy text on joining documents and advance proofs (no UI). |

Exits, Leave, Learning and Loans have no upload surface (only generated downloads such as letters, policies and reports).

## Inconsistencies and open questions

- No document management is designed for HR: the Documents tab is read-only ("Download") for every role, the directory has no documents view, and "Send document request" is a flash only. Who uploads employee documents (employee, HR or both), from where, and how HR verifies them (the "Pending review" → "Verified" step) is not drawn. Contract `attachEmployeeDocument` exists with no screen.
- Employee self-access: the design shows the employee (and manager, payroll, admin) the Documents tab, but `listEmployeeDocuments`, `createUpload` and `getDownloadLink` only allow scopes `[branch, all]` with `employees.documents.view`/`.manage`; there is no own-scope operation, and the matrix has no documents row. The candidate restricts only Bank & IDs (`employee-portal.md` L36); the matrix limits people_manager to non-sensitive fields and marks the documents permissions sensitive. A role-gated tab is needed (candidate security wins).
- Statuses: "Verified"/"Pending review" have no contract field (`EmployeeDocument` has none; `FileInfo.status` is pending/ready/rejected/deleted). Document types are free sample names while `DocumentType` is an undefined slug list (ORG-006 master list).
- Limits: the export says "5 MB" (activation) and "10 MB" (proofs, advance); §10 proposes 10 MiB. Types: activation "PDF, JPG or PNG", proofs PDF only, advance "PDF or image", settings logo "SVG or PNG" (SVG is excluded by §10, though only `employee_document` is defined).
- D8 status: `.project/security/PROMPT06_DECISION_STATUS.md` addendum (2) A20 records the owner's answer "As proposed in SECURITY_CONTROLS §10" (2026-12-10, IMP-045, `BUSINESS_RULE_DECISIONS.md` L131), yet `SECURITY_CONTROLS.md` L246, `BUSINESS_RULE_DECISIONS.md` L141, `OBJECT_STORAGE.md` L19 and `files.yaml` L92/`components/files.yaml` L6 still say pending or not approved. Needs reconciling before the limits are enforced.
- "Drag a file here" / "Drop a file here or browse" are drawn on plain buttons; no drag-over state, multi-file behaviour, progress (except Activate's 0.9s bar), cancel, retry or any upload error, scan-pending or rejected message is designed.
- Replace and delete: the design implies replace ("Replace", "Re-uploading replaces the old file") and remove-before-submit; the contract has no delete or replace for attached employee documents, and "A file can be attached once".
- Aadhaar: "Aadhaar card" appears as a stored document (Profile, Activate) while BR-DATA-002 (Aadhaar storage) is undecided.
- Activation documents step is superseded (X-26); its row pattern is still the best drawn required-document list.
- Attachment flags (certificate, passport, visa, bank proof, ticket, reimbursement bill, declaration proofs) are toggles with no file; whether each becomes a real upload (and under which file purpose) is not specified; the contract has only `employee_document`.
- Preview: only a placeholder ("The PDF opens here in the live product"); whether previews are rendered in-app (and with which sandboxing) is not specified; downloads use attachment disposition per OBJECT_STORAGE.
- Tab count "6" is hard-coded; no empty state for "no documents yet"; retention and deletion of documents wait for BR-DATA-001.
