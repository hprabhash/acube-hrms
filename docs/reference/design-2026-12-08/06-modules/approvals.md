# Approval pipeline

**Who:** people managers (direct reports), HR (HR items), payroll (claims verification, proofs). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/05-01_approvals-inbox.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/05-02_team-appraisals.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/05-03_team-reimbursement-claims.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/05-04_it-approvals.png`

## Approvals inbox

- Header and tabs in one header card (§27). Tabs by type: Timesheets · Leave · Work from home, each with a count.
- Shared by managers and HR (not IT admin — see IT approvals). Approve inline; Reject needs a reason. Bulk approve for selected rows.

## IT approvals (IT admin)

Before 2 Dec, IT admins saw the manager's timesheet approvals. They now have their own page (menu: IT admin › Approvals, badge = pending count).

- Page header card (component spec §27) with stats (waiting for you, software access, purchases, policy exceptions).
- Boxed table (§29), selectable, with **bulk Approve / Reject**. Columns: request, requested by, manager, cost or seats, waiting (age), action.
- Preview sheet: alerts (budget, policy), request details and the **approval trail** (manager → IT → finance where needed).
- **Reject** opens a drawer with a required reason; the requester is notified.

## Pipeline rules

| Request | Step 1 | Step 2 | Step 3 |
|---|---|---|---|
| Timesheet | Reporting manager | — | — |
| Leave / WFH | Reporting manager | HR (only if balance is exceeded or for special leave) | — |
| Attendance correction | Reporting manager | HR | — |
| Reimbursement | Reporting manager (business expense) | Payroll verification | Paid with next salary |
| Tax-free benefit claim | Payroll verification | Paid with salary | — |
| Salary revision outside range | Payroll/HR | CFO | — |
| Loan / advance | Reporting manager | Payroll | — |
| Asset request | Reporting manager | IT admin | — |

- Each request shows a timeline of these steps.
- Delegation: approvers can set an out-of-office delegate (Settings).
- Overdue after 2 working days: "Overdue" badge and a reminder notification.

## Team claims (manager)

KPIs: waiting for you, approved this month, billable to clients, average approval time. A claims table with Approve, bulk approve and a "My claims" tab.
