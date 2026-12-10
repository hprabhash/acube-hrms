<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## ACUBE frontend rules

- Follow [the frontend UI engineering standard](../../docs/engineering/FRONTEND_UI_ENGINEERING_STANDARD.md), including its 18-step module workflow.
- Use shadcn/ui, ReUI, Tailwind and the ACUBE semantic tokens from `docs/reference/design-2026-12-08-candidate/02-design-system/` (files not there are inherited from `docs/reference/design-2026-12-08/02-design-system/`). Do not add fonts, palettes, spacing scales or component libraries.
- Search Modern Web Guidance for the specific browser, CSS, accessibility or performance topic before writing it. Use it selectively, not for every task.
- Use the Emil Kowalski skills for interaction and motion decisions. Motion values come from project tokens, and `prefers-reduced-motion` is always respected.
- Every screen implements loading, empty, error, success and disabled states, keyboard access and mobile, tablet and desktop layouts in light and dark themes.
