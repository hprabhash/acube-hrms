# Spacing and layout

## App shell (desktop ≥ 900px)

```
┌ canvas (--ac-canvas + --ac-canvas-grad), padding 0 12px 12px ──────────────────────────────┐
│ ┌ Sidebar 256px ┐ 12px ┌ Panel (flex 1) ───────────────────────────────────────────────┐ │
│ │ floating card │ gap  │ Header  min-height 60px, sticky top 12px, radius 14px top      │ │
│ │ radius 14px   │      ├───────────────────────────────────────────────────────────────┤ │
│ │ sticky top 12 │      │ Scroll body: radius 0 0 14px 14px, border, --ac-panel-shadow   │ │
│ │ height 100vh-24│     │   Page: max-width 1280px, centred, padding 24px 28px 56px      │ │
│ │               │      │   Sections stacked with 20px gap                               │ │
│ └───────────────┘      └───────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```

| Element | Value |
|---|---|
| Canvas padding | 0 12px 12px (top handled by sticky header's 12px offset) |
| Sidebar width | 256px expanded, 64px collapsed; floating card, radius 14px, `--ac-sidebar`, `--ac-panel-shadow` |
| Sidebar position | `position: sticky; top: 12px; height: calc(100vh − 24px)`; internal scroll for the nav |
| Gap sidebar ↔ panel | 12px |
| Header | min-height 60px, padding 10px 16px 10px 12px, background `--ac-card`, sticky at top 12px, radius 14px 14px 0 0 |
| Content max width | 1280px (centred inside the panel) |
| Page padding | 24px top, 28px sides, 56px bottom |
| Section gap | 20px between page sections; 16px inside card grids |
| Full-bleed table sections | Table cards stretch to the panel edges (negative 28px side margins) so the sticky footer can dock into the panel's rounded bottom corners |

## Spacing scale (4px base)

`2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48` px. Tailwind's default 4px scale covers these (0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 10, 12).

Common recipes:

| Context | Spacing |
|---|---|
| Card padding | 18–20px (header 14–18px 20px, body 16–20px) |
| Table cell | 8–12px vertical, 12–16px horizontal; first column 20px left |
| Form field gap | 14px between fields; label 6px above input; helper/error 4–6px below |
| Drawer body | 20px padding, 14px field gap, two-column grid for `half` fields |
| Button group gap | 8px |
| Icon ↔ label | 6px (buttons), 10px (nav) |

## Grid

- Page sections use CSS grid/flex rather than a fixed 12-column grid.
- KPI strips: 4 columns at ≥ 1100px, 2 columns at 720–1099px, 1 column below 720px (`grid-template-columns: repeat(auto-fit, minmax(220px, 1fr))` is acceptable).
- Two-column layouts: `minmax(0, 1.6fr) minmax(0, 1fr)` (main + aside) and equal halves; both collapse to one column below 1100px.
- Card grids: `repeat(auto-fill, minmax(300–330px, 1fr))`; employee cards fixed at 3 per row on full-width pages.

## Radius

| Token | Value | Use |
|---|---|---|
| `--radius-xs` | 4px | Tiny tags, table status chips in legacy screens |
| `--radius-sm` | 6px | Small buttons (28px), chips, inputs inside dense rows |
| `--radius-md` | 8px | Buttons, inputs, selects, menu items, dropdowns (**canonical control radius**) |
| `--radius-lg` | 10px | Cards, alerts, notes |
| `--radius-xl` | 12px | Feature cards (benefit cards, hero tiles), segmented controls |
| `--radius-2xl` | 14px | Sidebar, panel, drawers/sheets, toasts, dialogs |
| full | 999px | Pills, badges with dots, avatars, switches |

> Normalisation note: a few older prototype screens use 4px or 6px on regular 32px buttons. Implement **8px for all 32–40px buttons and inputs** and 6px for 28px small buttons. This is the single rule; do not copy the older variance.

## Elevation

| Token | Light | Dark | Use |
|---|---|---|---|
| `--ac-shadow` | `0 1px 2px rgba(16,36,62,.05), 0 2px 6px rgba(16,36,62,.04)` | `0 0 0 1px rgba(255,255,255,.02), 0 2px 8px rgba(0,0,0,.45)` | Cards |
| `--ac-shadow-pop` | `0 12px 32px rgba(16,36,62,.14), 0 2px 6px rgba(16,36,62,.06)` | `0 16px 40px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.04)` | Menus, popovers, drawers, dialogs |
| `--ac-panel-shadow` | `0 1px 2px rgba(16,36,62,.06), 0 10px 30px -6px rgba(16,36,62,.10)` | `0 0 0 1px rgba(255,255,255,.02), 0 12px 32px -8px rgba(0,0,0,.7)` | Sidebar and main panel |
| `--ac-toast-shadow` | see tokens | see tokens | Toasts |

## Borders

- 1px solid `--ac-border` for cards, table rows, dividers.
- 1px solid `--ac-border-strong` for secondary buttons and chips; `--ac-input` for inputs.
- Focus: 2px ring `--ac-ring` with 2px offset (see accessibility.md).
- Dividers inside cards run edge to edge (no inset), e.g. the employee card rule.

## Z-index layers

| Layer | z-index |
|---|---|
| Page content | 1 |
| Sticky table toolbar / header | 9–10 |
| Sticky header (`ac-headwrap`) | 30 |
| Sidebar | 35 |
| Sheet / drawer + scrim | 45 |
| Floating selection bar | 50 |
| Dropdowns / popovers | 60 |
| Toasts | 80 |
| Command palette dialog | 90 |

## Gradients (brand-approved)

| Token | Light | Dark |
|---|---|---|
| `--ac-canvas-grad` | radial `#DCE6F9` glow top-left on `#E8ECF2` | radial `#141414` glow on `#050505` |
| `--ac-hero` | `linear-gradient(115deg,#FFFFFF 0%,#F4F7FD 45%,#DCE6F9 100%)` | `linear-gradient(115deg,#161616 0%,#111111 55%,#0F141B 100%)` |
| `--ac-bg-grad` | soft blue fade at the top of the panel | neutral grey glow |

Dark theme rule (from the brief): surfaces are neutral near-black (`#050505` → `#0C0C0C` → `#141414` → `#1E1E1E`); blue appears only as accent (primary button, active nav, links, charts). Never tint dark surfaces blue.
