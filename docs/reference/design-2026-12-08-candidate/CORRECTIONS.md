# Corrections log (candidate r1)

Each correction is marked in place with "candidate r1" and its conflict ID. The imported handoff (`docs/reference/design-2026-12-08/`) and the approved handoff (`docs/reference/design/`) are unchanged.

| ID | Correction | Where | Result |
| --- | --- | --- | --- |
| X-23 | "View as" removed. No support view or tenant-data access from the platform | `06-modules/organization.md`, `settings-and-admin.md`, `SCREENS.md` (02-04, 15-02), mapping CSV | Resolved in candidate |
| X-24 | Billing deferred and unapproved: no screen, API dependency, rule or navigation. 02-05 kept as an archive in the import | `organization.md`, `SCREENS.md`, mapping CSV | Deferred |
| X-25 | No tenant identity or branding before sign-in; no enumeration; sign-in unchanged. 02-06 kept as an archive. The acceptance page names the company only after `inspectInvitation` validates the token | `organization.md`, `settings-and-admin.md`, 16-03-c1 | Branding deferred; the boundary is resolved |
| X-26 | Activation becomes one-step token acceptance (password or Google). No 6-digit code; no Aadhaar, bank or document collection; privileged two-step enrolment; second-admin invitation 72 h; ordinary lifetime from the server (undecided) | `settings-and-admin.md`, `security-and-access.md` §8, 16-03-c1, KNOWN-GAPS C8 | Resolved in candidate |
| X-27 | Manager → IT → Finance chain removed; 05-04 not approved; access requests never grant ACUBE roles; no alternative invented | `approvals.md`, `assets.md`, `navigation-flows.md`, `SCREENS.md`, mapping CSV | Resolved in candidate (rules deferred) |
| X-28 | **Resolved (owner decision, 2026-12-08):** `/me/payroll` (tabs `ytd`, `decl`, `proofs`) and `/me/projects`. `/payroll?tab=…` for employee views and `/projects/mine` are superseded | `navigation-flows.md` §7, `payroll.md`, `screen-to-feature-mapping.csv`, `X28-ROUTE-COMPARISON.md`, KNOWN-GAPS E1 | **Resolved** |
| X-29 | Typography: table headers, pills, nav group labels and tags 11–10px → 12px; chart axes 12px; H1 600; stats 20px and 12px sub-line; caption 12px. No new sizes | `04-components/component-specifications.md` §9, §11, §22, §24, §27, §28, §30 | Resolved in candidate |
| X-30 | Hard-coded white → `--ac-card` and `--ac-border` (hover tile, section step) and `--ac-primary-fg` (selected icon, badges, destructive text, initials). Checked in light and dark | Component spec §1, §11, §12, §22, §32; `acube-proto.css` | Resolved; tooltip `#1D1D1F` predates this work and has no token (E5) |
| X-31 | `component-catalog.pdf` regenerated from the candidate component specification | `04-components/component-catalog.pdf` | Resolved in candidate |
| X-32 | Sample values labelled illustrative | `leave.md`, `loans.md`, `payroll.md`, `approvals.md`, KNOWN-GAPS C7 | Resolved in candidate |
| X-33 | Reset by single-use emailed link (16-04-c1). Discrepancy with the PRD and the prototype recorded; contract unchanged | `settings-and-admin.md`, `SCREENS.md` | Resolved in candidate; the PRD wording is still to be aligned by the owner |

## Defects found by validation and fixed in the candidate prototypes

| Finding | Fix |
| --- | --- |
| Sidebar-footer avatar initials inherited `--ac-muted` (1.0:1 on primary) | `.side-foot .avatar` uses `--ac-primary-fg` |
| White on dark `--ac-error` destructive button: 2.41:1 | Dark theme uses `--ac-card` text: 7.65:1. **The approved spec has the same pairing; design sign-off needed** |
| Sheet and dialog titles skipped a heading level | `<h2 class="h3">` |
| 04-01 grid did not collapse on mobile (inline style beat the media query) | Responsive class |
| Mobile tables overflowed horizontally | Card layout with stacked labels; chips wrap |
| Auth brand panel stretched to the full height of the page | Sticky, viewport-height panel |

## Not changed (needs a decision)

| Item | Why |
| --- | --- |
| ~~Control borders at 1.47:1~~ | Addressed by the final refinement below (`--ac-input` → `--ac-muted` alias) |
| ~~Avatar palette with white initials~~ | Addressed by the final refinement below (per-slot text token; palette unchanged) |
| typography.md still lists 11px overline and 10px micro rows | Inherited unchanged; the candidate applies the 12px minimum in the component spec and prototypes. The owner decides whether typography.md is amended |
| Original `.dc.html` prototypes | They need `support.js`, which is not shipped, so they cannot be re-rendered. Their screenshots are corrected in the specs, not re-exported |

## Final refinement (2026-12-08): exact list of changes

Owner-approved refinements 1 to 5. Every change is inside `docs/reference/design-2026-12-08-candidate/` unless marked *project*. None of these changes touches the original 2026-12-02 handoff, the 2026-12-08 import, application code, the database, migrations or the API.

**Accessibility tokens (no new colour or type size)**

1. `02-design-system/variables.css` and `design-tokens.json`: **new candidate copies.** The only change: `--ac-input` aliases `--ac-muted` in both themes. The prototypes now load this copy.
2. `acube-proto.css`:
   - per-slot avatar text tokens, light and dark;
   - `.tooltip` uses popover tokens;
   - the search box border uses `--ac-input`;
   - the dark destructive button keeps `--ac-card` text;
   - new styles for real inputs, textareas, option-card radios, checkboxes and one-time-code boxes;
   - skip link, focusable rows and focus rings;
   - layout classes `.grid3`, `.settings` and `.setnav`, and `.gapnote`;
   - mobile code boxes sized 32–44px; the auth link uses `--ac-link`.
3. `04-components/component-specifications.md`:
   - §1 destructive text per theme;
   - §2 `--ac-input` alias;
   - §5 switch off-track border, option-card and checkbox boundaries;
   - §12 avatar table;
   - §13 tooltip on popover tokens.
4. `07-developer-handoff/accessibility.md`: **new candidate copy.** §1 contrast rows replace the C1 gap; adds a §2 prototype conformance note.

**Prototype accessibility (defects found and fixed)**

5. `build.py` helpers:
   - real `<input>` and `<textarea>` elements with `<label for>`, `aria-invalid`, and `aria-describedby` with `role="alert"`;
   - native radios in named radiogroups;
   - `<a href>` for nav items and tabs;
   - a skip link, `<header>`, `<main id="main">` and `nav aria-label="Main"`;
   - dialogs with `aria-modal` and `aria-labelledby`;
   - `th scope` and captions; focusable rows that open sheets;
   - success notes `role="status"`;
   - automatic `lang="ta"` on Tamil text; `lang="en-IN"`;
   - accessible one-time-code inputs; sidebar initials taken from the signed-in user.
6. Fixes from the automated checks: 7 links without `href`; 8 dangling `aria-describedby` references; 1 invalid field with no error; search inputs shorter than 24px; code boxes at 320px; a dark link at 3.55:1.

**Content fixes (Codex findings 1–6, earlier review)**

7. 04-05: "Clear recovery protection" explains *protected now* (including pending requests) and the second approval. Spec §9 now describes `clear_protection`.
8. 04-02 and spec §4: revoking has no second approval but still needs may assign; D-3 and dominance apply. 04-01: the same for removing a code.
9. 04-01 and spec §3: the role-change approver holds neither the role nor an approved-but-inactive grant of it.
10. 01-05 and spec §17: "Security alerts are mandatory" becomes the contract's example; security types are pending, and the row is labelled illustrative.
11. Spec §18: notification readiness lowered to *partly ready* (NOTIF-005 is proposed).
12. 01-10 and spec §11: a new "attempt started" state. Step A notifies the person and the admin-equivalent users.
13. 04-01, 04-03, 04-04 and 15-03: invented custom roles ("Branch HR", "Project coordinator") replaced by default roles. The "New custom role" button removed (custom roles are a later decision, ADR-008).

**New coverage**

14. 04-08 role editor, spec §19.
15. 04-09 invitation administration, spec §20.
16. 16-05 platform sign-in and 16-06 platform session, spec §21.
17. 15-01 settings, security section only, spec §22.
18. Readiness rows 19–22 added.
19. `PERMISSION-MATRIX.md`: rows for 04-08, 04-09, 15-01 and 16-05.
20. `SCREENS.md` and `screen-to-feature-mapping.csv`: 5 new screens. Their routes are left "undecided (Prompt 07)".

**Reports and verification**

21. New: `X28-ROUTE-COMPARISON.md`, `ACCESSIBILITY-REPORT.md`, and `07-developer-handoff/accessibility-results/*.json`.
22. New scripts: `a11y-check.mjs`, `contrast-check.mjs` and `responsive-check.mjs`.
23. Updated: `KNOWN-GAPS.md` (C1, E1, E3 and E5; new E8–E13), `DESIGN-REVIEW.md` and `README.md`.
24. Regenerated: `LOCALISATION-STRINGS.csv` (899 strings, still `tamil = not approved`), 126 screenshots (21 screens × 3 sizes × 2 themes), `04-components/component-catalog.pdf`, and `zz-worst-case-04-02-04-04.html`.
25. *Project:* `.project/design-handoff-2026-12-08/TRACEABILITY.md` and `PROMPT07_DEPENDENCIES.md` §12, plus a pointer on X-28 in `.project/CONFLICT_REGISTER.md`. X-28 stays Open.
