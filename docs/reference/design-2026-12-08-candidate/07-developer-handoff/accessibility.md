# Accessibility

> **Candidate r1 copy (2026-12-08), approved by the owner on 2026-12-08** as part of the current reference. Changes from the 2026-12-08 import: §1 control borders, avatars, dark destructive button and tooltip; §2 and §4 prototype conformance notes. Measurements and test limits are in [`../ACCESSIBILITY-REPORT.md`](../ACCESSIBILITY-REPORT.md).

Target: **WCAG 2.2 AA** for every screen, in both themes.

## 1. Contrast (measured from the tokens)

Ratios were computed from `design-tokens.json`, with semi-transparent soft backgrounds composited over the card colour.

| Theme | Pair | Foreground | Background | Ratio | Result |
|---|---|---|---|---|---|
| light | Body text on card | `--ac-fg` | `--ac-card` | 15.69:1 | pass |
| light | Secondary text on card | `--ac-fg-2` | `--ac-card` | 10.01:1 | pass |
| light | Muted text on card | `--ac-muted` | `--ac-card` | 5.90:1 | pass |
| light | Muted text on page | `--ac-muted` | `--ac-bg` | 5.50:1 | pass |
| light | Faint text (disabled/placeholder) on card | `--ac-faint` | `--ac-card` | 2.24:1 | Disabled text is exempt; FAILS as placeholder (use --ac-muted) |
| light | Text on primary button | `--ac-primary-fg` | `--ac-primary` | 5.86:1 | pass |
| light | Link on card | `--ac-link` | `--ac-card` | 5.86:1 | pass |
| light | Text on primary-soft | `--ac-primary-soft-fg` | `--ac-primary-soft` | 8.84:1 | pass |
| light | Success text on success-soft | `--ac-success` | `--ac-success-soft` | 4.71:1 | pass |
| light | Warning text on warning-soft | `--ac-warning` | `--ac-warning-soft` | 5.45:1 | pass |
| light | Error text on error-soft | `--ac-error` | `--ac-error-soft` | 5.79:1 | pass |
| light | Info text on info-soft | `--ac-info` | `--ac-info-soft` | 5.18:1 | pass |
| light | Control border on card (non-text, 3:1) | `--ac-input` (alias of `--ac-muted`, candidate r1) | `--ac-card` | 5.90:1 | pass |
| light | Destructive button text | `--ac-primary-fg` | `--ac-error` | 6.57:1 | pass |
| light | Tooltip text (candidate r1) | `--ac-fg` | `--ac-popover` | 15.69:1 | pass |
| light | Grouping border, decorative (card, option card, chip) | `--ac-border-strong` | `--ac-card` | 1.47:1 | not a control boundary |
| light | Focus ring on card (non-text, 3:1) | `--ac-ring` | `--ac-card` | 3.53:1 | pass |
| dark | Body text on card | `--ac-fg` | `--ac-card` | 15.74:1 | pass |
| dark | Secondary text on card | `--ac-fg-2` | `--ac-card` | 11.82:1 | pass |
| dark | Muted text on card | `--ac-muted` | `--ac-card` | 7.30:1 | pass |
| dark | Muted text on page | `--ac-muted` | `--ac-bg` | 7.75:1 | pass |
| dark | Faint text (disabled/placeholder) on card | `--ac-faint` | `--ac-card` | 2.84:1 | Disabled text is exempt; FAILS as placeholder (use --ac-muted) |
| dark | Text on primary button | `--ac-primary-fg` | `--ac-primary` | 5.19:1 | pass |
| dark | Link on card | `--ac-link` | `--ac-card` | 8.33:1 | pass |
| dark | Text on primary-soft | `--ac-primary-soft-fg` | `--ac-primary-soft` | 7.78:1 | pass |
| dark | Success text on success-soft | `--ac-success` | `--ac-success-soft` | 6.89:1 | pass |
| dark | Warning text on warning-soft | `--ac-warning` | `--ac-warning-soft` | 7.33:1 | pass |
| dark | Error text on error-soft | `--ac-error` | `--ac-error-soft` | 6.47:1 | pass |
| dark | Info text on info-soft | `--ac-info` | `--ac-info-soft` | 7.25:1 | pass |
| dark | Control border on card (non-text, 3:1) | `--ac-input` (alias of `--ac-muted`, candidate r1) | `--ac-card` | 7.30:1 | pass |
| dark | Destructive button text (candidate r1) | `--ac-card` | `--ac-error` | 7.65:1 | pass (white was 2.41:1) |
| dark | Tooltip text (candidate r1) | `--ac-fg` | `--ac-popover` | 14.24:1 | pass |
| dark | Grouping border, decorative (card, option card, chip) | `--ac-border-strong` | `--ac-card` | 1.46:1 | not a control boundary |
| dark | Focus ring on card (non-text, 3:1) | `--ac-ring` | `--ac-card` | 5.82:1 | pass |

**Input and control borders (candidate r1, resolved without a new colour).** The import's gap (about 1.5:1) is closed by making `--ac-input` an alias of the existing `--ac-muted` token in both themes. The import proposed new hex values (`#8E8E93`, `#6B6B6B`); they are not used, because the refinement may not add colours. Inputs, textareas, select triggers, search fields, one-time-code boxes, checkboxes, radios and the switch's off track use `--ac-input`. Cards, dividers, chips and option-card outlines keep `--ac-border-strong` or `--ac-border`: they group content and are not what identifies a control. In an option card, the radio circle identifies the control.

**Avatar initials (candidate r1).** The text token depends on the palette slot, so each pair reaches at least 4.5:1 (light 4.96:1 to 10.73:1; dark 4.63:1 to 14.35:1). See component-specifications.md §12.

**Placeholders** use `--ac-muted` (passes), never `--ac-faint`.

## 2. Keyboard navigation

*Candidate r1 prototypes:* a skip link comes first; navigation items, tabs and links are real `<a href>`; fields are real `<input>` or `<textarea>` with `<label for>`; option cards wrap a native radio in a named `radiogroup`; rows that open a sheet have `tabindex="0"`. Focus trapping and focus return are specified here but are **not** implemented in the static prototypes.

- Everything clickable is a real `<button>` or `<a>`. Rows that open a sheet are focusable (`tabindex="0"`, Enter/Space opens), with the row's primary cell as the accessible name.
- **Logical tab order:** skip link ("Skip to content") → sidebar → header → page.
- **Focus management:**
  - Opening a drawer, sheet, dialog or menu moves focus inside and traps it. Closing returns focus to the trigger.
  - After a successful save the drawer closes and focus returns to the row or the "Add" button.
- **Shortcuts:** see interaction-specifications.md §17. Single-key shortcuts can be turned off in profile settings (WCAG 2.1.4).
- **Composite widgets** follow WAI-ARIA patterns:
  - tabs: arrow keys move, Enter/Space activates;
  - menus: arrows, Home/End, typeahead;
  - segmented controls: radiogroup;
  - switches: Space;
  - the sidebar in collapsed mode stays reachable with arrows.
- **Org chart:** focusable canvas; arrow keys pan, +/− zoom; nodes are reachable as a tree list for screen readers.

## 3. Focus states
2px solid `--ac-ring` outline, 2px offset, on every interactive element (`:focus-visible`). The ring passes 3:1 in both themes. Never remove outlines without a replacement.

## 4. Screen-reader labels

- **Icon-only buttons:** `aria-label` ("Previous page", "Copy password", "Close"), plus a tooltip.
- **Status pills:** the text carries the meaning; the dot is `aria-hidden`.
- **Charts:** `role="img"` with an `aria-label` summary ("Hours this week: Monday 8, Tuesday 3.5…"), plus a "View as table" toggle.
- **Masked values:** visible "••••3412", with `aria-label="PAN ending 3412, hidden"`. Reveal buttons have `aria-pressed`.
- **Live regions:**
  - toasts: `role="status"`, or `role="alert"` for errors;
  - form error summary: polite;
  - autosave status: polite;
  - table result counts after filtering: polite ("214 employees, 12 shown").
- **Landmarks:** `<nav aria-label="Main">`, `<header>`, `<main>`, `<aside>` for right columns; breadcrumb `<nav aria-label="Breadcrumb">`.
- **Tables:** real `<table>` with `<th scope>`, `aria-sort` on sortable headers, and a caption (visually hidden when needed).
- The language is set on `<html lang="en-IN">`; Tamil content gets `lang="ta"`.

## 5. Form error announcements
See form-validation.md. Each field links its error with `aria-describedby` and `aria-invalid`. On submit, focus moves to the first error and a polite summary announces the count.

## 6. Touch targets
At least 24×24px everywhere (WCAG 2.5.8), and **44×44px below 900px**. 28px small buttons and 32px icon buttons get an expanded hit area via padding or a pseudo-element on touch layouts. Switches (40×22) get a 44px hit area.

## 7. Motion
Respect `prefers-reduced-motion`: no lift, scale or slide animations; sidebar width changes instantly; the sign-in border animation stops; skeleton shimmer becomes static.

## 8. Responsive tables
Below 900px, tables switch to card view (one card per row, key fields as label/value pairs, actions in a menu). Wide financial tables (payroll register, salary register) keep the table with horizontal scroll, a sticky first column, and a visible "Scroll for more" hint.

## 9. Mobile dialogs and forms
Below 640px, drawers, sheets and dialogs are full screen with a sticky header (title + close) and a sticky footer (actions). Inputs use the correct `inputmode` (`numeric` for amounts, OTP, Aadhaar; `email`; `tel`) and `autocomplete` (`one-time-code`, `current-password`, `new-password`). Fields are single column.

## 10. Content
Plain, specific language; sentence case; no "Oops". Every error says what happened, whether anything changed, and what to do next. Dates and money follow typography.md formats.
