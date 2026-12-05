# shadcn/ui and ReUI component mapping

Rule: use the primitive, restyle it with the ACUBE tokens (`variables.css` already maps shadcn variables to `--ac-*`), and only build custom components where noted. The full inventory with sizes is in `04-components/component-inventory.csv`.

| ACUBE component | Primitive | Notes / customisation |
|---|---|---|
| Button (primary, secondary, ghost, destructive, link; sm/default/lg/icon) | shadcn `Button` | Add `busy` prop (spinner + `aria-busy`); radius 8px (6px for sm); hover lift via `hover:-translate-y-px` (disabled under reduced motion) |
| Input / Textarea | shadcn `Input`, `Textarea` | Add `leading` slot for icon or ₹ prefix; `mono` variant |
| Select | shadcn `Select` | 36px trigger |
| Searchable select / combobox | shadcn `Command` + `Popover` | Employees, projects, banks |
| Date / range picker | shadcn `Calendar` + `Popover` (or ReUI date picker) | Monday start; holiday dots |
| Time input | ReUI time field / `Input type="time"` | 15-minute steps |
| Checkbox, Radio, Switch | shadcn `Checkbox`, `RadioGroup`, `Switch` | Switch 40×22 per spec |
| Segmented control | shadcn `ToggleGroup type="single"` | Container style from spec §6 |
| Tabs | shadcn `Tabs` | Underline style, count badge slot, horizontal scroll |
| Card, KPI tile | shadcn `Card` | KPI is a Card composition |
| Data table | shadcn `Table` + `@tanstack/react-table` (ReUI data grid if the team adopts it) | **Custom composite:** toolbar, chips, sticky block, grouping, card view, selection bar, docked footer |
| Pagination | shadcn `Pagination` | Compact footer variant |
| Badge / status pill | shadcn `Badge` | Tone variants: ok, warn, err, info, pri, neu |
| Avatar | shadcn `Avatar` | Deterministic fallback colour; presence dot |
| Tooltip | shadcn `Tooltip` | Extra variant: collapsed-sidebar covering tooltip |
| Toast | shadcn `Sonner` | Use `toast.promise` for loading → success/error; 6s, pause on hover |
| Alert / note | shadcn `Alert` | Tone variants |
| Dialog / confirmation | shadcn `Dialog`, `AlertDialog` | |
| Drawer (form) | shadcn `Sheet side="right"` | 480px, 12px inset, radius 14px; full screen below 640 |
| Preview sheet | shadcn `Sheet` + `Tabs` | **Custom composite:** compact header, actions row, sections, previous/next footer |
| Mobile navigation | shadcn `Sheet side="left"` + `Sidebar` menu components | Specified here, not drawn in the prototype |
| Sidebar | shadcn `Sidebar` (`collapsible="icon"`) | Floating variant; group labels collapse to 11px gaps; footer context menu |
| Header | Custom using `Breadcrumb`, `Input`, `Button`, `DropdownMenu`, `Popover` | |
| Breadcrumb | shadcn `Breadcrumb` | |
| Dropdown menus | shadcn `DropdownMenu` | Anchored, flip/shift |
| Command palette | shadcn `CommandDialog` | Ctrl/⌘ K |
| Charts | shadcn `Chart` (Recharts) | Heatmap (attendance calendar) is a simple custom grid |
| Progress | shadcn `Progress` | Tone by threshold |
| Skeleton | shadcn `Skeleton` | |
| Stepper (payroll run) | Custom | 6 steps, states done/current/todo |
| Timeline | Custom (list) | done/now/todo/fail |
| Empty state | Custom (small) | Icon tile + title + text + action |
| Org chart | React Flow or custom SVG | Pan/zoom/minimap/d-pad |
| Masked secret field | Custom (Input + Buttons) | Fetch-on-reveal, audit log |
| Letter/payslip preview | Custom | Paper preview; PDF generation server-side |
| Forms | shadcn `Form` (React Hook Form + Zod) | Validation timing per form-validation.md |
| Theme | `next-themes` | `attribute="class"`; System default |
| Icons | `lucide-react` | Mapping per nav item in `04-components/nav-icons.csv`; 16px nav/buttons, stroke 1.75 |
