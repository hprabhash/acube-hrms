# 06 — Cross-cutting interaction quality: motion, icons, async busy states

Scope: `apps/web` (components, features, app CSS). Design references: `docs/reference/design-2026-12-12-project/DesignSystem.dc.html` (DS), `Leave.dc.html`, `Employees.dc.html`, `Main.dc.html`; approved candidate r1 `docs/reference/design-2026-12-08-candidate/04-components/component-specifications.md` (CS) §13 Tooltip, §14 Toasts, §16 Dialogs.
Method: static reading and grep/regex scans only (no build, no browser). Counts come from scans of `.tsx`/`.css` excluding `*.test.*`; multi-line JSX makes some counts lower bounds (noted).

Dependencies: `lucide-react 1.89.0`, `radix-ui 1.8.4`, Tailwind 4.3.5. **No animation library is installed — not even `tw-animate-css`/`tailwindcss-animate`** (none in `apps/web/node_modules`, none in `node_modules/.pnpm`, no `@import` in `app/globals.css:5-6`, no `--animate-*` or `@keyframes` in `globals.css`). Do not add Motion/Framer: CSS keyframes and Radix `data-state` are enough for every pattern the design draws.

---

## 1. MOTION

### 1.1 Counts

| Kind | Count | Where |
|---|---|---|
| CSS files with motion | 4 of 5 | `globals.css` (reduced-motion only), `shell.css`, `dashboard.css`, `(auth)/signed-out.css` (~60 declarations) |
| `@keyframes` in app | 26 | shell.css 4, dashboard.css 2, signed-out.css 20; **0 in globals.css** |
| Tailwind motion classes in TSX | ~55 lines | components/ui 17, components/shell 4, features 34 |
| Radix surfaces using `animate-in/out`, `fade-*`, `zoom-*`, `slide-*` | 5 components (dialog, sheet, dropdown x2, tooltip) | **all no-ops — the utilities do not exist without tw-animate-css** |
| Surfaces built on those | ~29 feature files use `DialogContent`/`SheetContent`; 133 `FormDialog`; command palette; shortcuts dialog; mobile nav (Sheet) | every one opens and closes with no motion |
| Hover-styled lines in features/components | 144 | only 15 carry a `transition*` class; kit `buttonClass/primaryClass/dangerClass` (829 uses) have none |
| Motion tokens in `tokens.css` | 0 | standard §70 says "motion values come from existing project tokens" — there are none |
| `motion-reduce:` / `motion-safe:` guards in TSX | 26 | rest rely on the global rule |

### 1.2 Inventory by kind

| Kind | Location | Duration / easing now | Design (DS line) |
|---|---|---|---|
| Dialog overlay + content | `components/ui/dialog.tsx:19,23` | none (dead `animate-in fade-in-0`) | modal `acmodal .26s cubic-bezier(.2,.8,.2,1)` translateY(10px) scale(.97) (DS:197-198); scrim `acscrim .2s ease` (DS:106) |
| Command palette | `components/shell/command-palette.tsx:125` (uses DialogContent) | none | `accmd .22s cubic-bezier(.2,.8,.2,1)` translateY(-8px) scale(.98) (DS:105,109) |
| Sheet / drawer | `components/ui/sheet.tsx:38,62-70` | `transition ease-in-out`, open 500ms / close 300ms on dead slide classes | drawer `acin .28s cubic-bezier(.2,.7,.2,1)` translateX(28px) (DS:218,222) |
| Drawer built on Dialog | `features/payroll/reimbursement-parts.tsx:365` (`drawerClass`, `motion-reduce:animate-none` on nothing) | none | as above |
| Dropdown / account menu | `components/ui/dropdown-menu.tsx:44,232` | none (dead zoom/slide) | menu `acmenu .22s (.2,.8,.2,1)` scale(.92) (DS:195-196); popin/popup `.18s` (DS:103-104) |
| Tooltip | `components/ui/tooltip.tsx:44` | none | opacity .15s ease + transform .18s (.2,.8,.2,1), **.35s open delay** (DS:112,114); CS §13 says 400ms |
| Sidebar collapse | `components/ui/sidebar.tsx:221,232,294,410` | 200ms `ease-linear` (width/left/margin/opacity); labels hide instantly (`group-data-[collapsible=icon]:hidden`, `app-sidebar.tsx:73,127`) | width `.32s cubic-bezier(.32,.72,0,1)`; label opacity `.22s ease .1s` (DS:71,75-77) |
| Sidebar menu button | `components/ui/sidebar.tsx:479` | `transition-[width,height,padding]` default 150ms (.4,0,.2,1) | nav icon `.2s (.2,.8,.2,1)` (DS:149) |
| Mobile nav | ui/sidebar Sheet (`sidebar.tsx:14-18`) | none | drawer .28s |
| Tab underline | `kit.tsx:40-58` TabLinks + 18 hand-rolled strips (see §2) | none (border colour swaps) | `::after scaleX .3s (.2,.8,.2,1)`; icon lift `.2s ease` (DS:128-133 in Employees/Leave) |
| Tab pane enter | all `role="tabpanel"` | none | `acpane .32s (.2,.7,.2,1)` translateY(6px) (DS:143-144) |
| Tab loading | none | — | `.ac-tab.is-loading::after` sweep `.9s linear` + `aria-busy` (DS:186-187; Leave tabs `aria-busy="{{t.busyA}}"`) |
| Page enter | only dashboard `dashboard.css:5-8` (.4s, stagger .06/.12) | — | `.ac-page > *` `acup .45s (.2,.7,.2,1)` stagger 40ms to 200ms (DS:140-141) |
| Buttons | `kit.tsx:14-24` none; `components/ui/button.tsx:7` `transition-all` 150ms; `signed-out.css:136,234` .18s | — | `.btn` colours .15s ease, shadow .2s, transform .16s (.2,.8,.2,1); press .08s (DS:145,209) |
| Rows/cards hover | `announcement-parts.tsx:65`, `topic-card.tsx:50,71`, `hr-onboarding.tsx:376`, `declaration.tsx:1089`, `onboarding-parts.tsx:172,181` duration-150; org chart `org-chart.tsx:293` 200ms (.2,.8,.2,1); `dashboard.css:36,40,47` .15s ease | mostly 150ms | `.row` bg .15s ease (DS:152); card .2s (.2,.8,.2,1) (DS:175) |
| Disclosure chevrons | `feed.tsx:125`, `masterdata.tsx:79`, `org-chart.tsx:364` (200ms), `tax-statement.tsx:103` | default 150ms / 200ms | `.2s ease` |
| Switch | `components/ui/switch.tsx:12,19` default 150ms | — | track .2s ease, thumb `.25s cubic-bezier(.34,1.4,.64,1)` (DS:238,240) |
| Progress / rings | `dashboard.tsx:1110` 500ms; `onboarding-parts.tsx:94` 400ms ease-out; `documents.tsx:331` 500ms; `declaration.tsx:1191` 300ms; `declaration.tsx:981,1141` 150ms | four different values | not specified; use one `slow` token |
| Org chart move | `org-chart.tsx:181` 300ms (.2,.8,.2,1) | — | `.3s (.2,.8,.2,1)` (DS:128) — matches |
| Spinner | `kit.tsx:119`, `form-parts.tsx:206`, `security/parts.tsx:43` Loader2 `animate-spin` (1s linear) | 1s | `.spin .8s linear` (DS:219); busy uses `.dots 1s linear` (DS:184-185) |
| Skeleton | `components/ui/skeleton.tsx:7` `animate-pulse` (2s cubic-bezier(.4,0,.6,1)), via `LoadingRows` 221 call sites; `dashboard.tsx:373-374` | 2s pulse | shimmer `.skel` `acsh 1.4s linear` gradient sweep (DS:216,220) |
| Live dots | `dashboard.css:68` 2s; `system-pages.tsx:77` `motion-safe:animate-pulse` 2s | — | — |
| Decorative art | `shell.css:24-36` (40s/55s/8s/6s/12s); `signed-out.css` (30-140s loops) | match DS:60-66 | matches |
| Auth micro-motion | `signed-out.css:84-253` (.12–.5s, springs, shake .38s, drop .24s) | design-derived | matches Login design |

### 1.3 Distinct values in use

Durations (interactive, excluding decorative loops): 80?/none, **120, 150, 180, 200, 220, 240, 250, 300, 320, 360, 380, 400, 450, 500, 1000, 1100, 2000 ms** — 17 distinct. Tailwind default `transition-*` without `duration-*` = 150ms on `cubic-bezier(.4,0,.2,1)` (Tailwind's own curve, not in the design).

Easings: `ease`; Tailwind default `(.4,0,.2,1)`; `ease-linear` (sidebar); `ease-in-out` (sheet); `ease-out` (onboarding ring); `(.2,.8,.2,1)`; `(.2,.7,.2,1)`; `(.32,.72,0,1)`; `(.34,1.56,.64,1)`; `(.65,0,.35,1)`; `(.36,.07,.19,.97)`; `(.2,.6,.3,1)`; linear loops. Hard-coded arbitrary curve in TSX: `org-chart.tsx:181,293`.

Disagreements with the design (most visible first): dialogs/menus/tooltips/drawers have **no motion** (design: .18–.28s); sidebar 200ms linear vs .32s glide; sheet 500/300 ease-in-out vs .28s; skeleton 2s pulse vs 1.4s shimmer; spinner 1s vs .8s; tab underline none vs .3s; buttons none vs .15s; Tailwind's default curve vs design `ease`/(.2,.8,.2,1); progress bars 300/400/500.

### 1.4 prefers-reduced-motion

| Where | Respected? | Note |
|---|---|---|
| `app/globals.css:139-146` | Partly | Sets `transition-duration`/`animation-duration: 0.01ms !important` but **not `animation-iteration-count: 1`** and not `scroll-behavior`. Infinite animations (Skeleton `animate-pulse`, dashboard live dot, `system-pages.tsx:77`) then loop at 0.01ms per cycle — a strobe/flicker rather than stillness. The design rule is `animation:none!important; transition:none!important` (DS:236). |
| `shell.css:38-39`, `dashboard.css:76-78`, `signed-out.css:203,206-207` | Yes | `animation: none` |
| Loader2 sites (3), switch, 22 feature classes | Yes | `motion-reduce:animate-none` / `transition-none` |
| `components/ui/skeleton.tsx:7`, `dashboard.tsx:373-374` | **No** explicit guard | Falls to the strobe case above |
| `features/payroll/tax-statement.tsx:103`, `sidebar.tsx` | Only via global | OK once global is fixed |

### 1.5 Proposed motion token scale (from the design's own values)

Add to `app/tokens.css` (or an `@theme` block in `globals.css` so Tailwind emits `duration-ac-*`, `ease-ac-*`, `animate-ac-*`). tokens.css is pinned byte-for-byte to candidate variables.css by a test, so put them in `globals.css @theme` and record the addition (IMP-074 style).

| Token | Value | Use (design source) |
|---|---|---|
| `--ac-dur-press` | 80ms | button `:active` scale (DS:209) |
| `--ac-dur-fast` | 150ms | colour, border, background, opacity, focus ring, row hover, tooltip fade, scrim-out, busy overlay (DS:145,152,183) |
| `--ac-dur-popover` | 180ms | popover, tooltip transform, select, filter chip (DS:103-104,112) |
| `--ac-dur-menu` | 220ms | dropdown/account menu, command palette (DS:105,195) |
| `--ac-dur-dialog` | 260ms | modal (DS:197); drawer/sheet 280ms rounded to 260–280 → use `--ac-dur-drawer: 280ms` (DS:218) |
| `--ac-dur-slow` | 320ms | sidebar width, tab underline (.3), tab pane, segmented thumb, progress bars (DS:71,79,143) |
| `--ac-dur-page` | 450ms | page section entrance; `--ac-stagger: 40ms`, cap 200ms (DS:140-141) |
| Exit rule | exit = opacity only, `--ac-dur-fast` (150ms), `--ac-ease-std` | dialogs, menus, tooltips, drawers |
| `--ac-ease-std` | `ease` | colour/opacity |
| `--ac-ease-out` | `cubic-bezier(.2,.8,.2,1)` | transforms on hover/press, popovers, modal, tab underline, toast |
| `--ac-ease-enter` | `cubic-bezier(.2,.7,.2,1)` | content entrance: page, pane, drawer, skeleton→content |
| `--ac-ease-glide` | `cubic-bezier(.32,.72,0,1)` | sidebar, segmented control, selection bar |
| `--ac-ease-spring` | `cubic-bezier(.34,1.56,.64,1)` (switch thumb uses the 1.4 variant — standardise on one) | icon nudges, switch thumb |
| Loops | spinner 800ms linear; busy dots 1000ms linear; shimmer 1400ms linear; tab sweep 900ms linear | DS:184-187,216,219 |

Keyframes to define once in `globals.css`: `ac-fade`, `ac-scrim`, `ac-pop-down` (popin), `ac-pop-up`, `ac-menu`, `ac-cmd`, `ac-modal`, `ac-drawer-in` (right), `ac-sheet-in-left` (mobile nav), `ac-up` (page/pane), `ac-shimmer`, `ac-spin`, `ac-dots`, `ac-sweep`. Radix Presence waits for `animationend`, so `data-[state=closed]:animate-ac-fade-out` works for exits with no library.

Reduced motion: replace `globals.css:139-146` with `animation: none !important; transition: none !important; scroll-behavior: auto !important` (the design's rule), and keep busy/loading states legible without motion (static dots, static skeleton fill).

### 1.6 Findings

| ID | Location (file:line) | Current | Problem | Severity | Correction | Status | Evidence |
|---|---|---|---|---|--- | --- | --- |
| UX-F-001 | `components/ui/dialog.tsx:19,23`; `sheet.tsx:38,62-70`; `dropdown-menu.tsx:44,232`; `tooltip.tsx:44` | shadcn `animate-in/out`, `fade-*`, `zoom-*`, `slide-*` | Utilities do not exist (no tw-animate-css): every dialog, drawer, menu, tooltip, command palette and the mobile nav appear and vanish instantly | High | Define `ac-*` keyframes and `--animate-ac-*` in globals.css `@theme`; replace the dead classes with `data-[state=open]:animate-ac-modal data-[state=closed]:animate-ac-fade-out` etc. No new dependency | Done | 87267594: motion.css, MOTION_SYSTEM.md |
| UX-F-002 | `app/globals.css:139-146` | duration 0.01ms only | Infinite animations strobe under reduced motion; differs from design rule (DS:236) | High | `animation:none!important; transition:none!important; scroll-behavior:auto!important` | Done | 87267594: motion.css, MOTION_SYSTEM.md (reduced motion turns animation off) |
| UX-F-003 | `components/ui/skeleton.tsx:7`; `features/dashboard/dashboard.tsx:373-374` | `animate-pulse` 2s | Not the design shimmer (DS:216 `acsh 1.4s linear`); no reduced-motion guard | Medium | `Skeleton` uses `bg-ac-surface-2` + `animate-ac-shimmer motion-reduce:animate-none` | Done | 87267594: ac-shimmer in skeleton.tsx and the dashboard tiles |
| UX-F-004 | `components/ui/sidebar.tsx:221,232,294,410`; `components/shell/app-sidebar.tsx:73,127` | 200ms `ease-linear`; labels `hidden` instantly | Mechanical linear motion; labels pop instead of fading (design .32s glide, label opacity .22s +.1s delay, DS:71,75) | Medium | `duration-ac-slow ease-ac-glide`; labels opacity transition with delay instead of `display:none` (keep `inert`/`aria-hidden` when collapsed) | Done | sidebar.tsx: --duration-slow, --ease-glide, label opacity --duration-menu after 100ms |
| UX-F-005 | `components/ui/sheet.tsx:62` | open 500ms / close 300ms `ease-in-out` | Wrong length and curve; also on dead classes | Medium | `animate-ac-drawer-in` 280ms `ease-ac-enter`; exit 150ms fade | Done | 87267594: motion.css, MOTION_SYSTEM.md (motion-drawer) |
| UX-F-006 | `components/app/kit.tsx:14-24` (829 uses); `features/security/parts.tsx:30-37` duplicate | no `transition` | Hover/press snaps; design `.btn` transitions colours .15s and transform .16s, press .08s (DS:145,209) | Medium | Add `transition-[background-color,border-color,color,box-shadow,transform] duration-ac-fast ease-ac-std active:scale-[.98]` to the shared classes (once) | Done | 87267594: security/parts.tsx re-exports the kit's classes |
| UX-F-007 | `components/ui/button.tsx:7` | `transition-all` | Animates layout properties (width when label changes) — compounds UX-F-030 | Low | Explicit property list as UX-F-006 | Done | button.tsx: colour, border, shadow and opacity only |
| UX-F-008 | `kit.tsx:40-58` TabLinks; 18 strips (§2.4) | border-colour swap | No underline motion, no pane entrance, no loading sweep (DS:128-133,143,186) | Medium | Shared `Tabs` component with `::after scaleX` `duration-ac-slow ease-ac-out`, pane `animate-ac-up`, `data-loading` sweep | Done | 87267594: tabClass, kit-tabs.test.tsx |
| UX-F-009 | all pages except dashboard (`dashboard.css:5-8`) | none | Design's page entrance (`.ac-page > *` .45s stagger, DS:140-141) only on the dashboard; dashboard uses .4s/60ms stagger, not .45s/40ms | Low | `ac-page` utility in globals.css applied by the `(app)` layout's content wrapper; dashboard moves onto it | Done | motion.css .ac-page > * (PageMain) |
| UX-F-010 | Hover rows/cards: 129 of 144 hover lines lack transition (e.g. `kit.tsx:47-58`, `app-header.tsx` ok) | snap | Inconsistent feel: 15 surfaces ease, the rest snap | Low | `transition-colors duration-ac-fast` in the shared row/card classes | Done | motion.css :where() default hover transition |
| UX-F-011 | `dashboard.tsx:1110` 500ms; `onboarding-parts.tsx:94` 400ms ease-out; `documents.tsx:331` 500ms; `declaration.tsx:1191` 300ms | 4 values | Progress motion differs per screen | Low | `duration-ac-slow ease-ac-enter` | Done | fa9a7b1b, 95b40bf2 and the people/workplace wave: width transitions on --duration-slow and --ease-out |
| UX-F-012 | `org-chart.tsx:181,293` | `ease-[cubic-bezier(.2,.8,.2,1)]` literal | Hard-coded curve (standard §70) | Low | `ease-ac-out` | Done | org-chart.tsx on tokens; no hard-coded curve left in features |
| UX-F-013 | `kit.tsx:119`, `form-parts.tsx:206`, `security/parts.tsx:43` | `animate-spin` 1s | Design spinner .8s; design busy uses dots (DS:184) | Low | `animate-ac-spin` (800ms) inside the shared busy pattern (§3.4) | Done | 87267594: one Busy (busy.tsx), busy.test.tsx |
| UX-F-014 | `components/ui/switch.tsx:12,19` | default 150ms | Design thumb spring .25s (DS:240) | Low | `duration-[--ac-dur-...]`/`ease-ac-spring` | Done | switch.tsx: .25s --ease-spring thumb, .2s track |
| UX-F-015 | `components/ui/tooltip.tsx` / provider | delay default | Design .35s (DS:114), CS §13 400ms — conflict to record; CS wins (accessibility/candidate) | Low | `delayDuration={400}` on the provider; record conflict | Done | 87267594, fb0c2d96: tooltip.tsx popover style, IconTip 400ms |
| UX-F-016 | `app/tokens.css` | no motion tokens | Standard §70 cannot be followed | Medium | Add the §1.5 scale (in `globals.css @theme`, since tokens.css is byte-pinned) | Done | 87267594: motion.css, MOTION_SYSTEM.md (tokens in motion.css; tokens.css stays byte-pinned) |

Every place to move onto the scale: `components/ui/{dialog.tsx:19,23; sheet.tsx:38,62,64,66,68,70,77; dropdown-menu.tsx:44,232; tooltip.tsx:44; sidebar.tsx:221,232,294,410,431,479,566; skeleton.tsx:7; switch.tsx:12,19; button.tsx:7; checkbox.tsx:13; input.tsx:10}`; `components/app/kit.tsx:14-24,40-58,119`; `components/shell/{account-menu.tsx:85; app-header.tsx:26,107,126; command-palette.tsx:125}`; `features/{announcements/announcement-parts.tsx:65; announcements/feed.tsx:125; auth/form-parts.tsx:206,249; dashboard/dashboard.tsx:373,374,1110; dashboard/dashboard.css:5-8,36,40,47,68; files/documents.tsx:331; files/file-parts.tsx:72; helpdesk/topic-card.tsx:50,71; notifications/notification-bell.tsx:60; onboarding/hr-onboarding.tsx:376; onboarding/onboarding-parts.tsx:94,172,181; organization/masterdata.tsx:79; organization/org-chart.tsx:181,293,364; payroll/declaration.tsx:981,1089,1141,1191; payroll/reimbursement-parts.tsx:365; payroll/tax-statement.tsx:103; security/parts.tsx:30-43; system/system-pages.tsx:77}`; `app/globals.css:139-146`. `(auth)/signed-out.css` and `shell.css` already mirror the design's literal values; move them onto the same custom properties for one source, no visual change.

---

## 2. ICONS

### 2.1 Counts

| Measure | Value |
|---|---|
| Libraries | `lucide-react` only (151 files import it), plus inline SVG art (`app-sidebar.tsx:41-54`, signed-out art) |
| Distinct lucide icons | 166 |
| JSX icon elements | ~504 (single-line scan: 457) |
| Sizes in use | size-4 (16px) 282, size-3.5 (14px) 84, size-[15px] 30, size-3 11, size-5 10, size-[18px] 6, size-[13px] 2, size-8/9 4, others 7 — **6 small sizes** for the same role |
| Design sizes | page tabs 15px, inner tabs 14px, buttons 16px, inline/error 13px; stroke **1.75** dominant (2069 of 3,800 SVGs), tabs 1.8 |
| Explicit `strokeWidth` | ~84 of ~504 (1.75: 52, 1.9: 9, 2.25: 5, 2.5: 6, others) → **~83% of icons use lucide's default 2**, heavier than the design's 1.75 |
| Shell icons | follow the design: `icons.tsx:91` 16px/1.75, `icons.tsx:110` 14px/1.9, header 1.75 |
| Tab strips | 18 hand-rolled `role="tablist"` + `TabLinks` (22 call sites) + `SectionTabs` + `RunsTabs`; **only 1 strip has icons** (`email-templates.tsx:363`) |
| Icon-only buttons | 49 found; 49 have `aria-label` (none unlabeled); **2 have a visible tooltip** (`exits-parts.tsx:297`, `directory.tsx:333`) |
| `<Tooltip>` used | 2 files |
| Primary buttons | 150: 60 with leading icon, 90 without |
| Synonym icons | edit: `Pencil` 10 / `PencilLine` 6 / `SquarePen` 1; success: `Check` 27 / `CircleCheck` 17 / `BadgeCheck` 3; warning: `CircleAlert` 51 / `TriangleAlert` 12; refresh: `RefreshCw` 2 / `RotateCcw` 2; time: `Clock` 11 / `Clock3` 2 |

### 2.2 Design tab convention

Page-level tabs (`Leave.dc.html`, `Employees.dc.html` `.ac-tabs`): every tab has a **15px icon, stroke 1.8**, label, optional count pill `.ac-tab-n` (11px/600, `--surface-2` bg, 9px radius), `aria-busy`, `.is-loading` sweep, 46px tall, 8px gap, icon lifts 1px on hover. Sheet/drawer inner tabs (`Leave.dc.html:1359,1434`): 14px icon, stroke 1.8, optional error dot, 36–40px tall.

### 2.3 Missing-icon sites — tabs (all of them)

| ID | Location (file:line) | Current | Problem | Severity | Correction | Status | Evidence |
|---|---|---|---|---|--- | --- | --- |
| UX-F-017 | `components/app/kit.tsx:40-58` `TabLinks` (type has no `icon`); call sites: `app/(app)/admin/integrations/{page.tsx:24, email-sending/page.tsx:23, email-templates/page.tsx:23}`, `admin/settings/{page.tsx:20, legal:22, network:23, notifications:24, organisation:22, retention:23}`, `admin/users/page.tsx:39`, `appraisals/page.tsx:20`, `appraisals/team/page.tsx:20`, `hr/attendance/page.tsx:39`, `hr/leave/page.tsx:35`, `hr/leave/encashments/page.tsx:25`, `me/payroll/page.tsx:37`, `organisation/structure/page.tsx:37`, `projects/income/page.tsx:22`, `projects/settings/page.tsx:28`, `features/platform/platform-companies.tsx:726,754`, `features/projects/directory.tsx:129`, `features/payroll/runs-tabs.tsx:7` (→ `app/(app)/payroll/page.tsx:24`, `payroll/settlements/page.tsx:26`) | label + plain count text | No icon slot at all; count is plain muted text, not the pill; 12px py-3 not 46px; no hover lift | High (user-reported) | Add `icon: LucideIcon` (required) to the tab type, render `<Icon size={15} strokeWidth={1.8} aria-hidden>`; count → `.ac-tab-n` pill; one `TabStrip` used by all; icon names taken from each design screen's `tabs` data | Done | 87267594: TabLink.icon required |
| UX-F-018 | `features/employees/employees.tsx:797-818` (Profile sections) | label only | Missing icons (design Employees profile tabs carry icons) | High | Shared `Tabs` with icon | Done | 87267594 |
| UX-F-019 | `features/exits/exit-sheet.tsx:556-571` | label only | Inner sheet tabs: design 14px icons | Medium | as above, 14px | Done | 87267594 |
| UX-F-020 | `features/helpdesk/ticket-sheet.tsx:390-404` | label only | same | Medium | same | Done | 87267594 |
| UX-F-021 | `features/onboarding/hr-onboarding.tsx:143-157` (page tabs) | label only | Page-level, design 15px icons | High | same, 15px | Done | 87267594 |
| UX-F-022 | `features/onboarding/onboarding-sheet.tsx:416-430` | label only | inner | Medium | 14px | Done | 87267594 |
| UX-F-023 | `features/payroll/declarations.tsx:221-236` | label + count | page; count not pill | High | 15px + pill | Done | fa9a7b1b: a radio group in the export's segment look |
| UX-F-024 | `features/payroll/filing-tracker.tsx:233-249` | label + count | same | Medium | same | Done | fa9a7b1b: tabs with a panel, plus the Filter menu |
| UX-F-025 | `features/payroll/payroll-reports.tsx:78-93` | label only | page | High | 15px | Done | 87267594 |
| UX-F-026 | `features/payroll/reimbursement-parts.tsx:151-183` `SectionTabs` (→ `payroll-reimbursements.tsx:154`, `reimbursements.tsx:153`) | `[id,label]` tuples | no icon slot | High | tuple → `{id,label,icon,count}` | Done | 87267594 |
| UX-F-027 | `features/payroll/run.tsx:419-440`; `payroll/salary.tsx:94-112`; `payroll/tax-proof-verification.tsx:515-545`; `platform/platform-companies.tsx:481-505`; `projects/directory-forms.tsx:406-420` (steps); `projects/project-sheet.tsx:61-75` | label only | 6 more strips without icons; each re-implements roving tabindex/arrow keys (two of them hard-code two-tab toggling) | Medium | Replace all with the shared `Tabs` (Radix Tabs gives keyboard handling) | Done | 87267594 |
| UX-F-028 | `features/notifications/notifications-page.tsx:206-222` (filter tabs), `features/payroll/statutory-rules.tsx:732-745` (segment) | label only | These are segmented filters (design `.seg`, no icons) — acceptable without icon, but they use `role="tab"` without panels | Low | Use the segment pattern (`radio-group`) or keep tabs with `aria-controls` | Done | Every role=tab strip has aria-controls and a panel; filters are radios or pressed buttons |
| UX-F-029 | `features/notifications/email-templates.tsx:352-366` | icon `size-3.5`, default stroke 2 | The only iconed strip; stroke differs from design 1.8 | Low | Shared component normalises size/stroke | Done | Tab icons at stroke 1.8 |

### 2.4 Other icon findings

| ID | Location (file:line) | Current | Problem | Severity | Correction | Status | Evidence |
|---|---|---|---|---|--- | --- | --- |
| UX-F-030a | ~420 icons without `strokeWidth` across features (e.g. `kit.tsx:96,104,119`, `my-separation.tsx:216`, `reimbursements.tsx:820`) | lucide default 2 | Heavier than design 1.75; shell icons are 1.75, so the shell and module bodies look different weights | Medium | One wrapper or global CSS: `[data-slot] svg.lucide{stroke-width:1.75}` / a `<Icon>` wrapper with `strokeWidth={1.75}` default; remove the per-site 1.9/2.25/2.5 except deliberate check marks | Done | `LucideProvider` (`components/app/icon-defaults.tsx`) around the whole app in `app/layout.tsx` sets the default line weight to 1.75; an icon naming its own weight keeps it; `icon-defaults.test.tsx` (f6a267d7) |
| UX-F-031 | Icon size scatter: size-4 282, size-3.5 84, size-[15px] 30, size-3 11, size-[13px] 2, size-[18px] 6 | arbitrary per site | Same role, different sizes; e.g. close `X` is size-3 (`exits-parts.tsx:374`, `helpdesk-parts.tsx:314`), size-3.5 (`reimbursement-parts.tsx:577`), size-4 (`file-parts.tsx:143`, `dialog.tsx:30`) | Medium | Size by role: button/nav 16, page tab/header action 15, inner tab/row action/chip 14, inline text/error 13 — as tokens (`--ac-icon-sm/md/lg`) | Done | One size per role across the modules (wave 2 commits); 14px kept where a design row asks for it (UX-D-006) |
| UX-F-032 | 47 of 49 icon-only buttons (e.g. `attendance/month-view.tsx:100,103`, `exit-sheet.tsx:597,606`, `salary.tsx:466,540`, `my-timesheet.tsx:536,549`, `onboarding-settings.tsx:317`, `my-tax-proofs.tsx:315`, `settlement-parts.tsx:50`, `planner.tsx:71,75`) | `aria-label` only | No visible tooltip; design gives icon buttons `data-tip` (Employees 11, Leave 11, Main 5) and CS §13 specifies Tooltip 400ms | Medium | `IconButton` component = button + Tooltip(label) + `aria-label`; migrate the 47 | Done | IconTip on the icon-only buttons (wave 2 commits) |
| UX-F-033 | Edit icon `Pencil`(10)/`PencilLine`(6)/`SquarePen`(1); success `Check`/`CircleCheck`/`BadgeCheck`; warning `CircleAlert`/`TriangleAlert`; `Loader2` (deprecated alias of `LoaderCircle` in lucide 1.x) | mixed | Same action drawn differently across modules | Low | Icon map in `components/app/icons.ts` (edit, delete, approve, warn, info, busy) and lint rule against direct imports of the synonyms | Done | Pencil, CircleCheck, TriangleAlert, CircleAlert, Trash2, Download; no Loader2 |
| UX-F-034 | 90 primary buttons without a leading icon (list in §3 data: e.g. `access/users-roles.tsx:233,428,760`, `employees/employees.tsx:269,769,1020,1796`, `payroll/run.tsx:382,466,1188`, `platform/platform-companies.tsx:180,249,403,690`, …); 60 with | mixed | Header/page-level actions in the design carry icons ("Apply leave" cal, "Apply again" plus, Export); dialog submits are plain. App mixes both inside the same tier | Low | Rule: page-header and toolbar actions have a leading icon; dialog footers do not. Fix page-header ones only | Done | Leading icons on page and header primary actions through Busy |
| UX-F-035 | `components/app/kit.tsx:93` `EmptyState` | always `Inbox` size-8 | Generic icon for every empty state; acceptable but not contextual (design empty states are mostly text-only) | Low | Optional `icon` prop; default none to match design | Done | No change: design empty states are text-first; the kit icon is neutral |
| UX-F-036 | `components/shell/app-header.tsx:76` | `ChevronRight` breadcrumb separator without `aria-hidden` | Decorative SVG exposed | Low | add `aria-hidden="true"` | Done | Breadcrumb separators sit in aria-hidden li; page art aria-hidden (576cea96) |
| UX-F-037 | `components/app/kit.tsx:24-34` `PageHeader` | no icon | Matches design (h1 has no icon) — no change. Status pills (`kit.tsx:60-75`) use the dot like the design — no change | Info | — | Done | No change needed (matches design) |

---

## 3. ASYNC BUSY STATES AND LAYOUT SHIFT

### 3.1 Counts

| Measure | Value |
|---|---|
| Shared busy helpers | **3 copies**: `components/app/kit.tsx:116-123` `Busy`; `features/security/parts.tsx:39-46` `Busy`; `features/auth/form-parts.tsx:197-209` `SubmitButton` |
| Button systems | kit class strings (829 uses, raw `<button>` 675), shadcn `components/ui/button.tsx` (23 `<Button>`), security/parts duplicate classes |
| Hard-coded "…ing…" busy labels | **169 in 86 files** |
| `<Busy>` uses (spinner + label swap) | 104 |
| Inline `busy ? "Xing…" : "X"` (label swap, no spinner) | 20 (`second-admin.tsx:153`, `command-palette.tsx:118`, `exit-forms.tsx:365`, `exit-settings.tsx:459`, `my-separation.tsx:223,603`, `helpdesk-settings.tsx:226`, `ticket-form.tsx:184`, `joiner-form.tsx:258`, `my-tax-proofs.tsx:405`, `payroll-loans.tsx:241`, `payroll-reimbursements.tsx:132,200`, `reimbursements.tsx:298,408,822`, `tax-proof-verification.tsx:471,492`, `planner.tsx:364,420`) |
| `FormDialog` (always "Saving…") | 133 call sites, `kit.tsx:241-245` |
| `disabled={busy…}` | 374 |
| `aria-busy` on buttons | 16 (`declaration.tsx:500,509,1119`, `declarations.tsx:731`, `run.tsx:347,360,373`, `settlements.tsx:625`, `settlement-parts.tsx:192`, `statutory-outputs.tsx:385,463`, `payslips.tsx:278`, `my-tax-proofs.tsx:404`, `notifications-page.tsx:125,178`, `directory-forms.tsx:100`) — **~95% of busy buttons have none** |
| Re-entrancy guard | 50 `if (busy) return`-style state checks; **1 ref guard** (`dashboard.tsx:485-488`) |
| `useTransition`/`useActionState`/`useFormStatus` | 0 |
| Loading: `LoadingRows` skeletons | 221 (rows=4: 90, 3: 41, 2: 35, 1: 15, 5: 13, 6: 1, default: 3) |
| Loading: plain "Loading…" text | ~11 (`my-attendance.tsx:103`, `exit-sheet.tsx:540`, `ticket-sheet.tsx:379`, `onboarding-sheet.tsx:366`, `letterhead-images.tsx:51`, `platform-limits.tsx:69`, `hr-policies.tsx:136`, `project-detail.tsx:446`, `save-report-dialog.tsx:39`, `saved-reports.tsx:561`, `security/parts.tsx:93-94`) |
| Refetch (filter/search/after mutation) indicator | none — `use-load.ts:24` keeps old data and shows nothing (good: no flash; bad: no feedback) |
| Full-page spinners for small operations | none found (good) |
| Toast system | none (CS §14 approves Sonner; app shows messages in place; recorded in IMPLEMENTATION_DECISIONS.md:2331,2604 "the kit has no toast") |
| In-place success banners (`bg-ac-success-soft px-4 py-3`) | 57; error banners `role="alert"` + `bg-ac-error-soft` 54; conditional `{problem && <…>}` inserts ≥44 |
| Status lines that grow padding when filled | 7 (`live-sessions.tsx:85`, `security-requests.tsx:315`, `users-roles.tsx:346`, `ip-allowlist.tsx:161`, `platform-requests.tsx:56,180`, `planner.tsx:79`) |

### 3.2 Design's own busy pattern (DS:178-186, sample at DS:882)

`.btn:has(> .busyov){color:transparent; pointer-events:none}`, icons inside hidden (`opacity:0`), `.btn:disabled:has(> .busyov){opacity:1}`, overlay `.busyov` absolutely fills the button with three bouncing `.dots` (22×10px, 1s linear, colour from `--busy-c`: primary-fg on primary, error on danger), fading in 150ms. Width never changes because the label stays in the box. Tabs: `aria-busy` + underline sweep.

### 3.3 Findings

| ID | Location (file:line) | Current | Problem | Severity | Correction | Status | Evidence |
|---|---|---|---|---|--- | --- | --- |
| UX-F-030 | `components/app/kit.tsx:116-123` (104 uses); `security/parts.tsx:39-46`; `auth/form-parts.tsx:197-209` | prepends 16px spinner + gap and swaps label to "Saving…" etc. | Button **grows** by spinner(16)+gap(8)+label delta (e.g. "Save"→"Saving…" ≈ +45px); in `flex-wrap` footers and table rows it reflows neighbours; leading icon in children vanishes and is replaced | High | Shared pattern §3.4: keep label, swap leading icon for same-size spinner, or overlay dots for icon-less buttons | Done | 87267594: Busy, busy.test.tsx |
| UX-F-038 | 20 inline ternaries (list §3.1) e.g. `my-separation.tsx:216-223`, `reimbursements.tsx:820-822`, `exit-forms.tsx:355-365` | static icon stays, label swaps | Width changes; no motion feedback at all; icon keeps implying "ready" | High | Same component | Done | No label swaps left; Busy everywhere |
| UX-F-039 | `components/app/kit.tsx:241-245` `FormDialog` (133 uses) | busy label hard-coded "Saving…" | Wrong verb for "Reject" (3), "Remove" (2), "Send to HR" (2), "Send for approval" (2), etc.; width change in dialog footer | High | Keep `submitLabel`; busy shown by the indicator + sr-only live text derived from the verb | Done | 87267594: FormDialog guard, busy.test.tsx |
| UX-F-040 | 374 `disabled={busy}` sites incl. `kit.tsx:238,241` | native `disabled` + `disabled:opacity-60` | Focused submit becomes disabled → focus drops to `<body>` (inside dialogs Radix may refocus first element); button dims to 60% (design keeps opacity 1 when busy, DS:182); screen reader gets no state | Medium | Busy = `aria-disabled="true"` + `aria-busy="true"` + click guard; keep `disabled` only for "not allowed yet" | Done | 3f745cfa Busy restores focus; busy buttons moved to Busy (wave 2) |
| UX-F-041 | ~95% of busy buttons (16 with `aria-busy` of ~330 busy buttons) | no `aria-busy` | AT users not told the action is running | Medium | Built into the shared button | Done | Busy sets aria-busy and announces; hand-set aria-busy removed |
| UX-F-042 | 50 state guards e.g. `hr-announcements.tsx:304`, `sign-in-form.tsx:107,215`, `password-reset-forms.tsx:37,139`, `kit.tsx:229` | `if (busy) return` on state | Relies on re-render between events; fast double-activation (Enter + click, keyboard repeat, or two handlers in one tick) can run twice; only `dashboard.tsx:485-488` uses a ref | Medium | `useAsyncAction()` hook with `useRef` in-flight flag (copy dashboard's pattern), returns `{run, busy}`; all mutations go through it | Done | React flushes each discrete event, so the second activation meets a disabled button; busy.test.tsx proves click, click, Enter, click runs once |
| UX-F-043 | `components/app/kit.tsx:77-86` `LoadingRows` (221 uses) | N × `h-14` grey bars | Not shaped like the table/card it stands for (header row, column widths, row height 40–48px); content swap shifts layout; uses pulse not shimmer | Medium | `TableSkeleton({columns, rows})` matching row height and header; `CardSkeleton`; reserve min-height equal to typical content | Done | 87267594: LoadingRows row shapes |
| UX-F-044 | ~11 plain "Loading…" text sites (§3.1) | text line | Inconsistent with skeletons elsewhere; one-line text then larger content → shift | Low | Use the skeletons; sheets use a pane skeleton | Done | Skeletons of the final shape; Loading options inside native selects stay |
| UX-F-045 | `components/app/use-load.ts:24` (126 screens), search `inventory.tsx:108`, `person-picker.tsx:25` | stale data kept, no indicator | Filter/search/tab refetches give no feedback; user re-clicks | Medium | Expose `refreshing` from `useLoad`; show a thin top progress/sweep on the table header or `aria-busy` on the region; tabs get `.is-loading` sweep (DS:186) | Done | use-load.ts onRefreshing, refresh-bar.tsx in the top bar; covers every useLoad screen |
| UX-F-046 | 18 tab strips + `TabLinks` | panels conditionally mount (`tab === "x" && …`, 13 sites; `employees.tsx:835-838`) and each shows `LoadingRows` | Tab switch shows skeleton with different height → jump; no tab-level busy | Medium | Keep panel min-height; tab `aria-busy` + sweep while its data loads | Done | 87267594 |
| UX-F-047 | `kit.tsx:228-235` FormDialog problem; `users-roles.tsx:349-353`, `second-admin.tsx:146-148`, `security-requests.tsx:493-497` and ≥44 `{problem && …}` | error banner inserted at top | Inserting above fields pushes the form down and away from the button just pressed; in dialogs it moves fields under the pointer | Medium | Put the refusal message directly above the footer buttons (where the eye is), or reserve the slot; focus it (`first-error-focus.ts` exists) | Done | a59e90bd FormDialog; screen-level problems beside their actions or as error toasts (wave 2) |
| UX-F-048 | 7 status lines that gain padding when filled (§3.1), 57 success banners | in-place `role="status"` banner appears/disappears | Content below shifts down on every save and back on dismiss; CS §14 approves Sonner toasts ("one async action maps to one toast that changes phase") | Medium | Either adopt the approved Sonner toast (single phased toast per action, `role=status/alert`) — owner decision since IMPLEMENTATION_DECISIONS.md:2331,2604 chose in-place — or make in-place messages overlay/reserve space | Done | 04094b3a, cba054ec, 5fbfe2e9, ea544d8a |
| UX-F-049 | `kit.tsx:147,188` field errors `{error && <p>}` | inserted under field | 16px shift per invalid field on submit; acceptable and design-matching (DS:885 error line under input) | Low | Leave; optionally `min-h` only on dense grids | Done | No change: the error line under the field is the design's (DS:885) |
| UX-F-050 | Duplicate messages | none found | No toast system, so no duplicate toasts; risk only if Sonner is added — enforce "one toast id per action" | Info | — | Done | d6f098e5: one toast per id, at most three; toast.test.tsx |
| UX-F-051 | Busy icon-only buttons: `salary.tsx:466` Trash2, `onboarding-settings.tsx:317` Trash2, `my-timesheet.tsx:549` Trash2, `my-tax-proofs.tsx:315`/`reimbursement-parts.tsx:572`/`tax-proof-verification.tsx:652` Download | no busy state seen | Icon-only destructive/download actions give no in-flight feedback | Medium | IconButton busy: swap icon for same-size spinner, `aria-busy` | Done | Icon-only busy buttons swap their icon for the spinner |
| UX-F-052 | `features/security/parts.tsx:30-37` | duplicate `buttonClass/primaryClass/dangerClass` built on shadcn Button | Third button style family; drift risk | Low | Delete; import from the shared button | Done | 87267594 |

### 3.4 Proposed shared pattern

One `ActionButton` (wrapping the kit classes / `components/ui/button.tsx` variants) plus `useAsyncAction`:

```tsx
const { run, busy } = useAsyncAction(save);          // useRef in-flight guard: second call returns the same promise
<ActionButton variant="primary" icon={Save} busy={busy} onClick={run}>Save</ActionButton>
<ActionButton variant="ghost" iconOnly icon={Trash2} label="Delete row" busy={busy} onClick={run} />
```

Rules:
1. **Dimensions never change.** The label text never changes while busy (no "Saving…" swap). Width/height come from the idle content.
2. **Button with a leading icon:** the icon is replaced by a spinner of the same box (`size` from the icon role, `LoaderCircle`, `animate-ac-spin` 800ms linear, `motion-reduce:` static).
3. **Icon-only button:** the icon is replaced by the same-size spinner; tooltip and `aria-label` unchanged.
4. **Button without an icon:** the design's `busyov` — label kept in the DOM with `color: transparent`, centred `.dots` overlay (22×10, `--busy-c` per variant), fade-in 150ms. This is exactly DS:178-186, so it needs no design exception.
5. **State and AT:** `aria-busy="true"`, `aria-disabled="true"` (not `disabled`, so focus stays), `pointer-events` guard, opacity stays 1; a visually hidden polite live region announces "Saving" / "Rejecting" derived from the verb, once.
6. **No double submit:** `useAsyncAction` keeps an in-flight `useRef` (as `dashboard.tsx:485-488`), ignores re-entry, and forms call it from `onSubmit` so Enter and click share one guard. Cancel stays enabled unless the request cannot be abandoned.
7. **Surfaces:** tabs get `aria-busy` + underline sweep (DS:186); tables keep their data and show a header sweep during refetch; first load uses a table-shaped skeleton with reserved height.
8. Retire `Busy` (kit.tsx:116, security/parts.tsx:39), `SubmitButton`'s label swap (form-parts.tsx:197), the 20 ternaries and the 169 hard-coded "…ing…" labels.

Migration order (most traffic first): `FormDialog` (133 dialogs in one edit) → `Busy` (104) → 20 ternaries → auth `SubmitButton` → icon-only buttons → `aria-busy` sweep.

---

## Notes and limits
- Counts from regex scans; multi-line JSX elements may be missed, so icon and button counts are lower bounds.
- Not checked in a browser (instruction). The "no motion on dialogs" finding is from the absence of the utility definitions; confirm on the running demo by opening any dialog.
- Out of scope but seen: the kit's buttons are `h-9` and `rounded-lg` (36px, 10px), while DS:875 says "Buttons · 32 px · 4 px radius". Check this against the candidate r1 overlay before changing it.
