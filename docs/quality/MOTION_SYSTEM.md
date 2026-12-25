# Motion, icons and busy states

**Status:** in force from 2026-12-25 (UX refinement R1 to R6; see [UX_REFINEMENT_TRACKER.md](UX_REFINEMENT_TRACKER.md)).

The values come from the design export, `docs/reference/design-2026-12-12-project/DesignSystem.dc.html` and `Main.dc.html`. No animation library was added: the overlay utilities the Radix-based components already named (`animate-in`, `fade-in-0`, `zoom-in-95`, `slide-in-from-*`) are defined in `apps/web/app/motion.css` on these tokens.

## Motion tokens

| Token | Value | Use |
| --- | --- | --- |
| `--duration-press` | 80 ms | button press |
| `--duration-fast` | 150 ms | colour, opacity, every exit |
| `--duration-popover` | 180 ms | popovers, tooltips, dropdowns |
| `--duration-menu` | 220 ms | menus, the command palette |
| `--duration-dialog` | 260 ms | dialogs |
| `--duration-drawer` | 280 ms | sheets and drawers |
| `--duration-slow` | 320 ms | tab underline, sidebar, expanding sections |
| `--duration-page` | 450 ms | page entrance |
| `--ease-standard` | `ease` | colour changes, exits |
| `--ease-out` | `cubic-bezier(.2,.8,.2,1)` | indicators (tab underline) |
| `--ease-enter` | `cubic-bezier(.2,.7,.2,1)` | entrances |
| `--ease-glide` | `cubic-bezier(.32,.72,0,1)` | drawers, the sidebar |

Loops: the spinner turns in 800 ms (`animate-ac-spin`), the busy dots cycle in 1 s (`ac-dots`), and the skeleton shimmer in 1.4 s (`ac-shimmer`).

Rules:
- A component names its kind once (`motion-dialog`, `motion-drawer`, `motion-menu`, `motion-popover`) rather than picking numbers.
- Exits are fast fades (150 ms), so closing never holds up the next action.
- There is no bounce on business screens.
- Animate opacity and transform only, never layout properties.
- **Reduced motion:** when the person asks for it, every animation and transition is off (`animation: none; transition: none`), not shortened. Shortening made infinite loops such as the skeleton flicker. Radix unmounts an overlay at once when it has no exit animation, so closing still works.

## Tabs

Every tab strip uses the kit's `tabStripClass`, `tabClass(on)`, `TabIcon` and `TabCount` (`apps/web/components/app/kit.tsx`); `TabLinks` uses them for link tabs.
- A tab is 46px high, 40px inside a sheet.
- It has a 15px icon at stroke 1.8, the label, and an optional count chip.
- An inset rounded underline slides in on `--duration-slow` / `--ease-out`.

Every link tab must name its icon: `icon` is a required `TabIconName`, so a tab without one does not compile. The names are the design's own icon names, mapped to lucide in `apps/web/components/app/tab-icons.ts`. They are strings because server pages build tab lists, and a component cannot cross into the client strip.

## Icons

lucide-react is the only icon library. Icon-only buttons always carry an `aria-label`.

## Busy actions (zero layout shift)

Use `Busy` (`apps/web/components/app/busy.tsx`) inside any button whose action runs asynchronously:

```tsx
<button type="submit" className={primaryClass} disabled={busy}>
  <Busy busy={busy} label="Saving">Save changes</Busy>
</button>
<button type="button" className={buttonClass} disabled={busy}>
  <Busy busy={busy} label="Withdrawing" icon={Undo2} iconClassName="size-[15px]">Withdraw</Busy>
</button>
```

- **The label never changes while busy.** The button keeps its width and height. Don't write `busy ? "Saving…" : "Save"`.
- **A leading icon** is passed as `icon`. While busy, a spinner of the same size takes its place.
- **Without an icon,** the content stays in the box, made transparent, under the design's three dots (`[data-busyov]` in `motion.css`).
- **Assistive technology:** the button gets `aria-busy="true"`, and `label` is announced once by a polite live region outside the button, so the button's name stays the same.
- **Dimming:** a busy button is not dimmed; busy is not "unavailable".
- **One submission at a time:**
  - `FormDialog` guards with a ref as well as the `busy` prop, so Enter and a click in the same tick submit once.
  - Its submit button uses `aria-disabled`, not `disabled`, so focus stays on it.
- **Errors in dialogs** appear above the fields. Move them next to the buttons only with a test, because many dialog tests read them by role.

## Outcomes: toasts (D-68)

`components/app/toast.tsx`. One async action is one toast, and its phase changes in place:

- `toasts.loading(content)` returns an id; `toasts.success(content, id)` or `toasts.error(content, id)` replaces that toast. `runToast(work, { loading, done })` does the three steps, and shows a generic error (never the thrown message) if the work throws.
- Content is `{ title, description?, actions? }`. The title names the outcome ("Timesheet submitted"); the description is the sentence the screen used before. Up to two actions, for example Undo, Recall or Retry; choosing one closes the toast.
- Success is a polite `role="status"` and closes after 6 s; the bar under it shows the time and pauses while the toast is hovered or focused. An error is `role="alert"` and stays until dismissed. At most three show, newest first. Alt+T moves focus to the newest.
- Look and place are the export's (Timesheet.dc.html L1239-1266): top centre, 440 px, a 34 px tinted icon tile, a glow of the phase's tone, 14 px radius, `--ac-toast-shadow`. It enters with `ac-toast-in` (.38 s), the content fades (`ac-toast-fade`) and the icon pops (`ac-toast-pop`) on a phase change; reduced motion turns these off.
- Use a toast for the outcome of an action. Keep inline: field errors, a dialog's own refusal, explanatory notes that are page content, and results someone needs to read at length.
- Written in the kit rather than on Sonner: Sonner injects its CSS as a runtime `<style>` element, which the nonce-based CSP refuses.
- Tests: `test/setup.ts` mounts the toaster for every unit test. Find a toast with `screen.findByRole("status", { name: "<title>" })`. In e2e a toast is outside `main`, so query the page.

## Loading

- `Skeleton` shimmers (the design's `.skel`) and goes still under reduced motion.
- `LoadingRows` draws 56px rows shaped like a list row: a lead block and two text lines.
- A refetch keeps the old data in place.

## Buttons and cards

- Buttons are 32px with the design's 4px radius (the candidate's 32px default agrees).
- Colour transitions run at 150 ms. A press scales to 0.97, and hover lifts by 1px (motion-safe only).
- On touch screens below 900px, `ac-hit` adds an invisible band so the tap target is 44px (candidate accessibility rule).
- Cards carry the design's resting shadow, `--ac-shadow`.
- Dialog and sheet backdrops use the design's light scrim, `--ac-scrim`, with a 3px blur.
