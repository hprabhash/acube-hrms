# X-28 route comparison: employee payroll, tax and projects

**Status: resolved (owner decision, 2026-12-08).**

**Canonical routes:**
- My payroll: `/me/payroll`;
- My projects: `/me/projects`.

**Applied in the current reference:**
- employee payroll tabs are query parameters: `/me/payroll?tab=ytd`, `?tab=decl`, `?tab=proofs`, as in navigation-flows §7. The tab keys come from the existing route references;
- `/payroll?tab=…` for employee views is **superseded**;
- `/projects/mine` is **superseded**.

Superseded forms remain only in the historical 2026-12-02 and 2026-12-08 handoffs, which are not edited.

The comparison below is kept as the decision record.

## Why it can't be settled from approved references

The two parts of the approved 2026-12-02 handoff disagree with each other:
- its screen mapping (`docs/reference/design/07-developer-handoff/screen-to-feature-mapping.csv`) uses `/me/payroll` and `/me/projects`;
- its navigation flows (`docs/reference/design/05-interactions/navigation-flows.md` §7, "URL structure (recommended)") use `/payroll?tab=decl` and `/projects/mine`.

The 2026-12-08 import adds two more forms: `/payroll?tab=ytd` and `/payroll?tab=proofs`.

There is nothing else to decide by:
- the contract has no payroll or tax operations, because payroll is blocked until the rules are approved;
- the web app has only a placeholder page (`apps/web`), so no route is in use.

## Comparison

| Existing route (approved 2026-12-02 mapping) | Candidate route (other references) | Affected screen | Navigation location (navigation-flows §4) | Existing contract references | Canonical route (owner decision, 2026-12-08) |
| --- | --- | --- | --- | --- | --- |
| `/me/payroll` | — | 08-11 My payroll · overview (9-tab hub) | My records → Payroll | None: payroll is blocked. Self-service operations use `/me/*` (`/me/profile`, `/me/sessions`, `/me/bank-accounts`, `/me/assignments`) | `/me/payroll` |
| None (screen added in the 2026-12-08 import) | `/payroll?tab=ytd` (import mapping) | 08-14 My payroll · year to date | My records → Payroll, "Year to date" tab | None | `/me/payroll?tab=ytd` |
| `/me/payroll` (tab `decl` in the mapping's state column) | `/payroll?tab=decl` (navigation-flows §7) | 09-01 Tax declaration (Form 124) | My records → Payroll, "Declaration" tab | None | `/me/payroll?tab=decl` |
| None (screen added in the 2026-12-08 import) | `/payroll?tab=proofs` (import mapping; the state column says `proof`) | 09-04 Investment proofs (employee upload) | My records → Payroll, "Proofs" tab | None | `/me/payroll?tab=proofs` (the tab key, `proof` or `proofs`, also needs a decision) |
| `/me/projects` | `/projects/mine` (navigation-flows §7) | 12-03 My projects | My workspace → My projects | `listMyAssignments` at `GET /me/assignments` ("My projects", PRJ-004). The admin collection is `/projects` | `/me/projects` |
| — | `/payroll/runs/2026-11` (navigation-flows §7; mapping `/payroll/runs/[month]`) | 08-01 Payroll run (HR) | Payroll (HR section) | None | Unchanged. Listed because it shares the `/payroll` prefix with the candidate employee routes |

## Reasoning (recorded before the decision)

1. `/me/*` is the contract's existing self-service namespace. `/me/assignments` is already the "My projects" operation.
2. `/me/payroll` and `/me/projects` are what the approved 2026-12-02 mapping uses.
3. Putting employee views under `/me` keeps them apart from HR's `/payroll/runs/*` and `/projects/*`. Menus and route guards then follow permission codes rather than one shared prefix.
4. Tabs stay query parameters (`?tab=`), as navigation-flows §7 requires.

## Decision

The owner chose the `/me/...` forms (option a) on 2026-12-08.

**Updated:**
- `05-interactions/navigation-flows.md` §7;
- `07-developer-handoff/screen-to-feature-mapping.csv` (08-14, 09-01, 09-04);
- `06-modules/payroll.md`, `SCREENS.md`, `CORRECTIONS.md` and `KNOWN-GAPS.md` E1;
- `.project/CONFLICT_REGISTER.md`, `CONFLICTS_AND_GAPS.md` and `CHANGE_IMPACT_MATRIX.md`.

Payroll routes stay unbuilt until the payroll rules are approved.
