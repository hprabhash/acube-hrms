# Frontend UI Engineering Standard

- **Status:** Approved by the project owner, 2026-12-05
- **Applies to:** `apps/web` and `packages/ui`
- **Related:** [Agent skills and tooling](../development/AGENT_SKILLS.md), [Test strategy](../testing/TEST_STRATEGY.md), [Definition of Done](DEFINITION_OF_DONE.md)

## 1. The design system is authoritative

The approved design reference in `docs/reference/design-2026-12-08-candidate/` is the source of truth (candidate r1, approved 2026-12-08, with limitations: `.project/design-handoff-2026-12-08/CANDIDATE_R1_APPROVAL.md`). It is an overlay: a file missing there is inherited from `docs/reference/design-2026-12-08/`. The 2026-12-02 handoff in `docs/reference/design/` is history. No installed skill, scanner or agent suggestion overrides it.

- **Stack:** Next.js App Router, React, Tailwind CSS, shadcn/ui, ReUI, lucide-react and next-themes.
- **Tokens:** use the semantic `--ac-*` tokens and the shadcn variables mapped onto them in `02-design-system/variables.css`. ACUBE's `--ac-muted` is secondary **text**; shadcn's `--muted` is a **surface**. Never mix them.
- **Themes:** keep the approved light and dark palettes. Dark surfaces are neutral charcoal and black (for example `--ac-bg: #0C0C0C`, `--ac-card: #141414`), not blue-tinted.
- **Type:** Inter for all UI text, with Noto Sans Tamil as the fallback for Tamil names and translations, loaded only when the Tamil locale is active. The product is translation-ready; full Tamil localisation is not yet an approved requirement. Use tabular numerals for every number, amount and time.
- **Do not** run `shadcn init` with a colour theme, add fonts, palettes, spacing scales or component libraries, or hand-build a replacement for an existing design-system component without a recorded reason.

## 2. Workflow for every UI module

1. Read the approved requirements and the design references for the screens involved.
2. Identify the user workflow and every important interaction state.
3. Identify the existing design-system components and tokens to use.
4. Choose the relevant Emil Kowalski skills for interaction and motion decisions.
5. Search Modern Web Guidance for the relevant browser, CSS, accessibility or performance topics.
6. Build with existing shadcn/ui and ReUI primitives.
7. Implement loading, empty, error, success and disabled states.
8. Implement keyboard navigation and accessibility.
9. Implement responsive behaviour for mobile, tablet and desktop.
10. Add purposeful motion and micro-interactions only where they help.
11. Respect `prefers-reduced-motion`.
12. Run component and interaction tests.
13. Verify in a real browser with Playwright.
14. Review against the design constraints with Impeccable (`critique` or `audit`).
15. Review motion with `review-animations` where the module animates.
16. Fix the issues found.
17. Produce screenshots and a manual review checklist.
18. Stop for the owner's approval.

## 3. Avoid

- Animation without a purpose, and motion on keyboard actions or high-frequency surfaces
- Heavy gradients and glassmorphism
- Generic dashboard layouts that ignore the approved designs
- Icons outside lucide-react, or icons that do not match the design inventory
- Inconsistent spacing and too many cards
- Weak typography hierarchy
- JavaScript for what the browser does natively, and heavy dependencies for small features

Usability, accessibility, performance and consistency are mandatory. Visual polish is important, but it does not outweigh them.

## 4. When to use each tool

### Emil Kowalski skills

Use them to improve interaction and motion decisions inside the design system, not to restyle it.

| Situation                                       | Skill                                                      |
| ----------------------------------------------- | ---------------------------------------------------------- |
| Component polish, press and hover states        | `emil-design-eng`                                          |
| Adding a specific animation                     | `animate`, then `choreograph` for groups of elements       |
| Reviewing motion in a change                    | `review-animations`                                        |
| Planning motion improvements across an area     | `improve-animations`, `find-animation-opportunities`       |
| Too much motion                                 | `remove-animations`                                        |
| Dropped frames                                  | `animation-performance`                                    |
| Content that jumps while loading                | `fix-layout-shift`                                         |
| Worst-case data: long names, empty lists, Tamil | `break-ui`                                                 |
| Mobile web feel for the employee portal         | `mobile-native`                                            |
| Toasts                                          | `ask-sonner` (Sonner is in the approved component mapping) |
| Naming a motion effect                          | `animation-vocabulary`                                     |

Motion values come from existing project tokens. If a skill proposes a new curve or duration, add it to the tokens deliberately instead of hard-coding it.

### Modern Web Guidance

Use targeted searches at the start of a task. Do not load unrelated guides.

- Dialogs, sheets, popovers and tooltips
- Responsive layouts and container queries
- Animations, transitions and view transitions
- Form controls, validation and autofill
- Browser-native APIs and dates or time zones
- Image loading and resource priority
- Accessibility improvements
- Performance and Core Web Vitals (LCP, INP, CLS)
- Replacing legacy patterns

When a guide recommends a native feature that shadcn/ui or ReUI already provides, keep the design-system component and check that it meets the guide's accessibility and behaviour points.

```sh
npx -y modern-web-guidance@latest search "light dismiss dialog"
npx -y modern-web-guidance@latest retrieve "<id>"
```

### Legacy scan

Run it on the frontend code being changed, not the whole repository:

```sh
npx -y modern-web-guidance@latest legacy-scan apps/web/app --json
```

Treat findings as recommendations. Check each one against its `keepWhen` and `dropWhen` notes, and change code only when the finding holds in context and the change is in scope. The scan covers only part of the guidance. It is not part of CI, because the tool does not document CI support.

### Impeccable

Impeccable is installed for this project. Use it for review, not for restyling:

- **Use:** `critique` and `audit` on a finished screen, and `polish`, `harden`, `clarify` and `adapt` for fixes within the approved design.
- **Do not use without the owner's approval:** `init`, `document`, `extract`, `live`, or any redesign or "bolder" command. These write PRODUCT.md or DESIGN.md, install a hook, or change the visual direction. The approved handoff in `docs/reference/design/` already defines the design system.
- When Impeccable's advice conflicts with the approved designs, the designs win.

## 5. Accessibility baseline

- Meet WCAG 2.2 AA, as set in `docs/reference/design-2026-12-08-candidate/07-developer-handoff/accessibility.md`. Focus trapping, focus return and first-error focus must be implemented; the prototypes do not show them.
- Every control is reachable and usable by keyboard, with a visible focus indicator.
- Use accessible names, correct roles and announced status changes.
- Text meets contrast requirements. `--ac-faint` is never used for placeholders.
- Authorization is enforced by the backend. Hiding a control in the UI is never the only protection.
