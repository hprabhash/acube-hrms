# Approval pipeline

**Who:** people managers (direct reports), HR (HR items), payroll (claims verification, proofs). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/05-01_approvals-inbox.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/05-02_team-appraisals.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/05-03_team-reimbursement-claims.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/05-04_it-approvals.png`

## Approvals inbox

- Header and tabs in one header card (§27). Tabs by type: Timesheets · Leave · Work from home, each with a count.
- Shared by managers and HR (not IT admin — see IT approvals). Approve inline; Reject needs a reason. Bulk approve for selected rows.

## IT approvals (IT admin) — not approved (candidate r1, X-27)

The 05-04 page in the 2026-12-08 import is **not part of the candidate**. Its manager → IT → Finance chain, budgets and policy exceptions have no approved business rule, and the candidate does not replace them with another workflow.

- **Access requests never grant ACUBE roles or permissions.** Roles are granted only in Users & roles, by an administrator who may assign them, under design v16 (sensitive and administrator grants need a second approval). An IT or software "access request" may concern an outside system only, and even that waits for a decision.
- Until rules exist, IT admins have no approvals page, menu item or badge. The 05-04 screenshots stay in the import as an archive and must not be built.

## Pipeline rules

> **Candidate r1 (X-27, X-32):** this table is the prototype's illustration. **None of these chains is an approved business rule** (`.project/BUSINESS_RULE_DECISIONS.md`); build nothing from it until each is decided. Payroll rows stay blocked.

| Request | Step 1 | Step 2 | Step 3 |
|---|---|---|---|
| Timesheet | Reporting manager | — | — |
| Leave / WFH | Reporting manager | HR (only if balance is exceeded or for special leave) | — |
| Attendance correction | Reporting manager | HR | — |
| Reimbursement | Reporting manager (business expense) | Payroll verification | Paid with next salary |
| Tax-free benefit claim | Payroll verification | Paid with salary | — |
| Salary revision outside range | Payroll/HR | CFO | — |
| Loan / advance | Reporting manager | Payroll | — |
| Asset request | Not decided (X-27) | — | — |

- Each request shows a timeline of these steps.
- Delegation: approvers can set an out-of-office delegate (Settings). *Not approved; unrelated to role delegation (may assign) in `security-and-access.md`.*
- Overdue after 2 working days: "Overdue" badge and a reminder notification. *Illustrative; the threshold and the reminder are not approved.*

## Team claims (manager)

KPIs: waiting for you, approved this month, billable to clients, average approval time. A claims table with Approve, bulk approve and a "My claims" tab.
