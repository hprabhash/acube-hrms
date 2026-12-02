# Tokens and assets

## Tokens

Defined in `02-design-system/design-tokens.json` (light + dark values as hex, rgb and hsl) and `02-design-system/variables.css` (CSS custom properties for `:root` and `.dark`, plus the shadcn/ui variable mapping).

| Category | Count | Names |
|---|---|---|
| Colour · background | 10 | `--ac-bg`, `--ac-canvas`, `--ac-sidebar`, `--ac-header`, `--ac-card`, `--ac-elev`, `--ac-popover`, `--ac-surface-2`, `--ac-hover`, `--ac-selected` |
| Colour · text | 5 | `--ac-fg`, `--ac-fg-2`, `--ac-muted`, `--ac-faint`, `--ac-link` |
| Colour · border | 6 | `--ac-border`, `--ac-border-strong`, `--ac-input`, `--ac-ring`, `--ac-glass-border`, `--ac-nav-border` |
| Colour · brand | 11 | `--ac-primary`, `--ac-primary-hover`, `--ac-primary-fg`, `--ac-primary-soft`, `--ac-primary-soft-fg`, `--ac-nav-active`, `--ac-logo-a`, `--ac-logo-b`, `--ac-logo-c`, `--ac-logo-ink`, `--ac-logo-sub` |
| Colour · status | 8 | `--ac-success`, `--ac-success-soft`, `--ac-warning`, `--ac-warning-soft`, `--ac-error`, `--ac-error-soft`, `--ac-info`, `--ac-info-soft` |
| Colour · chart | 6 | `--ac-c1`, `--ac-c2`, `--ac-c3`, `--ac-c4`, `--ac-c5`, `--ac-c6` |
| Colour · overlay | 11 | `--ac-scrim`, `--ac-glass`, `--ac-glass-2`, `--ac-art-line`, `--ac-art-dot`, `--ac-art-glow`, `--ac-side-glow`, `--ac-body-g1`, `--ac-body-g2`, `--ac-sb-thumb`, `--ac-sb-thumb-h` |
| Radius | 7 | `xs` 4px, `sm` 6px, `md` 8px, `lg` 10px, `xl` 12px, `2xl` 14px, `full` 999px |
| Spacing | 15 | `0` 0, `0.5` 2px, `1` 4px, `1.5` 6px, `2` 8px, `2.5` 10px, `3` 12px, `3.5` 14px, `4` 16px, `5` 20px, `6` 24px, `7` 28px, `8` 32px, `10` 40px, `12` 48px |
| Component sizes | 16 | `control-sm` 28px, `control` 32px, `input` 36px, `control-lg` 40px, `icon` 16px, `icon-sm` 14px, `avatar-sm` 28px, `avatar` 32px, `avatar-lg` 40px, `avatar-profile` 96px, `sidebar` 256px, `sidebar-collapsed` 64px, `header` 56px, `content-max` 1280px, `drawer` 480px, `sheet` 480px |
| Breakpoints | 7 | `mobile` 0px, `sm` 640px, `tablet` 720px, `md` 900px, `lg` 1100px, `desktop` 1280px, `xl` 1440px |
| Motion | 5 | `fast` 150ms, `base` 200ms, `slow` 320ms, `ease` cubic-bezier(.2,.8,.2,1), `ease-sidebar` cubic-bezier(.32,.72,0,1) |
| Font size | 10 | `2xs` 10px, `xs` 11px, `sm` 12px, `base` 13px, `md` 14px, `lg` 15px, `xl` 17px, `2xl` 20px, `3xl` 24px, `4xl` 26px |
| Font weight | 5 | `regular` 400, `medium` 500, `semibold` 600, `bold` 700, `extrabold` 800 |
| Effects | 7 per theme | `shadow`, `shadow-pop`, `panel-shadow`, `toast-shadow`, `hero`, `bg-grad`, `canvas-grad` |

**Total colour tokens: 57** (each with a light and a dark value).

## Assets

| File | What it is |
|---|---|
| `01-brand/logo.svg` | Original logo artwork as supplied |
| `01-brand/logo-light.svg` | Full logo for light backgrounds (#10243E wordmark, #4C5A6E strapline) |
| `01-brand/logo-dark.svg` | Full logo for dark backgrounds (#EDEDED / #A3A3A3) |
| `01-brand/logo-mark-light.svg`, `logo-mark-dark.svg` | Mark only — collapsed sidebar, favicon, mobile top bar |
| `01-brand/signin-background-1600.webp`, `-960.webp` | Sign-in page background photo (large / small screens) |
| `01-brand/brand-guidelines.pdf` | Logo, colour, typography, imagery, voice (3 pages) |
| `02-design-system/design-system.pdf` | All tokens, scales, typography/spacing/breakpoint rules and the reference board in light and dark (16 pages) |
| `04-components/component-catalog.pdf` | Component inventory, full specifications and components in context (14 pages) |
| `04-components/nav-icons.csv` | lucide-react icon name for every navigation item |
| `08-prototype-source/*.dc.html` | The 48 prototype pages (reference only; not production code) |

Icons are **lucide-react** (not exported as files; use the package). Fonts are **Inter** (Google Fonts / `next/font`) with **Noto Sans Tamil** fallback — not bundled; install from the package registry.

Not provided: favicon .ico / app-icon PNG set, email-template HTML, PDF payslip/letter print templates (designed as on-screen previews only — see KNOWN-GAPS.md).