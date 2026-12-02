# Timesheet entry and management (minimal)

**Who:** every employee; managers approve. **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/13-01_timesheet-entry-week.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/13-02_timesheet-mobile-layout.png`
- The mobile layout (`13-02`) is the **authoritative mobile design**. `13-01` at tablet/mobile widths is a reflow only.

## Employee flow (brief §7)

1. Select a date: week navigator (← 30 Nov – 6 Dec 2026 →) and a day strip (Mon–Sun with hours).
2. Select a **client**.
3. Select an **assigned project**. Only active assignments for that client appear.
   - The prototype combines steps 2–3 into one "Client · Project" select. **Implement two dependent selects** (client first) as the brief specifies, with the same visual style.
4. Enter a **Jira ticket reference** manually: free text, optional, pattern hint `KRT-1051`. **No Jira API lookup.**
5. Enter a **short title** (≤ 120 characters).
6. **Estimated time** (hours, 0.25 steps).
7. **Actual time** (hours, 0.25 steps).
8. **Save as draft:** autosave; status "Draft · All changes saved · last autosave 13:31".
9. **Submit week:** a confirmation dialog summarises the totals per day and any days with zero hours, then sets the status to "Awaiting approval".

## Layout (desktop)

- **Header:** week navigator, Copy last week, **Submit week** (primary).
- Status strip: Draft/Submitted/Approved/Rejected, approver, daily limit.
- Day strip with daily totals.
- **Entries table:** client · project, Jira ref, title, estimate, actual, done %, and edit/copy/delete per row. Rows are grouped by day with "Not logged yet" placeholders.
- **Right column:** week summary (actual vs estimate), by project, checklist before you submit, recent weeks.
- **Totals:** a daily total in each day header and strip; the weekly total in the summary and the mobile bottom bar.

### Optional field: "Done %"
Added at the client's request for parity with the legacy system (`PercentageOfCompletion`). The brief does not list it. It is optional and can be hidden by a setting; it is not a task-management feature.

## Manager
- Review in Approvals → Timesheets: week grid per employee, daily totals and notes.
- Approve, or **Reject with a reason**. A rejected week returns to Draft for the employee with the reason shown at the top.
- Bulk approve for weeks with no exceptions.

## Rules
- Multiple entries per day.
- Daily limit 12 h (policy value).
- Weeks lock after approval; edits require reopening by the manager.
- Hours appear in My projects, the PM dashboard and Reports.
