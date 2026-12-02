# Design Inventory

Source: `docs/reference/design/`, exported 2 December 2026. Paths below are relative to that folder. The design is approved for layout and behaviour. Business values inside it are not approved.

## Completeness

| Item             | Result                                                                           |
| ---------------- | -------------------------------------------------------------------------------- |
| Screens          | `FACT` 67 rows in the screen mapping                                             |
| Screenshots      | `FACT` 386 PNG files. Every size listed in the mapping exists in light and dark. |
| Module specs     | `FACT` 15 files. Every spec named in the mapping exists.                         |
| Prototype source | `FACT` 48 HTML pages, for reference only                                         |
| Tokens and brand | `FACT` CSS variables, JSON tokens, logos, sign-in backgrounds and three PDFs     |
| Empty files      | `FACT` None                                                                      |

## Main requirements

All are `SOURCE`.

| Area           | Requirement                                                                                 | Path                                                  |
| -------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Stack          | Next.js App Router, Tailwind CSS, shadcn/ui, ReUI, lucide-react and next-themes             | `07-developer-handoff/design-implementation-guide.md` |
| Landing page   | Everyone lands on the employee portal                                                       | `05-interactions/navigation-flows.md`                 |
| Menus          | The union of the user's permission roles. Eight roles are defined, one of them optional.    | `05-interactions/navigation-flows.md`                 |
| Themes         | Light and dark, using the `--ac-*` variables                                                | `02-design-system/variables.css`                      |
| Font           | Inter, with Noto Sans Tamil as the fallback                                                 | `02-design-system/typography.md`                      |
| Accessibility  | WCAG 2.2 AA                                                                                 | `07-developer-handoff/accessibility.md`               |
| Mobile         | Sidebar becomes a sheet below 900px, and most tables become cards                           | `07-developer-handoff/responsive-behavior.md`         |
| Sensitive data | Identity and bank values are masked. Revealing one is a server request with an audit entry. | `07-developer-handoff/design-implementation-guide.md` |
| Project scope  | Clients, projects, assignments and timesheets only. No tasks, boards or Jira API.           | `06-modules/clients-projects.md`                      |

## Known gaps

The handoff lists its own gaps in `KNOWN-GAPS.md`. The ones that matter most:

- Mobile navigation is specified in text but not drawn.
- Only the timesheet has a designed mobile layout. Other small-screen screenshots are automatic reflows.
- Input borders fail the 3:1 contrast requirement. The proposed fix needs design sign-off (C1).
- Payslips and letters have on-screen previews, not print-ready templates.
- The prototype differs from the brief in places. The documents win over the prototype.

## Inconsistencies found

All are `FACT`. They need a ruling before the shared UI is built.

| Subject               | Statements                                                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Page title size       | `design-implementation-guide.md`: 20px, weight 700. `typography.md`: 24px, weight 600.                                |
| Breakpoint names      | `design-implementation-guide.md`: `desktop` 1280, `xl` 1440. `breakpoints.md`: `xl` 1280, `2xl` 1440.                 |
| Table date format     | `design-implementation-guide.md`: `02 Dec 2026`. `typography.md`: `2 Dec 2026`.                                       |
| Navigation source     | `navigation-flows.md` refers to `common.py`, which is not in the package. The menus are also listed in that document. |
| Organization features | The mapping has a companies screen but no invitation or organization-switching screen.                                |

`RECOMMENDATION` Use the dedicated design-system files (`typography.md`, `breakpoints.md`) over the summary in the implementation guide, and confirm this with design.

## Employee handbook in the prototype

`FACT` `08-prototype-source/Handbook.dc.html` contains nine chapters covering conduct, joining, working days, compensation, exits, leave, timesheets and internet use. It calls itself version 4.2 and names ACubetech Solutions Private Limited.

`QUESTION` Its origin is unverified. It may be copied from a real handbook with later edits by the designer. It must not be used as approved policy until REF-002 is resolved. Its conflicts are listed in [DISCOVERY_REPORT.md](DISCOVERY_REPORT.md).
