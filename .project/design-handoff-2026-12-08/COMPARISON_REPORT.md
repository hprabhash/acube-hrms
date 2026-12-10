# Design handoff comparison: 2026-12-02 and 2026-12-08

- **Date:** 2026-12-08.
- **Status:** import staged for the owner's review. Nothing in `docs/reference/design/` was changed.
- **Source:** `ACUBE-DESIGN-HANDOFF_2026-12-08.zip`, 43.2 MB, 543 entries (525 files and 18 folders), all under one root folder, `ACUBE-DESIGN-HANDOFF/`.
- **Staged at:** `docs/reference/design-2026-12-08/`, a byte-for-byte copy of that folder (verified with `diff -r`).
- **Compared with:** `docs/reference/design/`, the 2026-12-02 handoff, which is tracked in git at commit `991cd9e` (482 files).

Related documents: [change-impact matrix](CHANGE_IMPACT_MATRIX.md), [traceability](TRACEABILITY.md), [Prompt 07 dependencies](PROMPT07_DEPENDENCIES.md), [conflicts and gaps](CONFLICTS_AND_GAPS.md).

## 1. Archive safety

| Check | Result |
| --- | --- |
| Path traversal (`..`, absolute paths, drive letters) | None |
| Symbolic links or special entries | None (525 regular files, 18 folders) |
| Executables | None. File types: 426 PNG, 50 HTML, 34 Markdown, 5 SVG, 3 PDF, 3 CSV, 2 WebP, 1 JSON, 1 CSS |
| Scripts | The 50 prototype pages contain inline scripts and reference `./support.js`, which is not shipped, the same as in the 2026-12-02 package. Nothing was opened or run |
| External references | Google Fonts on every prototype page; links to learning sites (Udemy, AWS Skill Builder, Pluralsight, Microsoft Learn), `claude.ai` and `portal.acubetechnologies.in` as mock content |
| Secrets | None. The pattern hits were the UI label "Masked secret field" and handbook legal text ("trade secrets") |
| Personal data | Mock names and work-style emails in prototype content, as in the 2026-12-02 package |

## 2. Is the package complete?

Yes, against its own manifest. It is a **complete re-export**, not a partial update.

| Item | 2026-12-02 | 2026-12-08 | Check |
| --- | --- | --- | --- |
| Screens (`screen-to-feature-mapping.csv`) | 67 | 75 | 75 rows; no duplicate screen IDs |
| Screenshots | 386 PNG | 426 PNG | Every size listed per screen exists in light and dark; 426 expected, 426 present, 0 missing |
| Prototype pages | 48 | 50 | Every page named in the mapping is present |
| Module specs | 15 | 15 | Every spec named in the mapping is present |
| Component specs | 26 sections | 34 sections | §22 updated; §27–34 new. `component-catalog.pdf` still shows the 2026-12-02 set (the handoff says so itself) |
| Root files | 5 | 6 | `CHANGELOG.md` added |

## 3. File-level comparison

| Category | Count | Detail |
| --- | --- | --- |
| Unchanged (byte-identical) | 26 | All of `01-brand/` and `02-design-system/` (tokens, `variables.css`, typography, spacing, breakpoints and both PDFs), `component-catalog.pdf`, three `05-interactions/` documents (interactions, form validation, loading and error states), four `07-developer-handoff/` documents (implementation guide, responsive behaviour, accessibility, shadcn/ReUI mapping), `06-modules/notifications.md`, `TimesheetMobile.dc.html`, `TOKENS-AND-ASSETS.md` and one screenshot (`13-02_timesheet-mobile-layout.png`, mobile light) |
| Changed in place | 444 | 373 screenshots (all re-exported), 48 prototype pages, 14 module specs, 3 component files, 1 interaction document (`navigation-flows.md`), `screen-to-feature-mapping.csv`, `README.md`, `SCREENS.md`, `KNOWN-GAPS.md`, `HANDOFF-COMPLETENESS-REPORT.md` |
| Renamed (old name only in 2026-12-02) | 12 | `01-02_my-profile-at-a-glance.png` became `01-02_my-profile-overview.png`; `01-03_my-profile-bank-ids-travel.png` became `01-03_my-profile-bank-ids.png` (6 sizes and themes each) |
| New | 55 | 40 screenshots for 8 new screens, `08-prototype-source/Activate.dc.html` and `ITApprovals.dc.html`, the 12 renamed screenshots under their new names, `CHANGELOG.md` |
| Removed with no replacement | 0 | — |

Screen IDs are unchanged. No screen was removed.

### Text changes (changed lines, both sides)

`06-modules/payroll.md` 67, `employee-portal.md` 56, `component-specifications.md` 50, `HANDOFF-COMPLETENESS-REPORT.md` 36, `tax-declarations.md` 35, `hr.md` 30, `assets.md` 26, `loans.md` 23, `approvals.md` 16, `leave.md` 16, `settings-and-admin.md` 15, `SCREENS.md` 14, `screen-to-feature-mapping.csv` 12, `timesheets.md` 12, `README.md` 11, `organization.md` 10, `attendance.md` 9, `component-inventory.csv` 8, `clients-projects.md` 6, `KNOWN-GAPS.md` 2, `navigation-flows.md` 2, `reports.md` 2, `08-prototype-source/README.md` 2.

## 4. Design system, tokens and approved direction

| Requirement | Finding |
| --- | --- |
| Semantic tokens, palettes, light and dark themes | Unchanged: `design-tokens.json` and `variables.css` are byte-identical. New component text uses the existing `--ac-*` tokens, except the hard-coded "white" hover tile and icon in the sidebar (X-30) |
| English and Tamil type scale | `typography.md` is unchanged (Inter, with Noto Sans Tamil as the fallback). New component sizes depart from it (X-29) |
| Spacing and breakpoints | Unchanged. The open breakpoint and title conflicts X-19, X-20 and X-21 remain |
| shadcn/ui and ReUI, Tailwind | `shadcn-reui-component-mapping.md` is unchanged. §27–34 are compositions of existing primitives (Card, Tabs, Table, Radio) |
| Responsive, mobile-first | New screens are exported at desktop, tablet and mobile, except 02-05 and 02-06 (desktop only, like 02-04) |
| Navigation and information architecture | Unchanged, apart from IT admin › Approvals, which now opens 05-04 IT approvals |
| Accessibility (WCAG 2.2 AA) | `accessibility.md` is unchanged. The 11.5px sub-lines (§28) break the type scale's 12px minimum for text people read (X-29) |

## 5. Security workflows

The 2026-12-08 handoff contains **no design** for the Prompt 06 workflows: delegation (`use` and `may_assign`), branch-scoped assignment, sensitive-change approval, role-change requests, account-action approval, restricted actors, the second administrator, first-admin re-issue, company suspension requests, or the two-step recovery clearance. A search of every Markdown and CSV file found none of these concepts; the only "clearance" is exit clearance and the only "delegation" is an approver's out-of-office delegate. Screen 04-01 (Users, roles and permissions) is unchanged and still shows a module-by-action matrix with no `may_assign` or branch scope.

New material that touches security: 16-03 Account activation, the "View as" support view, tenant billing and branding, and IT approvals. All four conflict with approved decisions or depend on unapproved rules ([conflicts and gaps](CONFLICTS_AND_GAPS.md)).

## 6. Recommendation on the permanent location

The handoff's own README says "Place this folder at `docs/reference/design/`". AGENTS.md and 16 repository documents refer to that path as the approved design.

| Option | Effect |
| --- | --- |
| **A. Promote in place (recommended, needs your approval).** Replace the contents of `docs/reference/design/` with the 2026-12-08 handoff, and keep the 2026-12-02 handoff at `docs/reference/design-archive/2026-12-02/` | Every existing link keeps working and resolves to the current design; history is kept in the repository and in git. Updates needed: the two renamed screenshot names (no repository document links to them) and three documents that quote "67 screens" or "386 PNG files" (`docs/product/PRD.md`, `.project/DISCOVERY_REPORT.md`, `.project/DESIGN_INVENTORY.md`) |
| B. Keep both side by side (current staged state) | No existing file changes, but repository documents keep pointing at the older design, and the two copies cost about 105 MB |

Either way, the conflicts in [CONFLICTS_AND_GAPS.md](CONFLICTS_AND_GAPS.md) keep their status: approved business and security decisions, and design v16, override the handoff wherever they disagree.
