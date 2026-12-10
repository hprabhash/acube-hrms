# ACUBE HRMS — Design handoff

Approved design for the ACUBE HRMS (HR, Indian payroll, IT assets, timesheets, minimal client/project tracking). Target stack: **Next.js · React · Tailwind · shadcn/ui · ReUI**. Accessibility target: **WCAG 2.2 AA**.

Place this folder at `docs/reference/design/`. **Implement, don't redesign.**

Source: Claude Design prototype `9ca8311e-c33e-484e-9dce-a1df5743cf23`, version `1796713989-084a`, exported 8 Dec 2026 (refresh of the 2 Dec handoff — see `CHANGELOG.md`).

## Start here

1. `07-developer-handoff/design-implementation-guide.md` — setup, shell, rules, definition of done.
2. `02-design-system/variables.css` + `design-tokens.json` — drop-in tokens (light + dark, shadcn mapping).
3. `07-developer-handoff/screen-to-feature-mapping.csv` — every screen → route, permission, screenshot, spec.
4. `06-modules/<module>.md` — behaviour per module. `05-interactions/` — patterns shared by all modules.
5. `KNOWN-GAPS.md` — what is not designed, and where the build must differ from the prototype.
6. `CHANGELOG.md` — what changed since the 2 Dec handoff.

## Contents

| Folder | Contents |
|---|---|
| `01-brand/` | Logos (original, light, dark, marks), sign-in background, brand-guidelines.pdf |
| `02-design-system/` | design-system.pdf, design-tokens.json, variables.css, typography, spacing & layout, breakpoints |
| `03-screenshots/` | 75 screens · desktop 1440 / tablet 768 / mobile 390 · light & dark · 426 PNGs (`SCREENS.md`) |
| `04-components/` | component-catalog.pdf, component-specifications.md (34 sections), component-inventory.csv, nav-icons.csv |
| `05-interactions/` | interactions, form validation, loading & error states, navigation flows & role menus |
| `06-modules/` | 14 required module specs + settings-and-admin.md |
| `07-developer-handoff/` | screen mapping, implementation guide, responsive behaviour, accessibility, shadcn/ReUI mapping |
| `08-prototype-source/` | 50 prototype `.dc.html` pages — reference only |
| Root | `CHANGELOG.md`, `SCREENS.md`, `TOKENS-AND-ASSETS.md`, `KNOWN-GAPS.md`, `HANDOFF-COMPLETENESS-REPORT.md` |

## Non-negotiables

- After sign-in everyone lands on the **employee portal**. Menus are the union of the user's roles.
- **Minimal project management:** clients, projects, assignments, timesheets. No tasks, Kanban, Gantt or sprints.
- **Timesheets:** date → client → assigned project → manual Jira ref → title → estimate → actual → save draft / submit; manager approves or rejects with a reason. No Jira API.
- Employees never see draft holiday calendars.
- Each setting has one home (pay schedule, claim limits, statutory rates, help-desk routing) — no duplicates.
- Light theme bright; dark theme neutral near-black with blue only as accent.
