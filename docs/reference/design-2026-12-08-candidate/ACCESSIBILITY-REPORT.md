# Accessibility and contrast report: candidate r1 final refinement

- **Date:** 2026-12-08.
- **Target:** WCAG 2.2 AA, light and dark themes.
- **Status:** approved by the owner on 2026-12-08. The limits in §4 remain untested, and the focus behaviours in §4 are frontend implementation requirements.
- **No new colours or type sizes:** every change reuses an existing token.

## 1. Approved refinements and measured ratios

Ratios are computed with the WCAG relative-luminance formula from `02-design-system/variables.css`. They match the rendered values that `contrast-check.mjs` reads from the browser.

| # | Refinement | Token change | Light | Dark | Result |
| --- | --- | --- | --- | --- | --- |
| 1 | Dark destructive button | Text `--ac-primary-fg` in light; `--ac-card` in dark (existing correction kept) | White on `--ac-error` `#B42318`: **6.57:1** | `--ac-card` `#141414` on `--ac-error` `#F08B82`: **7.65:1** (white was 2.41:1) | Pass (4.5:1) |
| 2 | Control borders | `--ac-input` now aliases `--ac-muted`. Used by inputs, textareas, selects, search, code boxes, checkboxes, radios and the switch's off-track border | `#646467` on `--ac-card`: **5.90:1**; on `--ac-bg`: 5.50:1; on `--ac-surface-2`: 5.40:1 (was 1.47:1) | `#A3A3A3` on `--ac-card`: **7.30:1**; on `--ac-bg`: 7.75:1; on `--ac-surface-2`: 7.04:1 (was 1.52:1) | Pass (3:1) |
| 3 | Avatar initials | Text token per palette slot (component spec §12) | c1 10.00, c2 5.86, c3 4.96, c4 7.09, c5 10.73, c6 10.70 | c1 12.60, c2 7.44, c3 4.63, c4 6.70, c5 14.35, c6 11.37 | Pass (4.5:1); lowest 4.63:1 |
| 4 | Tooltip | `#1D1D1F` with white text becomes `--ac-popover`, `--ac-fg`, `--ac-border` and `--ac-shadow-pop` | **15.69:1** | **14.24:1** | Pass; no hard-coded colour |

Unchanged on purpose:

- **`--ac-border-strong` (1.47:1 light, 1.46:1 dark).** It stays on card, chip, option-card and secondary-button outlines. Those borders group content; the text or the radio circle identifies the control. Secondary buttons are identified by their text label (`--ac-fg`, 15.69:1).
- **Checked checkbox fill `--ac-primary`:** 5.86:1 light, 3.55:1 dark. The check mark on it is 5.86:1 and 5.19:1.
- **Focus ring `--ac-ring`:** 3.53:1 light, 5.82:1 dark.
- **Visual cost (KNOWN-GAPS E13).** In the dark theme the input borders look heavier than the approved look. `--ac-faint`, the next lighter neutral, fails at 2.24:1 and 2.84:1.

## 2. Automated checks run (headless Chrome 158, DevTools protocol, real key events)

The scripts are in `08-prototype-source/security/`. Their results are in `07-developer-handoff/accessibility-results/`.

| Check | Script | Scope | Result |
| --- | --- | --- | --- |
| Rendered text contrast (4.5:1, or 3:1 for large text) and control boundaries (3:1) | `contrast-check.mjs` | 21 pages × 2 themes, 3,150 element checks | **0 below threshold.** The first run found 8 option-card outlines at 1.32–1.47:1; see §1 for why they are grouping borders, and the radio circle passes. A later run found a dark link at 3.55:1 (`--ac-primary`), fixed by using `--ac-link` (8.33:1) |
| Keyboard order and focus visibility | `a11y-check.mjs` | 21 pages × 2 themes; up to 400 Tab presses per page; 944 tab stops in total | **0 findings.** The skip link is first on every shell page. Every stop shows a 2px focus outline or ring |
| DOM rules | `a11y-check.mjs` | Accessible names, labels, `href`, `aria-labelledby` and `aria-describedby` targets, `aria-invalid` with a linked error, duplicate ids, dialog name and `aria-modal`, heading order, `lang`, `th scope`, Tamil `lang="ta"` | **0 findings** after fixes. The first run found 6 tabs without `href`, 1 link without `href`, 8 dangling `aria-describedby` references, and 1 invalid field with no linked error; all fixed |
| Responsive and reflow | `responsive-check.mjs` | 22 pages (including the worst-case page) at 320, 390, 768 and 1440px | **0 findings**: no horizontal page overflow, and every target is at least 24px. Earlier runs found search inputs shorter than their box, one text link, and code boxes at 320px; all fixed |
| Impeccable detector | `impeccable detect` | CSS and 21 pages | 30 findings, all reviewed (DESIGN-REVIEW.md) |

## 3. Results by the brief's test areas

| Area | What was verified | How |
| --- | --- | --- |
| Keyboard navigation | Every control is reachable with Tab. Navigation items, tabs and links are real `<a href>`. Rows that open a sheet use `tabindex="0"` with `aria-haspopup="dialog"`. Option cards are native radios in a named radiogroup. | Automated Tab walk |
| Focus order | Skip link, then sidebar, then header, then page, as accessibility.md §2 requires. Order follows the DOM. | Tab walk order |
| Focus visibility | 2px `--ac-ring` outline with 2px offset (inset on nav items and tabs; on the wrapper for search fields and option cards). Visible in both themes. | Computed style at every stop |
| Dialogs and drawers | `role="dialog"` or `alertdialog`, `aria-modal="true"`, `aria-labelledby` pointing to the title, and a labelled close button. 18 dialogs across the pages. | DOM check. **Focus trap, Escape and focus return: specified, not implemented** in the static prototypes |
| Screen-reader labels | Icon buttons named; the account menu named with the user's name; avatars `aria-hidden`; state frames named "State: …"; breadcrumb and main navigation landmarks; table captions; `lang="en-IN"` with Tamil spans `lang="ta"` | DOM check. **Not heard through a screen reader** |
| Form error announcements | `aria-invalid="true"`, error text linked by `aria-describedby` with `role="alert"`, and an error summary note (15-01). Reason fields are textareas with a counter. | DOM check. Moving focus to the first error on submit is specified, not implemented |
| Status and notifications | Success notes `role="status"`, errors `role="alert"`, table footers `role="status"` for counts. 37 live regions. | DOM check. Announcement timing **not verified with assistive technology** |
| Responsive security workflows | 04-01 to 04-09, 01-10, 15-01, 16-03 to 16-06 at 320, 390, 768 and 1440px. Tables become labelled cards below 640px; settings and the editor collapse to one column; the code boxes fit 320px. | Automated overflow check plus screenshots at 390, 768 and 1440 |
| English and Tamil | Tamil names render through Inter, then the Noto Sans Tamil fallback, with line height 1.50–1.54 and no clipping. Tamil text is wrapped in `lang="ta"` automatically. Type sizes 12–26px, all from typography.md. | Responsive script and screenshots. Tamil UI translation is not approved (E6) |

## 4. Limits: not performed

The items below were **not** done, and no result is claimed for them:

- **Screen readers:** NVDA, JAWS, VoiceOver and TalkBack were not used.
- **Devices:** no physical phone or tablet; mobile widths were emulated in headless Chrome.
- **Display settings:** no 200% or 400% browser zoom, and no Windows High Contrast or forced colours.
- **Behaviour in the prototypes:** focus trapping, Escape to close, focus return to the trigger, focus moving to the first error, and arrow keys in tabs and radiogroups. The pages are static, so these behaviours are specified for Prompt 07 but not built. Native radios get arrow keys from the browser.
- **Imported screens:** the 2026-12-08 import's `.dc.html` screens cannot be rendered without `support.js` (E7); they were reviewed through their specifications only.
