# Typography

Source of truth: the approved prototype CSS (`project/*.dc.html`). Values below were measured from it.

## Font families

| Token | Value | Use |
|---|---|---|
| `--font-sans` | `Inter, "Noto Sans Tamil", system-ui, -apple-system, "Segoe UI", sans-serif` | All UI text |
| `--font-mono` | `ui-monospace, SFMono-Regular, Menlo, monospace` | Codes and IDs: employee codes in edit fields, Jira keys, placeholders like `{employee_name}`, IP addresses, PAN/UAN fragments |

- Load Inter with `next/font/google` (`Inter`, subsets `latin`, `latin-ext`, variable weight). Noto Sans Tamil is the fallback for Tamil names and translations (translation-ready requirement); load it lazily only when the Tamil locale is active.
- Tabular figures: every number column, money amount, time and KPI uses `font-variant-numeric: tabular-nums` (prototype class `.num`). Implement as the Tailwind `tabular-nums` utility.

## Weights

| Weight | Token | Use |
|---|---|---|
| 400 | regular | Body text, table cells, descriptions |
| 500 | medium | Labels, nav items, secondary buttons, tab labels |
| 600 | semibold | Headings, primary buttons, KPI values, table headers, badges |
| 700 | bold | Large numbers (net pay, hours), emphasised totals |
| 800 | extrabold | Rare: document titles inside PDF previews, avatar monograms on large tiles |

## Type scale

Desktop sizes. The app is dense by design: 13px is the default body size.

| Role | Size / line height | Weight | Letter spacing | Example |
|---|---|---|---|---|
| Display (auth) | 26px / 32px | 650 | −0.01em | "Welcome back" (sign-in card) |
| Page title (H1) | 24px / 32px | 600 | −0.01em | "Employees", "November 2026 payroll" |
| Hero greeting | 22px / 28px | 650 | −0.01em | "Good afternoon, Divya" |
| KPI value | 20–24px / 28px | 650–700 | −0.01em | "₹2,10,50,620" |
| Section / card title (H2) | 15px / 22px | 600 | 0 | "Statutory contributions" |
| Drawer / sheet title | 16–17px / 22px | 600 | 0 | "Add a new joiner" |
| Body | 13px / 20px | 400 | 0 | Table cells, descriptions, form values |
| Body emphasis | 14px / 20px | 500–600 | 0 | Nav labels at 13–14px, list titles |
| Label | 12px / 18px | 500 | 0 | Form labels (`--ac-fg-2`) |
| Caption | 12px / 18px | 400 | 0 | Card subtitles, helper text (`--ac-muted`) |
| Overline / table header | 11px / 16px | 600 | 0.06em, UPPERCASE | Table column headers, sidebar group labels, "OPTIONAL" |
| Micro | 10px / 14px | 600–700 | 0.02–0.04em | Tiny tags ("CUSTOM", "Employer"), chart axis labels |

## Colour pairing

- Primary text `--ac-fg`; secondary `--ac-fg-2`; captions and metadata `--ac-muted`.
- `--ac-faint` is for disabled text and decorative separators only. **Never use it for placeholders**: it fails 4.5:1 (see `07-developer-handoff/accessibility.md`). Placeholders use `--ac-muted`.
- Links use `--ac-link`; hover `--ac-primary-hover`; no underline by default, underline on hover/focus.

## Responsive typography

| Breakpoint | Change |
|---|---|
| ≥ 900px | Scale as above |
| < 900px | H1 22px/28px; hero greeting 20px; KPI values 20px. Body stays 13px; never go below 12px for text people read (11px allowed only for uppercase overlines and table headers). |
| < 640px | Sign-in "Welcome back" 22px. Table text stays 13px; tables become cards (see responsive-behavior.md) rather than shrinking text. |

## Number and date formatting (part of typography for this product)

- Currency: Indian grouping with the rupee sign and no decimals by default: `₹2,10,50,620`. Use `Intl.NumberFormat('en-IN', {style:'currency', currency:'INR', maximumFractionDigits:0})`. Payslips and statutory amounts may show paise where the law requires it.
- Negative money: `− ₹6,500` (true minus sign U+2212, spaced) in red (`--ac-error`) in ledgers; deductions on payslips are shown as `− ₹1,800`.
- Lakhs shorthand in compact contexts: `₹16L – ₹24L`.
- Dates: `2 Dec 2026` (day, short month, year), weekday where relevant: `Tue 1 Dec`. Times 24-hour: `09:12`, `18:30`.
- Hours: one decimal with "h": `11.5 h`; durations `4h 24m`.
- Tax year label: `Tax Year 2026–27` (en dash). Older years: `FY 2025–26`.
