# Design handoff 2026-12-08: candidate r1 (approved current reference)

**Status: approved by the owner on 2026-12-08 as the current design reference, with limitations** (`.project/design-handoff-2026-12-08/CANDIDATE_R1_APPROVAL.md`).
- The 2026-12-02 handoff in `docs/reference/design/` is kept unchanged as history.
- The imported 2026-12-08 handoff (`docs/reference/design-2026-12-08/`) is kept byte-for-byte.
- This folder is an **overlay**: a file here replaces the file at the same path in the import. Every other file is inherited from the import unchanged.

Neither original handoff was modified.

**Limitations of the approval:**
- Screens without an approved API operation or permission decision are design references only. This applies to the role editor (E8), invitation revocation (E9), first platform enrolment (E10) and the Stage D screens.
- Settings 15-01 is partly ready.
- No deferred feature is authorised.
- Screen readers, physical devices, 200% zoom and High Contrast mode are untested.
- Focus trapping, focus return and first-error focus are frontend requirements.

## Contents

| Path | What |
| --- | --- |
| `CORRECTIONS.md` | X-23 to X-33, the validation fixes, and the **final refinement change list** |
| `ACCESSIBILITY-REPORT.md`, `07-developer-handoff/accessibility.md`, `07-developer-handoff/accessibility-results/` | Contrast ratios for the four approved refinements, automated keyboard, DOM, contrast and responsive results, and what was not tested |
| `X28-ROUTE-COMPARISON.md` | Route comparison for X-28; X-28 stays open for the owner |
| `02-design-system/variables.css`, `design-tokens.json` | Token copies with one change: `--ac-input` aliases `--ac-muted` |
| `06-modules/security-and-access.md` | 17 security workflows plus the role editor, invitation administration, platform sign-in and security settings (§19–22), and readiness |
| `PERMISSION-MATRIX.md` | Codes, rights, scope, checks and approval per screen action; undecided codes named |
| `06-modules/notifications.md` | Notification centre, with security types pending approval |
| `LOCALISATION.md`, `LOCALISATION-STRINGS.csv` | English inventory; Tamil rendering check; Tamil UI not approved |
| `DESIGN-REVIEW.md` | Impeccable audit, break-ui, contrast, typography, tokens, responsive, and the Codex reviews with assessments |
| `04-components/component-specifications.md`, `component-catalog.pdf` | Corrected spec (X-29, X-30) and the PDF regenerated from it (X-31) |
| Other `06-modules/*.md`, `05-interactions/navigation-flows.md` | Corrected module specs and security journeys (§6a) |
| `SCREENS.md`, `07-developer-handoff/screen-to-feature-mapping.csv`, `KNOWN-GAPS.md` | Screen list with candidate status; open items E1 to E13 |
| `03-screenshots/{desktop,tablet,mobile}/{light,dark}/*-c1.png` | 21 screens × 6 = 126 PNGs |
| `08-prototype-source/security/` | Generator (`build.py`), styles (`acube-proto.css`, tokens only), catalogue builder (`catalog.py`), worst-case page (`stress.py`), checks (`a11y-check.mjs`, `contrast-check.mjs`, `responsive-check.mjs`; Node 22 or later and Chrome) |

## Rebuild

From `08-prototype-source/security/`:

1. `python build.py --render` writes the pages and screenshots. It needs Chrome and Pillow.
2. `python catalog.py` writes the PDF.
3. `python stress.py` writes the worst-case page.
4. `node a11y-check.mjs`, `node contrast-check.mjs` and `node responsive-check.mjs` re-run the checks. Add `--json <file>` to save the results.

The prototypes load the Inter and Noto Sans Tamil fonts from Google Fonts, as the handoff does.

## Labels used on screens

| Label | Meaning |
| --- | --- |
| "State: …" | Annotation frame, not UI |
| "name pending" | A Stage D audit name awaiting approval |
| "Illustrative" | Example value or title |
| "from the server" | A lifetime value that is undecided |
| "Pending a contract operation" | No API yet |

Sample people and companies are synthetic, using `@ats.example` and `@tamilbytes.example` addresses.
