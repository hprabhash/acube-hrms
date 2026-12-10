# Component specifications

Every component is themed only through the semantic tokens in `02-design-system/variables.css`. No component may hard-code a light or dark colour. Where a shadcn/ui or ReUI primitive exists it is named; build on it, restyle with tokens, and do not create a parallel custom component. `shadcn-reui-component-mapping.md` has the full mapping.

Notation: sizes are CSS px at 1x. "Light/Dark" notes appear only where the themes differ beyond token swaps.

---

## 1. Buttons — shadcn `Button`

| Variant | Background | Text | Border | Use |
|---|---|---|---|---|
| `primary` | `--ac-primary` | `--ac-primary-fg` | none | One per view region: "Approve run", "Save", "Submit week" |
| `secondary` | `--ac-card` | `--ac-fg` | 1px `--ac-border-strong` | Most actions: "Export", "Filter", "Duplicate" |
| `ghost` | transparent | `--ac-fg-2` | none | Toolbar icons, inline row actions |
| `destructive` | `--ac-error` | `--ac-primary-fg` in light (6.57:1); `--ac-card` in dark (7.65:1), because white on dark `--ac-error` is 2.41:1 (candidate r1 refinement) | none | Irreversible actions only, always behind a confirmation |
| `link` | none | `--ac-link` | none | Inline text actions ("View all", "Start") |

| Size | Height | Padding | Font | Radius | Icon |
|---|---|---|---|---|---|
| `sm` | 28px | 0 10px | 12px/600 | 6px | 14px |
| `default` | 32px | 0 12px (primary 0 14px) | 13px; secondary 500, primary 600 | 8px | 15px |
| `lg` | 40px | 0 16px | 14px/600 | 8px | 16px |
| `icon` | 32×32 | 0 | — | 8px | 16px |

States:

- **Hover:** primary lifts 1px with shadow `0 8px 18px -8px rgba(55,102,162,.6)`. Secondary and ghost lift 1px and use `--ac-hover` background. Transform transitions are 160ms `cubic-bezier(.2,.8,.2,1)`.
- **Active:** `scale(.97)`.
- **Focus-visible:** 2px `--ac-ring` outline with 2px offset.
- **Disabled:** 50% opacity, `cursor: not-allowed`, no hover lift. If the reason isn't obvious, give a `title` or tooltip, e.g. "Available after the run is approved".
- **Loading (busy):** keep the button width, replace the leading icon with a 14px spinner, set `aria-busy="true"` and disable the button. The label may change to a gerund ("Approving…").

Rules: an icon-only button always has `aria-label` and a tooltip. Sentence case labels, verb first.

## 2. Inputs — shadcn `Input`, `Textarea`

- Height 36px, padding 0 10px, radius 8px, 1px `--ac-input`, background `--ac-card`, text 13px.
- *Candidate r1 refinement:* `--ac-input` now aliases `--ac-muted` in both themes (light `#646467`, 5.90:1 on `--ac-card`; dark `#A3A3A3`, 7.30:1). It was 1.47:1 and 1.52:1, below the 3:1 that WCAG 1.4.11 needs for a control boundary. No new colour. Every input, textarea, select trigger, search field, one-time-code box, checkbox and radio uses `--ac-input`.
- Leading icon: 15px icon at 10px, input padding-left 34px. Currency prefix: "₹" in `--ac-muted` at 10px, padding-left 24px.
- Label above: 12px/500 `--ac-fg-2`, 6px gap. A required field shows the label plus " *", with `aria-required`.
- Helper text below: 12px `--ac-muted`. It may be dynamic; for example, the Onboarding CTC hint shows the salary template and range.
- **Error:** border `--ac-error`, `aria-invalid="true"`, and a 12px `--ac-error` message below with `role="alert"`. It is linked with `aria-describedby`.
- Disabled: `--ac-surface-2` background, `--ac-faint` text. Read-only uses the same styles but keeps normal text colour.
- Monospace variant (`font-mono`) for codes and shared credentials.
- Numeric inputs right-align in dense tables. The salary editor shows a ₹ prefix and a CUSTOM-state border in `--ac-warning`.

## 3. Select / combobox — shadcn `Select`, `Command` + `Popover` for searchable lists

- Same box as Input (36px; 32–34px in toolbars).
- Use the searchable combobox when there are more than about 8 options (employees, projects, banks).
- Native `<select>` was used in the prototype. Implement it with shadcn Select, with identical dimensions.

## 4. Date and time pickers — shadcn `Calendar` + `Popover` (ReUI date-picker where available)

- The trigger looks like an Input with a calendar icon and shows the date as `2 Dec 2026`.
- The calendar popover is 280px wide, weeks start on Monday, and holidays for the user's branch are marked with a dot.
- Range picker for leave: start/end plus a half-day toggle per end.
- Time picker (attendance correction, shift rules): 24-hour `HH:MM` input with 15-minute steps.

## 5. Checkbox, radio, switch — shadcn `Checkbox`, `RadioGroup`, `Switch`

- **Switch:** 40×22px track, 16px thumb, travel 18px.
  - Off track: `rgba(16,36,62,.14)` with an inset shadow (dark theme: `rgba(255,255,255,.14)`), plus a 1px `--ac-input` border (candidate r1 refinement: the fill alone is below 3:1). On track: `--ac-primary`.
  - Thumb transition: 250ms `cubic-bezier(.34,1.4,.64,1)`. Focus ring as for buttons. Disabled: 55% opacity.
  - Always has an accessible name (`aria-label` or `aria-labelledby`).
- **Radio cards** (pay schedule, payslip options): bordered rows, radius 10px. Selected: border `--ac-primary`, background `--ac-primary-soft`. The radio circle (`--ac-input`, 3:1 or more) identifies the control; the card border (`--ac-border-strong`) only groups the content (candidate r1 refinement).
- **Checkbox and radio borders:** 1px `--ac-input`. Checked: `--ac-primary` fill (5.86:1 light, 3.55:1 dark against `--ac-card`; check mark `--ac-primary-fg` 5.86:1 and 5.19:1).
- **Checkbox** in tables: 16px with a header select-all, which can be indeterminate.

## 6. Segmented control — shadcn `ToggleGroup` (type single)

- Container: 1px `--ac-border-strong`, radius 8px, background `--ac-surface-2`.
- Items: 32px high, 12px/500 `--ac-muted`. Selected: `--ac-card`, `--ac-fg`, weight 600, inset 1px border.
- Used for small view switches: month pickers, Statutory component switcher, run-inputs tabs, employment type.
- Roles: `radiogroup`/`radio` when choosing a value, `tablist`/`tab` when switching views.

## 7. Tabs — shadcn `Tabs`

- Underline tabs under page headers. Items are 40px high (36px inside sheets), 13px/500.
- Active tab: `--ac-fg`, weight 600, with a 2px `--ac-primary` underline. A count badge may follow the label.
- The tab bar scrolls horizontally with no visible scrollbar and never wraps vertically.
- The active tab is mirrored in the URL (`?tab=decl`).

## 8. Cards — shadcn `Card`

- `--ac-card`, 1px `--ac-border`, radius 10px, `--ac-shadow`.
- Header: padding 14–18px 20px, H2 15px/600 plus a 12px caption, optional right-aligned meta or actions.
- Variants:
  - **KPI tile:** label 12px muted, value 20–24px semibold, sub 12px. Colour is used only for meaning (e.g. warning count).
  - **Hero card:** `--ac-hero` gradient background (dashboard greeting, profile band).
  - **Benefit / platform card:** radius 12px, icon tile 32–44px.
  - **Employee card:** 3 per row; avatar, name, role, meta, edge-to-edge divider.

## 9. Data table — shadcn `Table` + TanStack Table (ReUI data-grid where available)

This is the most important composite; most screens use it.

- **Toolbar, in this order:** Search → Filter (count badge) → Sort → Group. On the right: status tabs (e.g. All · Active · Probation · On notice · Exited) and the table/card view toggle.
- **Filter:** a popover anchored to the button. Active filters show as removable chips under the toolbar; each chip opens its own anchored value popover.
- **Header row:** 12px uppercase 600 (candidate r1, X-29: was 11px), `--ac-muted`, background `--ac-surface-2`.
- **Rows:** 13px; hover `--ac-hover`; selected `--ac-selected`. Number columns are right-aligned with tabular numbers.
- **Row click** opens the preview sheet. Inline action buttons stop propagation.
- **Sticky:** toolbar + chips + header stick together under the page header while scrolling. Horizontal scroll syncs the sticky header with the body.
- **Grouping:** group header rows with a chevron and count, collapsible, and no lift animation.
- **Selection:** a checkbox column. When rows are selected, a floating selection bar appears **bottom-centre, fixed** (radius 14px, `--ac-shadow-pop`) with: "N selected", the primary bulk action, More menu, Export, Copy names, and Clear.
- **Footer / pagination:** sticky at the bottom of the viewport, docked into the panel's rounded bottom corners. It shows "Showing 1–8 of 214", a page size selector and prev/next buttons. The canvas below it is masked so content never shows beneath the rounded corners.
- **Card view:** the same data as cards (3 per row desktop, 2 tablet, 1 mobile).
- **Empty:** illustration-free empty state inside the table frame (see §19).
- **Loading:** 8 skeleton rows matching the column widths.
- **Responsive:** below 900px, tables switch to card view automatically. The table view remains available for wide data (payroll register) with horizontal scroll and a sticky first column.

## 10. Pagination — shadcn `Pagination`

Compact form used inside the table footer: "Showing 1–8 of 214", plus 32px prev/next icon buttons with `aria-label`s. Page size options are 10, 25, 50 and 100.

## 11. Badges and pills — shadcn `Badge`

- Status pill: 22px tall, padding 0 8px, radius 999px, 12px/600 (candidate r1, X-29: was 11px), optional 6px dot.
- Tones:

| Tone | Background | Text |
|---|---|---|
| ok | `--ac-success-soft` | `--ac-success` |
| warn | `--ac-warning-soft` | `--ac-warning` |
| err | `--ac-error-soft` | `--ac-error` |
| info | `--ac-info-soft` | `--ac-info` |
| pri | `--ac-primary-soft` | `--ac-primary-soft-fg` |
| neu | `--ac-surface-2` | `--ac-fg-2` |

- Count badge in nav: 18px pill, `--ac-primary` background, `--ac-primary-fg` text. Small tags (CUSTOM, Employer, Sensitive): 20px, radius 4px, 12px/600 (candidate r1, X-29 and X-30: was white text and 10px/700).
- Never rely on colour alone: the text always states the status.

## 12. Avatars — shadcn `Avatar`

- Sizes: 28px (tables), 32px (header, lists), 36–40px (sheets, editors), 96px (profile hero; round, overlapping the band by −48px).
- Fallback: initials (2 letters, from grapheme clusters) on a deterministic colour from the `--ac-c1`…`--ac-c6` palette, 600 weight. *Candidate r1 refinement:* the text token depends on the slot so every pair reaches 4.5:1 with existing tokens:

  | Slot | Light text | Ratio | Dark text | Ratio |
  | --- | --- | --- | --- | --- |
  | c1 | `--ac-primary-fg` | 10.00:1 | `--ac-card` | 12.60:1 |
  | c2 (default) | `--ac-primary-fg` | 5.86:1 | `--ac-card` | 7.44:1 |
  | c3 | `--ac-fg` | 4.96:1 | `--ac-card` | 4.63:1 |
  | c4 | `--ac-fg` | 7.09:1 | `--ac-primary-fg` | 6.70:1 |
  | c5 | `--ac-fg` | 10.73:1 | `--ac-primary-fg` | 14.35:1 |
  | c6 | `--ac-fg` | 10.70:1 | `--ac-primary-fg` | 11.37:1 |

  Before: white on every slot, which failed on light c3–c6 and dark c1–c3 (dark c2: 2.48:1). Initials are decorative next to the name (`aria-hidden`).
- Presence dot on the header avatar: 10px, `--ac-success`, 2px card-coloured ring.

## 13. Tooltip — shadcn `Tooltip`

- Delay 400ms; styled like a popover (candidate r1 refinement): `--ac-popover` background, `--ac-fg` 12px text, 1px `--ac-border`, `--ac-shadow-pop`, radius 6px. Text contrast 15.69:1 light, 14.24:1 dark.
- *Replaces* the hard-coded `#1D1D1F` with white text of the approved handoff. That colour had no token; the popover tokens are approved and follow §24 of the handoff ("tooltips styled like popovers"). `role="tooltip"`; the trigger references it with `aria-describedby`; it opens on hover and keyboard focus, closes on Escape, and stays while the pointer is over it (WCAG 1.4.13).
- Collapsed sidebar special case: the tooltip covers the icon. It starts at the icon's left edge, reveals left-to-right with a clip-path, and shows the full item label at the same height as the nav item.

## 14. Toasts — Sonner (shadcn `Sonner`)

- Position bottom-right (bottom-centre below 640px). Radius 14px, `--ac-glass` background with blur, `--ac-toast-shadow`. Max width 380px.
- **Phases:**
  - `loading`: spinner, title, optional description.
  - `success`: green check, title, description, up to 2 actions, and a 6s progress bar that pauses on hover or focus, then auto-dismisses.
  - `error`: red icon. It persists until dismissed and offers a "Retry" action.
- One async action maps to one toast that changes phase. Do not stack a new toast per phase.
- `role="status"` for success and loading; `role="alert"` for errors.

## 15. Alerts / inline notes — shadcn `Alert`

Radius 10px, 12–14px padding, 16px icon. Tone backgrounds use the soft tokens (info, warn, error, success). Examples: the shared-login notice on Learning, "Bill missing" in claims, the wage-test warning in Salary structures.

## 16. Dialogs — shadcn `Dialog`, `AlertDialog`

- Centred, max width 480px (560px for content dialogs), radius 14px, `--ac-popover`, `--ac-shadow-pop`, scrim `--ac-scrim`.
- **Confirmation (AlertDialog):** title as a question ("Submit timesheet for 30 Nov – 6 Dec?"), a body summarising consequences, then Cancel (secondary) and Confirm (primary, or destructive for destructive actions).
- Focus moves to the first focusable control (Cancel for destructive dialogs). Escape closes; focus returns to the trigger.

## 17. Drawer (form side panel) — shadcn `Sheet` (side right)

- Width 480px; inset 12px from the viewport edge, full height minus 24px, radius 14px. Full screen below 640px.
- Header: title 16px/600 plus subtitle, and a close icon button.
- Body: 2-column grid. `half` fields span one column; everything else spans two.
- Footer: optional note (12px muted), then Cancel and the primary action. The primary action label states the outcome ("Add and send welcome email").
- **Validation:** nothing is flagged until the first save attempt. After that, errors show inline and update live; focus moves to the first invalid field. See form-validation.md.
- Saving shows a busy primary button and the toast flow. The drawer closes on success.
- Escape closes. With unsaved changes, ask "Discard changes?".

## 18. Preview sheet (record panel) — shadcn `Sheet` (side right)

- Compact: 480px wide, 12px inset, radius 14px.
- **Top:** avatar or icon (36px), title 16px/600, status badge, meta line (12px muted, may contain chips), and a close button. No record ID, no "1 of N" pager and no overflow menu in the header.
- **Actions** row (sm buttons), then **Tabs** (36px), then a scrollable body with sections:
  - key-value lists;
  - alerts;
  - steps timeline (done / now / todo / fail);
  - charts.
- **Footer:** two equal buttons showing the previous and next record **names** ("Previous · Anitha Joseph", "Next · Divya Natarajan"). They are disabled at the ends of the list and follow the current filter and sort order.

## 19. Empty, loading and error states

- **Empty:** a 48px muted icon tile, a title that says what will appear ("No requests yet"), one line on how to start, and one primary action. No illustrations.
- **Loading:** skeletons shaped like the final content, with no spinners for whole pages. Buttons show inline spinners.
- **Error (page):** System pages pattern (403, 404, maintenance, offline): 96px rounded icon tile with a code badge, title, explanation, primary and secondary actions, and a reference line.

## 20. Breadcrumbs — shadcn `Breadcrumb`

In the header: a 14px icon per crumb, 13px text, and the current page in 600 weight. Below 900px only the last two crumbs show.

## 21. Navigation menus and dropdowns — shadcn `DropdownMenu`, `Command`

- Menus: `--ac-popover`, radius 10px, `--ac-shadow-pop`, 4px padding. Items are 32px, radius 6px, hover `--ac-hover`.
- Popovers anchor to their trigger (never centred on screen). They flip to stay in the viewport.
- **Command palette** (Ctrl/⌘ K): shadcn `CommandDialog`, 560px wide, with groups for People, Requests, Pages and Actions.

## 22. Sidebar — shadcn `Sidebar` (collapsible="icon")

- **Expanded:** 256px wide.
  - Logo block: 59px high, mark plus wordmark, and an "EMPLOYEE PORTAL" subtitle.
  - Nav groups with 12px uppercase labels (candidate r1, X-29: was 11px); items 36px, 14px/500, 16px icon.
  - Active item: `--ac-selected` background, 1px `--ac-nav-border`, text `--ac-nav-active`.
  - Count badges on the right.
- **Collapsed:** 64px wide.
  - Labels and group headers are hidden; group separators become 11px gaps with no extra spacing.
  - Hovering or focusing an item shows the covering tooltip (§13).
- **Transition:** width 320ms `cubic-bezier(.32,.72,0,1)`; labels fade after a 100ms delay. The collapse state is persisted (cookie or localStorage).
- **Item states (Dec 2026):** each item is a 28px icon tile + label.
  - Rest: label `--ac-fg-2`, icon `--ac-muted`, no background.
  - Hover: row background `--ac-surface-2`; icon tile becomes a `--ac-card` tile with a 1px `--ac-border` border and the icon turns `--ac-primary` (candidate r1, X-30: was hard-coded white, which failed in the dark theme).
  - Selected: row gets a soft primary gradient (14% → 5%; dark theme 30% → 10%), the icon tile is solid `--ac-primary` with a `--ac-primary-fg` icon (candidate r1, X-30) and a small shadow, a 3px primary bar at the left edge, label `--ac-primary-soft-fg` (dark: `--ac-fg`).
  - Focus-visible: 2px `--ac-ring` outline.
  - Count badge: primary 14% tint; solid primary when the item is selected.
- **Footer (56px, edge to edge):** branch and "viewing as" context. It opens a menu that covers the trigger (left 0, right 0, bottom 0) with a close-row replica. In production it shows the branch switcher plus role context (see navigation-flows.md).
- No duplicate icons across nav items: each nav item has a unique icon (the icon list is in `component-inventory.csv`).

## 23. Header bar

Left to right:

1. Sidebar toggle.
2. Breadcrumbs.
3. Flexible space.
4. Search field showing the "Ctrl K" hint.
5. Primary quick action (role-specific, e.g. "Request leave", "Payroll run").
6. Theme toggle.
7. Notifications bell with unread dot.
8. Avatar menu.

The header is sticky, translucent `--ac-header` over a canvas-coloured strip.

## 24. Charts — Recharts via shadcn `Chart`

- Series colours `--ac-c1` … `--ac-c6`, in that order. Status colours are used only for semantic series (e.g. late check-ins = warning).
- Types used:
  - donut (CTC split);
  - ring / gauge (attendance today, utilisation);
  - bars (hours per day, learning per month);
  - stacked bars;
  - area and line (trends);
  - heatmap (attendance calendar).
- Axis labels 12px `--ac-muted` (candidate r1, X-29: was 10–11px), gridlines `--ac-border`, tooltips styled like popovers.
- Every chart has a text equivalent: either visible numbers or an `aria-label` summary plus a data table toggle.

## 25. Steps / progress

- **Run stepper (payroll):** 6 steps with a numbered dot. States are done (filled primary), current (primary-soft background, 2px underline) and todo (outlined).
- **Timeline:** used in sheets and claims, with the same states plus fail (error).
- **Progress bars:** 5–6px tall, radius 3px, track `--ac-surface-2`, fill `--ac-c2`. Fill turns `--ac-warning` at ≥ 90% of a limit and `--ac-success` when complete.

## 26. Org chart (Organisation)

Pan/zoom canvas with zoom in/out/reset buttons, a d-pad for moving, and a minimap. Drag to pan; Ctrl+wheel zooms; arrow keys pan when focused. This needs custom implementation (no shadcn primitive); React Flow is acceptable.

## 27. Page header card

Used on every page since Dec 2026 (`HCARD` in the prototype).
- One card (`--ac-card`, 1px border, radius 14px, padding 18px 20px) containing: breadcrumbs-free title block (H1 24px/600 (candidate r1, X-29: typography.md H1) + one-line description), right-aligned page actions, and optionally a **stats strip** (§28) and/or **tabs**.
- When tabs are inside: the tab row sits at the bottom edge of the card (padding-bottom 0), full card width, separated by a 1px top border; uses the standard Tabs (§7) styling — do not invent a new tab style.
- Profile page variant: the hero band card holds the tabs the same way.

## 28. Stats strip / stats card

- A row of 4 equal cells separated by 1px vertical borders; each cell = 34px tinted icon tile (primary, success, warning, info, neutral) + label 12px muted + value 20px/700 + sub-line 12px (candidate r1, X-29: was 19px and 11.5px, outside the scale) (muted, or semantic colour for warnings).
- Either inside the header card (under the title) or as its own card when the page already has a lot in the header.
- Collapses to 2 × 2 below 1100px.

## 29. Boxed table

- Data tables (§9) sit **inside a card** (`tbox`): toolbar row at the top, table, pagination footer, all within the card radius.
- Full-width pages (Employees, Organisation, Clients for admin, Payroll reports) use the **edge-to-edge** variant: card spans the content width with no max width.
- Column widths are tuned so the table fits 1440px without horizontal scrolling; wide financial tables are the exception (they scroll with a pinned first column).

## 30. Panel (`ob-panel`)

- Card with a header row (H2 15px/600 + 12px caption (candidate r1, X-29: was 12.5px) on the left, one small secondary action on the right) and a 1px divider, body flush to the edges. Used for side cards, lists, trackers and checklists.

## 31. Rich table cells

- **Entity:** icon or initials tile (tone) + title + sub-line.
- **Status:** pill + sub-line ("Due in 3h", "Waiting on you").
- **Stage:** label + segmented progress (n of total) + sub-line; failed/done/warning tones.
- **Meter:** value + bar + sub-line (SLA, recovery, utilisation).
- **Timeline:** start → end bar with today marker (warranty).

## 32. Section navigator (multi-part forms)

- Left column 250px on `--ac-surface-2` with numbered steps (24px circle + name + status sub-line); current step = `--ac-card` tile with border/shadow (candidate r1, X-30) and a solid primary number. Becomes a horizontal scroller below 1100px.
- Right column = the form. Every section uses the same field layout: label above, control, hint below; 2-column grid aligned to the top; sticky footer with Previous / Next / Save.

## 33. Option card (radio)

- Bordered card button with radio dot, title and a one-line sub; selected = primary border + 3px soft ring and a filled dot. Use instead of a segmented control when option labels are long (e.g. Metro city vs Other city).

## 34. Upload drop zone

- Dashed 1.5px border, radius 10px, icon + "Upload PDF" + size/format hint; becomes a file chip (name, size, remove) after upload. Submit stays disabled until required fields and file are present.
