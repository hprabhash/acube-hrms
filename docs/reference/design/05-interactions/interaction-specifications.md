# Interaction specifications

These behaviours are part of the design. Each one was built and tested in the prototype; this file is the written spec. Durations use the motion tokens: fast 150ms, base 200ms, slow 320ms. Everything respects `prefers-reduced-motion` (no transforms; fades only, or instant).

## 1. Sidebar collapse and expansion

- **Trigger:** the toggle button at the left of the header (`aria-expanded`, `aria-controls="sidebar"`), and the keyboard shortcut `[`.
- **Expanded → collapsed:**
  - Width animates 256 → 64px (320ms, `cubic-bezier(.32,.72,0,1)`); labels fade out immediately.
  - Group labels collapse into 11px separator gaps with no extra spacing, so the icon column is continuous.
- **Collapsed:**
  - Each item is a 40px square icon button.
  - Hover or keyboard focus shows a tooltip that covers the icon: it starts at the icon's left edge, reveals left-to-right and shows the full label, keeping the item clickable.
  - Count badges become a small dot on the icon.
- The footer context row (branch / viewing as) collapses to the 32px branch monogram.
- The state persists per user (cookie `acube.sidebar=open|collapsed`). The server renders the right width to avoid layout shift.
- The page content area animates its left edge with the sidebar, and sticky elements keep their alignment.

## 2. Mobile navigation (< 900px)

The prototype stacks the full sidebar above the content at small widths. **That is not an acceptable production behaviour.** The mobile tablet/phone screenshots hide that list for this reason. Implement instead:

- A compact top bar: hamburger (opens navigation), logo mark, page title, then search, notifications and avatar icons.
- Navigation opens in a left Sheet (shadcn `Sheet side="left"`, 86vw max 320px). It holds the same groups and items as the desktop sidebar, with the branch/role context at the bottom.
- The sheet traps focus, closes on Escape, on scrim tap, and after navigating, and returns focus to the hamburger.
- Primary page actions stay visible in the page header. Secondary actions move into a "More" menu.
- Timesheets on mobile use the dedicated mobile layout (`13-02_timesheet-mobile-layout.png`): a week strip, day list, bottom bar with week total, "Add entry" and "Submit week".

## 3. Header

- **Search field:** focusing it, or pressing Ctrl/⌘ K, opens the command palette.
- **Quick action button:** depends on the role (Request leave / Payroll run / Add employee / Raise ticket).
- **Theme toggle:** see §14.
- **Notifications bell:** opens a 380px popover with the latest 8 items and a "View all" link to Notifications. Unread items show a dot. Opening the popover marks the visible items as seen, not read.
- **Avatar menu:** My profile, Keyboard shortcuts (`?`), Theme, Sign out.

## 4. Dropdown menus and popovers

- They anchor to the trigger element (bottom-start by default) and flip or shift to stay inside the viewport. They are never centred on screen.
- Open on click; arrow keys move between items, Home/End jump, typing a letter jumps to it, Escape closes and returns focus to the trigger.
- Filter and sort popovers stay open while toggling multiple values. They close on outside click or Escape.
- Entrance: fade + 4px slide, 150ms.

## 5. Modal dialogs and drawers

- **Drawer (create/edit):**
  - Slides in from the right (200ms) over a scrim that dims the page (`--ac-scrim`). Background scroll is locked.
  - The first field is focused on open.
  - Escape or the scrim closes it. With unsaved changes it asks "Discard changes?" (AlertDialog).
  - The primary button submits.
- **Preview sheet:**
  - Same motion. Clicking another row while the sheet is open swaps its content without re-animating.
  - Previous/next footer buttons step through the **current filtered and sorted list** and show the neighbouring names.
  - ← / → keys also step when focus is inside the sheet but not in an input.
- **Dialog:** centred and scale-in from 98% (150ms). AlertDialog for confirmations.
- Only one overlay at a time, except an AlertDialog on top of a drawer.

## 6. Tables: search, filter, sort, group, view

- **Search** filters as you type (debounce 250ms) across the visible text fields of each row. There is a clear button inside the field. The URL keeps `?q=`.
- **Filter:** a popover lists filter dimensions; each dimension shows its values with counts. Selected values appear as chips under the toolbar.
  - Clicking a chip opens that dimension's values anchored to the chip.
  - The × on a chip removes it; "Clear all" appears when there are 2 or more chips.
  - The Filter button shows the count of active values.
- **Sort:** a dropdown of sortable columns plus ascending/descending. Column headers are also clickable, with `aria-sort`.
- **Group:** a dropdown of groupable dimensions or "No grouping".
  - Group headers show the value and count and collapse on click (chevron rotates).
  - Some views open grouped by default (tax slabs by regime, components by type).
- **Status tabs** (right side) are a quick filter. Counts in tabs reflect the current search and filters.
- **View toggle:** table or cards. The choice persists per table.
- **Sticky behaviour:** the toolbar, chips and header row stay pinned below the page header while the body scrolls. The footer stays pinned to the bottom, docked in the panel corner.
- **Selection:** checking rows reveals the floating selection bar (slides up 200ms). Bulk actions apply to the selected rows and confirm when destructive. "Clear" deselects all.
- **Row click** opens the preview sheet. Buttons inside rows (Approve, Open, Edit) act without opening it.

## 7. Pagination

Page size defaults to 25 (prototype samples show 8 to fit screenshots). Changing filters resets to page 1. Prev/next are disabled at the ends. Keep `?page=` in the URL. "Showing 26–50 of 214" updates live.

## 8. Search (global)

- **Command palette:** groups for People, Requests, Pages and Actions; results update as you type.
- Enter opens the highlighted result; ↑/↓ move the highlight.
- Recent searches show when the query is empty. No result: "No matches for “x”", with a suggestion to search the help desk.

## 9. Form validation

See `form-validation.md`. In short: validate on the first submit, then live; show errors inline under the field; focus the first error; keep the user's input.

## 10. Multi-step forms

Used in: Sign-in help (forgot → OTP → reset → done), Tax declaration (sections as steps), Onboarding checklist, Payroll run stepper, Exit clearance.

- A step indicator shows all steps, the current one, and completed steps with checks.
- "Back" never loses entered data. "Next" validates only the current step.
- Long forms autosave as drafts ("All changes saved · last autosave 13:31"), as on Timesheets and Tax declaration.
- The final step shows a review summary before submit. After submit, the form locks and shows a status ("Submitted · waiting for approval") with a withdraw option while still pending.

## 11. Approval actions

- **Single approve:** an inline "Approve" button or the sheet action. It is optimistic: the row status changes immediately, and a success toast offers "Undo" for 6s.
- **Reject:** always asks for a reason (required textarea in a small dialog). The reason is shown to the requester.
- **Bulk approve:** select rows, then the selection bar's primary action, then a summary confirm ("Approve 3 claims totalling ₹21,140?").
- **Permission:** approval buttons appear only for users with the approval permission for that requester (reporting line, or the HR / payroll role). Otherwise the status is read-only.
- **Escalation:** items older than the SLA show an "Overdue" badge. Approvers see counts in the sidebar badge.
- After approval the next approver is notified. Steps are shown in the request's timeline: Submitted → Manager → Payroll/HR → Done.

## 12. Notifications

- **In-app:** bell popover plus the Notifications page. Filters: All, Approvals, Payroll, Leave, System; "Mark all read".
- Each item: icon, title, one-line detail, relative time, and a deep link that opens the exact record (sheet or tab).
- Real-time arrival: the bell gets a dot and a subtle toast **only for actionable items** (approvals assigned to you, payslip ready).
- **Email and Teams:** the templates live in Integrations › Email templates. Preferences per category are under My profile.

## 13. Loading indicators and asynchronous actions

See `loading-and-error-states.md`. Every async action:

1. disables its trigger and shows a busy state;
2. shows a toast in the `loading` phase with a specific title ("Generating bank advice…");
3. resolves to `success` (with a next-step action like "Download") or `error` (with "Retry" and the reason). Nothing was changed if it failed, and the error says so.

## 14. Theme switching

- Options: Light, Dark, System (default System). The header toggle cycles Light ↔ Dark; the avatar menu offers all three.
- Implementation: `next-themes` with `attribute="class"`; the `dark` class goes on `<html>`. All colours come from tokens, so no component has theme-specific code.
- The choice persists (cookie for server rendering, to avoid a flash). Changing theme crossfades background and text colour for 250ms; no other animation.

## 15. Empty states

Every list, table, chart and panel has one. It says what will appear here and how to start ("When you apply for leave or work from home, your requests show up here"), with one action if the user can start it. No illustrations. Filtered-empty is different: "No employees match these filters", with a "Clear filters" action.

## 16. Permission-restricted actions

- **Hide** navigation items and pages the user can't access. Direct URL access shows the 403 System page with a "Request access" action, which raises a help desk ticket.
- **Inside a page:**
  - Hide actions the user can never perform.
  - **Disable** actions that are temporarily unavailable, with a reason tooltip. Example: "Bank advice: available after the run is approved".
- **Sensitive values** (bank account numbers, IDs, shared passwords) are masked by default. Revealing one requires the right permission, may ask for a reason, is logged in the Audit log, and re-masks on leaving the page.
- **Read-only views:** non-HR users see the published holiday calendar only, with no draft years and no edit controls. Employees see only their own records.

## 17. Keyboard shortcuts

| Keys | Action |
|---|---|
| Ctrl/⌘ K | Command palette |
| `[` | Collapse/expand sidebar |
| `?` | Shortcuts dialog |
| `g` then `d` / `t` / `l` / `p` | Go to Dashboard / Timesheets / Leave / Payroll |
| ← / → | Previous / next record in a preview sheet |
| Esc | Close the top overlay |

## 18. Sign-in page specifics

- The card has a slowly rotating conic-gradient border (2.25px). It stops under reduced motion.
- **Password field:** the eye icon toggles visibility (the icon morphs over 200ms) and has the label "Show password"/"Hide password".
- **"Keep me signed in"** is a Switch.
- **"Forgot password?"** goes to the Sign-in help flow.
- The background photo loads progressively: an LQIP blur first, then 960px and 1600px versions.
- The footer pill reads "© ACubetech Solutions Pvt Ltd 2026. All rights reserved. · Need help? it.support@acubetechnologies.in". The upcoming-holidays card sits above it.
- **Mobile gap:** at 390px the prototype's card overflows. Production must centre the card at full width minus 32px below 640px, and hide the holiday card.
