# Approval pipeline

**Who:** people managers (direct reports), HR (HR items), payroll (claims verification, proofs). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/05-01_approvals-inbox.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/05-02_team-appraisals.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/05-03_team-reimbursement-claims.png`

## Approvals inbox

- **Types:** timesheets, leave, WFH, attendance corrections, asset requests, loans.
- **Left:** filter by type with counts. **Centre:** the queue with requester, summary, submitted date and SLA.
- **Detail panel:** the request with context (e.g. the timesheet week grid with daily totals and the requester's notes).
- Actions: **Approve** and **Reject (reason required)**; bulk approve with a summary confirmation.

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
