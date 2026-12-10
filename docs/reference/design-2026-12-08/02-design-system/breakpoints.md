# Breakpoints

| Name | Min width | Tailwind | What changes |
|---|---|---|---|
| mobile | 0 | (base) | Single column. Sidebar replaced by the mobile navigation sheet (see navigation-flows.md). Tables render as cards. Drawers and sheets become full-screen. |
| sm | 640px | `sm:` | Sign-in card gets fixed 400px width; two-field rows allowed in forms. |
| tablet | 720px | custom `tablet:` | KPI strips 2 columns; toolbar segments stop wrapping under the search box. |
| md | 900px | `md:` | **Shell switch.** Below 900px the sidebar leaves the side and the shell stacks; at ≥ 900px the floating sidebar + panel shell is used. |
| lg | 1100px | `lg:` | Two-column page layouts (main + aside) appear; KPI strips 4 columns; benefit cards 4 per row. |
| desktop | 1280px | `xl:` | Content reaches its 1280px max width. |
| xl | 1440px | `2xl:` | Reference width for desktop screenshots. Nothing new happens; extra space goes to the canvas margins. |

Tailwind config:

```ts
screens: { sm: '640px', tablet: '720px', md: '900px', lg: '1100px', xl: '1280px', '2xl': '1440px' }
```

Rules:

1. Design references are 1440 (desktop), 768 (tablet) and 390 (mobile). Test at 360, 390, 768, 1024, 1280 and 1440.
2. Never hide functionality at small sizes; move it into menus ("More" overflow) instead.
3. Touch targets are at least 44×44px below 900px (buttons keep their 32px visual height but get a 44px hit area via padding or `::after`).
4. Respect `prefers-reduced-motion`: disable entrance animations and sidebar width transitions.
