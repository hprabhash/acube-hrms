# Design review (candidate r1)

> **Outcome:** the owner approved candidate r1 as the current design reference on 2026-12-08, with limitations (`.project/design-handoff-2026-12-08/CANDIDATE_R1_APPROVAL.md`). This record is kept as it was at the time of review.

**Date:** 2026-12-08. **Process:** the frontend standard (`docs/engineering/FRONTEND_UI_ENGINEERING_STANDARD.md`):
- step 14, Impeccable `audit`;
- break-ui with worst-case data;
- browser verification with headless Chrome;
- token, typography and contrast scans.

**Scope (first pass):** the 16 candidate prototypes and `acube-proto.css`. The final refinement adds 5 screens (see below). The imported 2026-12-08 screens were reviewed through their specifications only: their `.dc.html` sources need the missing `support.js` and cannot be rendered (KNOWN-GAPS E7).

## Results

| Check | Method | Result |
| --- | --- | --- |
| Visual consistency | Every page in the shell, header card, boxed tables, panels, pills and sheets of the approved components | Pass. No new component, palette or font |
| Responsiveness | 16 pages × 1440, 768 and 390px. Mobile captured at true 390px width through an iframe host, because headless Chrome will not lay out below 500px | Pass after fixes: mobile table cards, 04-01 grid collapse, auth panel |
| Accessibility | Landmarks, breadcrumb, `aria-current`, `role=dialog` and `alertdialog`, `role=alert` on errors, labelled icon buttons, radio roles with `aria-checked`, screen-reader "Unread", heading order, reduced motion | Pass after fixes: heading levels, footer avatar contrast |
| Contrast (WCAG 1.4.3) | Token pairs computed in light and dark | Text and pills pass AA in both themes. Two findings: dark destructive button (fixed in candidate; sign-off needed), avatar palette (recorded) |
| Non-text contrast (1.4.11) | Control borders | 1.47:1. Known gap C1, unchanged and awaiting sign-off |
| English and Tamil | `LOCALISATION.md`; Tamil names at both widths and themes | English inventory produced (664 strings; 899 after the final refinement). Tamil renders correctly. Tamil UI translation not approved |
| Typography minimum | Scan of every `font-size` in the CSS and HTML | Pass: smallest 12px; sizes used are 12, 13, 14, 15, 16, 20, 24 and 26 (all in typography.md) |
| Token compliance | Scan for hex, `rgb()`, `hsl()` and named colours | Pass: 0 literals; every colour is a `--ac-*` token |
| Navigation | Users & roles tabs; platform Companies tabs; no new sidebar items | Pass |
| Permission-aware states | Each screen shows enabled, request-approval, disabled-with-reason, hidden and restricted variants (PERMISSION-MATRIX.md "Showing actions") | Pass |
| Security completeness | 17 workflows against design v16 11.1 to 11.17 (`06-modules/security-and-access.md`) | All 17 designed; readiness table in §18 |

## Impeccable audit

The detector ran over `acube-proto.css` and the 16 pages. It reported 62 findings before the fixes and 28 after. Each was verified in context.

| Finding | Verdict |
| --- | --- |
| Footer avatar text `--ac-muted` on primary, 1.0:1 (every page) | **Real, P1.** Fixed |
| `<h1>` followed by `<h3>` in sheets and dialogs (6 pages) | **Real, P2.** Fixed |
| White initials on `--ac-c3`, 3.2:1 (advisory) | Real. Approved palette; design decision recorded |
| Disabled radio options at 2.5:1 and 4.2:1 | Not a defect: disabled controls are exempt (WCAG 1.4.3) |
| Overused font (Inter) | The approved typography wins (`typography.md`) |
| Thin border with wide shadow | The approved panel shadow token wins |
| Boxed table children flush with the border | Approved boxed-table pattern (§29) |
| Nested cards (01-10 state frame) | Annotation frame around a card, not part of the screen |

**Health score:**

| Dimension | Score |
| --- | --- |
| Accessibility | 3 |
| Performance | 4 (static pages) |
| Theming | 4 |
| Responsive | 3 |
| Integrity | 3 |
| **Total** | **17/20 (Good)** |

Remaining work belongs to design decisions (C1, avatar palette, dark destructive button), not to the prototypes.

## break-ui

The worst-case page is `08-prototype-source/security/zz-worst-case-04-02-04-04.html`, with `#worst`, `#empty` and `#one` states; add `&dark` for the dark theme. It is a review aid only and is not in `SCREENS.md`.

Worst-case values:
- long Polish and Tamil names;
- a 64-character email;
- a 62-character role name;
- 9 branches;
- version 1,284 and 1,284 pending requests;
- a 500-character reason;
- the empty and single-item states.

| # | Severity | Field | What happens | Resolution |
| --- | --- | --- | --- | --- |
| 1 | Broken | Reject reason (500 characters) | Text spills out of the single-line field over the dialog | Spec: multi-line textarea, 96–200px, with counter (`security-and-access.md` §0.8) |
| 2 | Ugly | Request time | Wraps onto two lines in the desktop table | Spec: dates never wrap |
| 3 | Fragile | Tab row at 390px | Clipped with no scroll hint | Spec: edge fade |

**Held up:**
- Tamil text and initials;
- the unbreakable email;
- long role names;
- 9 chips;
- the empty state;
- the singular "1 holder";
- mobile card layout.

## Final refinement review (2026-12-08)

**Scope:**
- 21 candidate pages: the 16 earlier ones plus 04-08, 04-09, 15-01, 16-05 and 16-06;
- the candidate token copy and `acube-proto.css`.

| Check | Result |
| --- | --- |
| Dark destructive button | `--ac-card` on dark `--ac-error`: 7.65:1. Light: 6.57:1. Pass |
| Control boundaries (1.4.11) | `--ac-input` → `--ac-muted`: 5.90:1 light, 7.30:1 dark. Rendered check: 0 boundaries under 3:1. Pass |
| Avatar initials | Lowest pair 4.63:1 (dark c3). Pass |
| Tooltip | Popover tokens, 15.69:1 and 14.24:1. No hard-coded colour remains. Pass |
| Token compliance | No new colour, font or type size. Pass |
| Keyboard, focus, DOM and responsive | `a11y-check.mjs`, `contrast-check.mjs` and `responsive-check.mjs` report 0 findings after fixes. Limits are in `ACCESSIBILITY-REPORT.md` §4 |
| New patterns | None. The new screens reuse the shell, header card, boxed tables, notes, sheets, dialogs, option cards and the code input |

**Impeccable detector, rerun:** 30 findings, each verified.

| Findings | Verdict |
| --- | --- |
| 21 × overused font (Inter) | Approved typography wins |
| 4 × thin border with wide shadow | Approved panel shadow |
| 1 × boxed-table children flush with the border | Approved §29 pattern |
| 4 × low contrast (2.5:1 and 4.2:1) | Disabled option cards at 60% opacity in 04-03 and 04-05. Exempt under WCAG 1.4.3, same verdict as before |

No real defect remained. The health score stays **17/20**: accessibility moves from 3 to 4, integrity stays 3 because of open contract gaps, and responsive stays 3 because reflows aren't approved mobile designs.

**break-ui:** `zz-worst-case-04-02-04-04.html` was regenerated with the new helpers; no new breaks. The new screens were checked at 320px through the responsive script: code boxes fixed, no overflow.

## Codex review

### Earlier pass (2026-12-08)

Codex findings 1–6 are applied (CORRECTIONS.md, final refinement, items 7–12). Items 7 and 8 were contrast items and are now resolved by the token refinements.

### Final refinement pass (read-only, via the Codex runtime)

Nothing was modified by Codex. Its report did not quote authority text for every item, so each finding was checked by hand against v16, the contract and the decision log.

| Codex finding | Assessment | Action |
| --- | --- | --- |
| Platform enrolment code is presented as a contract requirement | **Not accepted.** v16 11.6 says `platform_start_totp_enrolment` "requires that enrolment token". The candidate presents it as a design rule, with the contract parameter recorded as missing (E10) | None |
| D-8 is misapplied to role edits | **Not accepted.** v16 D-8: "The editor must hold effective `may_assign` for each changed code". 11.12 B checks D-8 | None |
| Approver exclusion of approved-but-inactive holders isn't grounded | **Not accepted.** v16 11.12 B: "holds neither the role nor an approved-but-inactive grant of it" | None |
| "Re-send revokes the earlier link" isn't a general rule | **Not accepted.** Contract `inviteEmployee`: "Re-sending revokes the earlier invitation." v16 11.12 C: "revokes the open invitation first" | None |
| Disabled input text uses `--ac-faint` | Inherited from the approved spec. Disabled text is exempt (1.4.3), and placeholders use `--ac-muted`. Not a defect | Recorded |
| Settings defaults overstated as approved | **Not accepted.** BUSINESS_RULE_DECISIONS BR-SEC-001: "Approved … the ADR-007 values, as configurable per-organization defaults". The ADR-007 table matches the values shown. Two-step for privileged roles is approved (line 101) | None |
| C1 and E5 read as resolved before approval | **Accepted** | Relabelled "Proposed in candidate r1; not approved until the owner approves the candidate" |
| Settings readiness "Ready for Prompt 07" with minimums pending | **Accepted** | §18 row 22 is now *Partly ready* |
| Accessibility claims | Codex found no overclaim. The limits are stated in `ACCESSIBILITY-REPORT.md` §4 | None |
| No platform view-as or tenant data; no unapproved settings; X-28 correctly open | Confirmed | None |

## What was not run

- **Physical devices and screen readers:** not used; see `ACCESSIBILITY-REPORT.md` §4.
- **Imported screens:** the `.dc.html` screens can't be rendered (E7).
