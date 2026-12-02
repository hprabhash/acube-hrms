# Loading, disabled, error, success and empty states

| State | Pattern | Example in the prototype |
|---|---|---|
| Page loading | Skeletons shaped like the page: KPI tiles, table rows (8), cards. No full-page spinner. Show skeletons only if loading takes longer than 300ms. | — (specified) |
| Section loading | Skeleton inside the card; the card frame and title render immediately | Charts |
| Button busy | Inline 14px spinner replaces the icon, label may become "Approving…", `aria-busy`, disabled | "Approve run", "Connect" on Integrations |
| Async action | Toast `loading` → `success` / `error` (one toast, phases change) | Bank advice export (fails once, then succeeds on Retry) |
| Optimistic update | Row updates immediately; success toast with Undo (6s); rollback + error toast on failure | Approve claim, release held salary |
| Disabled control | 50% opacity, not-allowed cursor, reason in a tooltip/title | "Accounting journal: available after the run is approved" |
| Read-only | Same layout, inputs replaced by text, lock icon with reason | Approved payroll month, employee holiday view |
| Inline field error | Red border + message under the field | Drawer forms |
| Form-level error | Error Alert above actions + disabled submit with reason | Salary editor when overrides exceed CTC |
| Network error (action) | Error toast: what failed, that nothing changed, Retry | "Bank advice wasn't generated. The export service timed out after 30 seconds. Nothing was exported and no file was sent to the bank." |
| Network error (page) | In-panel error card: title, reason, Retry, Report | — (specified) |
| Offline | System page "You're offline"; drafts kept locally and synced later | System pages › Offline |
| No access | 403 System page with "Request access" | System pages › No access |
| Not found | 404 System page with search hint | System pages › Not found |
| Maintenance | 503 page with return time | System pages › Maintenance |
| Empty (first use) | Icon tile + "what will appear" + "how to start" + one action | System pages › Empty state; "No requests yet" |
| Empty (filtered) | "No results match these filters" + Clear filters | Tables |
| Success (persistent) | Status pill + timeline step done | Timesheet "Approved", claim "Paid" |
| Success (transient) | Success toast with next step ("Download", "Open draft") | Exports, saves |
| Partial success | Success toast that names what failed: "18 rows ready to review · 2 rows skipped: employee code not found." | Import variable pay |
| Long-running job | Toast with progress, then success with link; the job also appears in Notifications | Payroll compute, Form 130 generation |

Copy rules: say what happened, whether anything changed, and what to do next. No "Oops", no blame, no error codes without explanation (the code can appear as a reference line).
