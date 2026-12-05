# Design implementation guide

Stack: **Next.js (App Router) · React · Tailwind CSS · shadcn/ui · ReUI · lucide-react · next-themes**.
This package is the approved design. **Implement it; do not redesign it.** Where the prototype and these docs differ, the docs win; deviations are listed in `KNOWN-GAPS.md`.

## 1. Setup order

1. Copy `02-design-system/variables.css` into `app/globals.css`. It defines:
   - `--ac-*` semantic tokens for `:root` (light) and `.dark`;
   - the shadcn variables (`--background`, `--primary`, `--muted`…) mapped onto them, so shadcn components inherit the brand.
   - Do **not** run `shadcn init` with a colour theme afterwards; it would overwrite these values.
2. Extend `tailwind.config` (or the `@theme` block in Tailwind v4) from `design-tokens.json`:
   - colours as `ac-*` names reading the CSS variables;
   - radius (`xs` 4, `sm` 6, `md` 8, `lg` 10, `xl` 12, `2xl` 14);
   - spacing (4px base), font sizes, shadows, breakpoints (`sm` 640, `tablet` 720, `md` 900, `lg` 1100, `desktop` 1280, `xl` 1440).
3. Fonts: Inter via `next/font` (variable), with fallback `Noto Sans Tamil` for Tamil content. Tabular numerals (`font-variant-numeric: tabular-nums`) on all money, hours and table numbers.
4. Theme: `next-themes`, `attribute="class"`, default `system`; the toggle lives in the sidebar footer menu.
5. Icons: `lucide-react`, 16px, stroke 1.75. Navigation icon names: `04-components/nav-icons.csv`.

## 2. Naming rule that prevents a common bug

shadcn's `--muted` is a **surface** colour; ACUBE's `--ac-muted` is **secondary text**. Use `text-ac-muted` (or `text-muted-foreground`) for secondary text, and `bg-muted` for muted surfaces. Never `text-muted`.

## 3. Application shell

- **Layout:** `app/(app)/layout.tsx` renders the canvas (`--ac-canvas`), a floating sidebar (256 / 64px collapsed, 8px inset, radius 14) and a floating content panel (radius 14, `--ac-panel-shadow`).
- **Sidebar:** shadcn `Sidebar` with `collapsible="icon"`.
  - The menu is built from the user's **permission union** (navigation-flows.md §2–4), not from one role.
  - The footer holds the user, company/branch context, theme and sign-out.
- **Header:** 56px sticky, translucent (`--ac-header` + backdrop blur). Contents: breadcrumb, global search (⌘K), help, notifications bell, avatar.
- **Mobile (< 900px):** top bar + left `Sheet` navigation (responsive-behavior.md).
- **Post-login redirect:** always `/` (employee portal), whatever the roles. Manager and HR dashboards are links in the menu.

## 4. Building a page

Each screen maps to one route (`screen-to-feature-mapping.csv`). Typical page anatomy:

```
<PageHeader title description actions />   // h1 20px/700, desc 13px muted
<KpiStrip />                                 // optional
<Tabs />                                     // underline tabs, URL-synced (?tab=)
<DataTable /> or card grid                   // see component spec §9
<Drawer />/<PreviewSheet />                  // URL-synced (?id=, ?edit=)
```

- **URL state:** tabs, filters, sort, page, selected record and open drawer live in search params, so every view is linkable and Back closes overlays.
- **Data:** server components fetch lists; mutations through server actions or route handlers.
  - Optimistic updates only for toggles and approvals; everything else shows a busy button.
  - Toasts use `toast.promise`.
- **Forms:** React Hook Form + Zod; validation timing and messages per `05-interactions/form-validation.md`.
- **Loading:** route-level `loading.tsx` with skeletons that match the final layout; errors via `error.tsx` with the system-page designs (15-05).

## 5. Reading the prototype source

The `.dc.html` files (prototype source) are a reference only. They contain mock data, inline styles and a "Viewing as" role switcher used only for demos. **Do not port their markup.** Use them to confirm copy, field order and states. The `prototype_state` column in the mapping CSV tells you which tab or record each screenshot shows.

## 6. Domain rules developers must not miss

- **Money:** store paise as integers; display `₹1,23,456` with Indian grouping and no decimals in tables (2 decimals on payslips).
- **Hours:** stored as minutes; displayed as decimal hours (`7.5 h`) with 0.25 steps.
- **Dates:** `DD MMM YYYY` in tables (`02 Dec 2026`); weeks start Monday; the tax year is labelled "Tax Year 2026–27".
- **Sensitive values:** mask PAN, Aadhaar, bank account and shared learning passwords. Reveal is a server round trip with an audit entry; plain values are never preloaded into the page.
- **Single sources of truth:**
  - work week and pay date → Payroll settings › Pay schedule;
  - claim limits → Reimbursements › Policy;
  - statutory rates → Payroll settings › Statutory;
  - help-desk routing → Organisation › Lists.
  - Other screens link to these; they never duplicate the fields.
- **Holiday calendars:** non-HR users only ever receive published years (filter on the server, not just in the UI).
- **Timesheets:**
  - two dependent selects, client then assigned project;
  - the Jira reference is free text and there is no Jira API;
  - the manager approves or rejects, and a rejection requires a reason.
- **Scope guard:** no tasks, Kanban, Gantt, sprints or backlogs.

## 7. Definition of done for a screen

- [ ] Matches the desktop screenshot in light **and** dark.
- [ ] Reflows per `responsive-behavior.md` at 768 and 390, using the mobile navigation Sheet.
- [ ] Loading, empty, error and permission-denied states implemented (`loading-and-error-states.md`).
- [ ] Keyboard and screen-reader checks from `accessibility.md` pass; axe has no serious or critical issues.
- [ ] Only users with the listed permissions can see the route and its menu item; server-side checks too.
- [ ] Copy matches the design (sentence case, plain language).
