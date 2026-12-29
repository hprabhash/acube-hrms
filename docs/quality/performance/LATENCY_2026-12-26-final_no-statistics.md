# Backend read latency (in process)

- Run: 2026-12-26 13:16 IST, windows/amd64, Go go1.27.5, 12 CPUs, GOMAXPROCS 12.
- Data: the demo seed (apitest.SeedDemo); signed in as the demo administrator; planner statistics gathered after seeding: false.
- Method: one warm-up, then 40 sequential requests per endpoint through the full handler stack (httptest; no network, no browser).
- Go runtime at the end: 7 goroutines, heap in use 17.0 MB, 91 GC cycles.

**Summary:** 147 endpoints measured; median of their p95s 3.2 ms; 0 over the 75 ms target.

| Endpoint | p50 ms | p95 ms | p99 ms | max ms | bytes | 429s | other non-200 | statements per request |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/attendance/flags` | 34.5 | 38.6 | 40.2 | 40.2 | 678 | 0 | 0 | 24.0 |
| `/reports/saved` | 13.7 | 34.1 | 35.1 | 38.8 | 3291 | 0 | 0 | 12.0 |
| `/attendance/overtime` | 19.3 | 31.9 | 33.9 | 34.5 | 2156 | 0 | 0 | 29.0 |
| `/pm/dashboard` | 14.3 | 18.6 | 18.8 | 20.9 | 5588 | 0 | 0 | 22.0 |
| `/integrations` | 4.1 | 13.6 | 13.8 | 16.0 | 1961 | 0 | 0 | 11.0 |
| `/approvals/inbox` | 6.9 | 12.2 | 12.3 | 13.8 | 4513 | 0 | 0 | 8.0 |
| `/resource-planner` | 9.5 | 10.9 | 11.2 | 38.8 | 6351 | 0 | 0 | 12.0 |
| `/role-change-requests` | 5.6 | 10.7 | 10.8 | 13.0 | 12 | 0 | 0 | 7.0 |
| `/assets` | 7.7 | 10.7 | 12.1 | 14.4 | 4509 | 0 | 0 | 7.0 |
| `/me/tax-statement` | 7.4 | 10.6 | 11.1 | 11.3 | 1118 | 0 | 0 | 18.0 |
| `/me/tax-declaration/estimate` | 7.7 | 10.3 | 10.3 | 11.5 | 366 | 0 | 0 | 16.0 |
| `/payroll/tax-proofs` | 8.1 | 10.1 | 10.3 | 11.0 | 3345 | 0 | 0 | 15.0 |
| `/me/gratuity` | 5.2 | 9.7 | 9.8 | 10.6 | 759 | 0 | 0 | 9.0 |
| `/me/documents` | 8.2 | 9.7 | 9.8 | 13.6 | 1923 | 0 | 0 | 7.0 |
| `/payroll/reports/gratuity` | 6.4 | 9.4 | 9.7 | 11.9 | 4347 | 0 | 0 | 12.0 |
| `/asset-requests` | 7.8 | 9.2 | 9.4 | 9.7 | 2134 | 0 | 0 | 8.0 |
| `/payroll/settlements` | 7.4 | 9.2 | 10.6 | 12.2 | 1382 | 0 | 0 | 9.0 |
| `/payroll/reimbursements` | 7.1 | 8.6 | 8.8 | 10.5 | 6969 | 0 | 0 | 10.0 |
| `/me/attendance/days` | 5.4 | 8.4 | 8.4 | 8.5 | 9824 | 0 | 0 | 21.0 |
| `/policy-settings` | 5.8 | 8.3 | 9.3 | 10.1 | 8970 | 0 | 0 | 6.0 |
| `/payroll/loans` | 5.4 | 7.9 | 8.0 | 9.7 | 2295 | 0 | 0 | 10.0 |
| `/payroll/reports/tax-declarations` | 6.9 | 7.8 | 8.0 | 8.7 | 1289 | 0 | 0 | 12.0 |
| `/team/reimbursements` | 6.3 | 7.8 | 8.0 | 8.7 | 4548 | 0 | 0 | 11.0 |
| `/reports/access-review` | 7.0 | 7.5 | 7.6 | 8.7 | 6376 | 0 | 0 | 13.0 |
| `/asset-due-dates` | 4.2 | 7.3 | 9.6 | 11.0 | 2123 | 0 | 0 | 8.0 |
| `/me/appraisals` | 3.2 | 6.4 | 7.0 | 11.0 | 1135 | 0 | 0 | 8.0 |
| `/hr/appraisal-cycles` | 5.4 | 6.1 | 6.2 | 6.4 | 505 | 0 | 0 | 8.0 |
| `/users` | 3.1 | 5.8 | 5.9 | 6.5 | 2462 | 0 | 0 | 8.0 |
| `/hr/erasure-requests` | 2.6 | 5.8 | 6.4 | 9.5 | 4119 | 0 | 0 | 8.0 |
| `/leave/requests` | 2.8 | 5.7 | 5.8 | 6.0 | 3710 | 0 | 0 | 8.0 |
| `/me/reimbursements` | 4.0 | 5.7 | 5.7 | 6.0 | 6238 | 0 | 0 | 18.0 |
| `/payroll/reports/salary-structure` | 4.2 | 5.6 | 5.7 | 5.8 | 6595 | 0 | 0 | 11.0 |
| `/team/appraisals` | 1.7 | 5.5 | 5.5 | 5.6 | 12 | 0 | 0 | 7.0 |
| `/assignments` | 3.6 | 5.3 | 5.3 | 6.3 | 4646 | 0 | 0 | 7.0 |
| `/me/tax-proofs` | 4.4 | 5.2 | 5.2 | 7.2 | 3556 | 0 | 0 | 14.0 |
| `/leave/encashments` | 1.6 | 5.0 | 7.0 | 10.1 | 24 | 0 | 0 | 8.0 |
| `/aadhaar-settings` | 1.4 | 5.0 | 5.0 | 8.0 | 814 | 0 | 0 | 8.0 |
| `/policies` | 3.2 | 4.9 | 5.0 | 5.2 | 2657 | 0 | 0 | 8.0 |
| `/me/leave/balances` | 3.4 | 4.8 | 5.0 | 5.6 | 878 | 0 | 0 | 10.0 |
| `/live-sessions` | 3.0 | 4.7 | 4.8 | 5.7 | 11246 | 0 | 0 | 7.0 |
| `/projects` | 3.1 | 4.7 | 5.3 | 5.8 | 1654 | 0 | 0 | 7.0 |
| `/payroll/tax-declarations` | 4.0 | 4.7 | 4.7 | 4.7 | 3114 | 0 | 0 | 11.0 |
| `/me/leave/requests` | 2.2 | 4.7 | 5.0 | 5.5 | 1510 | 0 | 0 | 8.0 |
| `/me/tax-declaration` | 3.0 | 4.6 | 4.6 | 5.8 | 1296 | 0 | 0 | 12.0 |
| `/me/leave/encashments` | 3.2 | 4.5 | 4.7 | 4.9 | 72 | 0 | 0 | 12.0 |
| `/me/education` | 2.6 | 4.4 | 4.4 | 9.1 | 169 | 0 | 0 | 9.0 |
| `/organization/ip-allowlist` | 2.7 | 4.3 | 4.5 | 4.8 | 171 | 0 | 0 | 7.0 |
| `/attendance/team/overtime` | 2.8 | 4.3 | 4.4 | 4.4 | 56 | 0 | 0 | 9.0 |
| `/payroll/statutory-rules` | 3.4 | 4.3 | 4.6 | 4.7 | 22877 | 0 | 0 | 11.0 |
| `/attendance-settings` | 0.7 | 4.3 | 9.5 | 15.1 | 1861 | 0 | 0 | 8.0 |
| `/retention-settings` | 3.2 | 4.2 | 4.3 | 4.4 | 7333 | 0 | 0 | 11.0 |
| `/role-grant-requests` | 2.4 | 4.2 | 4.4 | 4.8 | 639 | 0 | 0 | 7.0 |
| `/employees` | 2.9 | 4.2 | 4.2 | 5.8 | 11663 | 0 | 0 | 8.0 |
| `/payroll/employees` | 3.5 | 4.2 | 4.3 | 4.6 | 6047 | 0 | 0 | 9.0 |
| `/me/skills` | 2.4 | 4.1 | 4.4 | 6.0 | 156 | 0 | 0 | 10.0 |
| `/attendance/corrections` | 2.5 | 4.1 | 4.1 | 4.3 | 1162 | 0 | 0 | 7.0 |
| `/branches` | 3.1 | 4.1 | 4.3 | 7.4 | 1270 | 0 | 0 | 8.0 |
| `/asset-summary` | 2.9 | 4.0 | 4.1 | 4.6 | 147 | 0 | 0 | 7.0 |
| `/notification-settings` | 2.7 | 3.9 | 4.3 | 5.0 | 57770 | 0 | 0 | 10.0 |
| `/me/attendance/corrections` | 2.2 | 3.8 | 3.8 | 3.9 | 599 | 0 | 0 | 7.0 |
| `/departments` | 2.1 | 3.8 | 3.8 | 7.5 | 1336 | 0 | 0 | 7.0 |
| `/audit-events` | 2.8 | 3.7 | 3.8 | 4.7 | 10767 | 0 | 0 | 8.0 |
| `/grades` | 3.0 | 3.7 | 3.8 | 4.7 | 1890 | 0 | 0 | 9.0 |
| `/organization/legal-details` | 2.9 | 3.6 | 4.1 | 4.5 | 1564 | 0 | 0 | 11.0 |
| `/roles` | 2.6 | 3.5 | 3.6 | 4.2 | 17917 | 0 | 0 | 7.0 |
| `/auth/session` | 2.9 | 3.5 | 3.7 | 3.8 | 3314 | 0 | 0 | 9.0 |
| `/me/project-hours` | 2.2 | 3.4 | 3.5 | 3.5 | 603 | 0 | 0 | 8.0 |
| `/clients` | 2.7 | 3.4 | 3.8 | 4.2 | 1187 | 0 | 0 | 7.0 |
| `/attendance/today` | 2.4 | 3.3 | 3.6 | 5.8 | 63 | 0 | 0 | 10.0 |
| `/payroll/claim-types` | 2.1 | 3.3 | 3.3 | 3.5 | 4143 | 0 | 0 | 8.0 |
| `/staffing-requests` | 2.4 | 3.3 | 4.0 | 4.7 | 12 | 0 | 0 | 8.0 |
| `/accessories` | 2.8 | 3.3 | 3.3 | 3.3 | 751 | 0 | 0 | 8.0 |
| `/me/family` | 2.5 | 3.2 | 3.3 | 5.7 | 484 | 0 | 0 | 13.0 |
| `/me/salary` | 2.6 | 3.2 | 3.2 | 3.3 | 778 | 0 | 0 | 8.0 |
| `/timesheets` | 2.3 | 3.2 | 4.1 | 4.2 | 1686 | 0 | 0 | 7.0 |
| `/payroll/salary-structures` | 2.6 | 3.1 | 3.2 | 3.3 | 1195 | 0 | 0 | 9.0 |
| `/me/attendance/today` | 1.9 | 3.1 | 3.2 | 3.3 | 79 | 0 | 0 | 9.0 |
| `/payroll/runs` | 2.2 | 3.1 | 3.2 | 4.9 | 2248 | 0 | 0 | 7.0 |
| `/me/comp-off` | 2.1 | 3.1 | 3.1 | 3.5 | 101 | 0 | 0 | 11.0 |
| `/me/asset-requests` | 2.2 | 3.0 | 3.2 | 4.3 | 437 | 0 | 0 | 7.0 |
| `/claim-settings` | 2.2 | 3.0 | 3.5 | 3.5 | 196 | 0 | 0 | 9.0 |
| `/loan-settings` | 2.2 | 3.0 | 3.1 | 3.1 | 379 | 0 | 0 | 8.0 |
| `/accessory-settings` | 2.4 | 3.0 | 3.2 | 3.3 | 464 | 0 | 0 | 8.0 |
| `/me/assets` | 2.0 | 3.0 | 3.0 | 3.3 | 711 | 0 | 0 | 8.0 |
| `/me/loans` | 2.1 | 3.0 | 3.0 | 3.3 | 582 | 0 | 0 | 11.0 |
| `/leave/work-from-home` | 2.2 | 2.9 | 2.9 | 4.0 | 959 | 0 | 0 | 7.0 |
| `/team/policies` | 2.4 | 2.9 | 3.7 | 3.8 | 12 | 0 | 0 | 6.0 |
| `/payroll/grade-bands` | 1.6 | 2.9 | 3.0 | 3.1 | 1163 | 0 | 0 | 8.0 |
| `/payroll/components` | 2.0 | 2.9 | 2.9 | 2.9 | 470 | 0 | 0 | 8.0 |
| `/master-lists` | 2.0 | 2.9 | 3.1 | 3.1 | 2633 | 0 | 0 | 8.0 |
| `/payroll/settings` | 2.1 | 2.8 | 2.9 | 3.1 | 666 | 0 | 0 | 8.0 |
| `/attendance/team` | 1.9 | 2.8 | 2.9 | 5.0 | 30 | 0 | 0 | 7.0 |
| `/attendance/geofences` | 1.5 | 2.8 | 2.9 | 3.2 | 597 | 0 | 0 | 7.0 |
| `/email-sending` | 2.1 | 2.8 | 3.2 | 3.5 | 427 | 0 | 0 | 8.0 |
| `/me/assignments` | 1.2 | 2.8 | 3.0 | 5.8 | 556 | 0 | 0 | 6.0 |
| `/payroll/statutory-output-settings` | 1.8 | 2.7 | 3.0 | 3.1 | 5594 | 0 | 0 | 8.0 |
| `/audit-events/summary` | 1.9 | 2.7 | 2.9 | 3.0 | 63 | 0 | 0 | 7.0 |
| `/me/profile` | 1.6 | 2.6 | 2.8 | 2.8 | 1398 | 0 | 0 | 7.0 |
| `/account-action-requests` | 1.7 | 2.6 | 2.8 | 3.1 | 12 | 0 | 0 | 7.0 |
| `/me/timesheets` | 1.8 | 2.6 | 2.6 | 2.8 | 673 | 0 | 0 | 7.0 |
| `/employee-record-settings` | 1.7 | 2.5 | 2.5 | 3.8 | 226 | 0 | 0 | 8.0 |
| `/me/approval-delegates` | 1.9 | 2.5 | 2.7 | 2.7 | 89 | 0 | 0 | 7.0 |
| `/me/google-identity` | 1.7 | 2.5 | 4.2 | 4.3 | 88 | 0 | 0 | 8.0 |
| `/leave/policy` | 1.8 | 2.5 | 2.6 | 2.8 | 740 | 0 | 0 | 9.0 |
| `/permissions` | 1.5 | 2.5 | 2.5 | 2.9 | 7246 | 0 | 0 | 7.0 |
| `/me/team-away` | 1.4 | 2.5 | 2.6 | 3.2 | 53 | 0 | 0 | 6.0 |
| `/me/aadhaar` | 1.8 | 2.5 | 2.5 | 2.7 | 958 | 0 | 0 | 8.0 |
| `/me/payslips` | 1.8 | 2.4 | 3.1 | 3.6 | 632 | 0 | 0 | 7.0 |
| `/holiday-calendars` | 2.0 | 2.4 | 3.2 | 3.2 | 1979 | 0 | 0 | 8.0 |
| `/team/members` | 2.1 | 2.4 | 2.6 | 2.9 | 12 | 0 | 0 | 6.0 |
| `/licences` | 1.5 | 2.4 | 3.7 | 4.2 | 29 | 0 | 0 | 8.0 |
| `/attendance/devices` | 1.8 | 2.4 | 2.5 | 3.1 | 35 | 0 | 0 | 8.0 |
| `/change-requests` | 1.4 | 2.4 | 2.6 | 3.1 | 12 | 0 | 0 | 7.0 |
| `/shifts` | 1.8 | 2.3 | 2.4 | 2.6 | 1826 | 0 | 0 | 8.0 |
| `/me/tickets` | 1.7 | 2.3 | 2.3 | 2.4 | 3810 | 0 | 0 | 8.0 |
| `/appraisal-settings` | 1.5 | 2.3 | 2.3 | 3.6 | 239 | 0 | 0 | 7.0 |
| `/me/licences` | 1.3 | 2.3 | 2.8 | 3.1 | 12 | 0 | 0 | 7.0 |
| `/me/exit` | 1.7 | 2.3 | 2.5 | 2.7 | 361 | 0 | 0 | 9.0 |
| `/team/assets` | 1.8 | 2.2 | 3.3 | 3.4 | 12 | 0 | 0 | 6.0 |
| `/designations` | 1.6 | 2.2 | 2.3 | 2.4 | 1588 | 0 | 0 | 7.0 |
| `/me/travel-documents` | 1.7 | 2.2 | 2.2 | 2.4 | 150 | 0 | 0 | 9.0 |
| `/me/accessories` | 1.3 | 2.1 | 2.5 | 4.3 | 12 | 0 | 0 | 7.0 |
| `/leave/year-closings` | 1.4 | 2.1 | 2.4 | 2.5 | 12 | 0 | 0 | 7.0 |
| `/leave/settings` | 1.4 | 2.1 | 2.2 | 2.3 | 57 | 0 | 0 | 7.0 |
| `/helpdesk/settings` | 1.4 | 2.1 | 2.1 | 2.5 | 198 | 0 | 0 | 7.0 |
| `/announcements` | 1.8 | 2.1 | 2.1 | 2.3 | 788 | 0 | 0 | 6.0 |
| `/me/work-from-home` | 1.3 | 2.1 | 2.2 | 2.3 | 27 | 0 | 0 | 8.0 |
| `/me/notifications` | 1.6 | 2.0 | 2.2 | 2.5 | 7914 | 0 | 0 | 6.0 |
| `/legal-texts` | 1.5 | 2.0 | 2.1 | 2.4 | 200 | 0 | 0 | 6.0 |
| `/me/bank-accounts` | 1.4 | 2.0 | 2.2 | 2.6 | 258 | 0 | 0 | 6.0 |
| `/timesheet-settings` | 1.4 | 1.9 | 2.3 | 2.3 | 358 | 0 | 0 | 7.0 |
| `/organization/employee-ids` | 1.4 | 1.9 | 2.1 | 2.1 | 55 | 0 | 0 | 6.0 |
| `/organization/settings` | 1.2 | 1.9 | 2.2 | 3.1 | 386 | 0 | 0 | 7.0 |
| `/pm/staffing-requests` | 1.2 | 1.9 | 1.9 | 1.9 | 12 | 0 | 0 | 7.0 |
| `/me/trusted-devices` | 1.2 | 1.9 | 2.0 | 2.0 | 12 | 0 | 0 | 6.0 |
| `/me/approval-delegations` | 1.3 | 1.8 | 1.9 | 2.0 | 438 | 0 | 0 | 7.0 |
| `/resource-planner/settings` | 1.4 | 1.8 | 1.9 | 1.9 | 183 | 0 | 0 | 8.0 |
| `/me/maternity-benefits` | 1.2 | 1.7 | 1.8 | 1.8 | 260 | 0 | 0 | 8.0 |
| `/approval-settings` | 1.5 | 1.7 | 1.8 | 1.9 | 244 | 0 | 0 | 7.0 |
| `/me/change-requests` | 1.2 | 1.7 | 1.7 | 2.3 | 12 | 0 | 0 | 6.0 |
| `/organization/plan` | 1.2 | 1.7 | 1.8 | 1.8 | 87 | 0 | 0 | 7.0 |
| `/project-settings` | 1.2 | 1.6 | 1.7 | 1.8 | 220 | 0 | 0 | 7.0 |
| `/leave-types` | 1.1 | 1.5 | 1.6 | 1.8 | 1498 | 0 | 0 | 6.0 |
| `/me/sessions` | 1.1 | 1.5 | 1.6 | 2.2 | 1566 | 0 | 0 | 6.0 |
| `/me/notification-preferences` | 1.1 | 1.4 | 1.5 | 1.5 | 11280 | 0 | 0 | 7.0 |
| `/me/notifications/unread-count` | 1.1 | 1.3 | 1.4 | 1.4 | 98 | 0 | 0 | 6.0 |
| `/auth/sign-in-methods` | 0.6 | 0.8 | 1.0 | 1.0 | 16 | 0 | 0 | 2.0 |

## Not measured (no 200 on the warm-up request)

| Endpoint | Status | Reason |
| --- | ---: | --- |
| `/billing/assignments-without-rate` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/billi |
| `/billing/income` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/billi |
| `/helpdesk/queue` | 403 | {"type":"/problems/forbidden","title":"You do not have permission to do this","status":403,"code":"forbidden","instance":"/api/v1/helpdesk/q |
| `/hr/announcements` | 403 | {"type":"/problems/forbidden","title":"You do not have permission to do this","status":403,"code":"forbidden","instance":"/api/v1/hr/announc |
| `/hr/erasure/former-employees` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/hr/er |
| `/hr/exits` | 403 | {"type":"/problems/forbidden","title":"You do not have permission to do this","status":403,"code":"forbidden","instance":"/api/v1/hr/exits", |
| `/hr/exits/settings` | 403 | {"type":"/problems/forbidden","title":"You do not have permission to do this","status":403,"code":"forbidden","instance":"/api/v1/hr/exits/s |
| `/hr/onboarding` | 403 | {"type":"/problems/forbidden","title":"You do not have permission to do this","status":403,"code":"forbidden","instance":"/api/v1/hr/onboard |
| `/hr/onboarding/settings` | 403 | {"type":"/problems/forbidden","title":"You do not have permission to do this","status":403,"code":"forbidden","instance":"/api/v1/hr/onboard |
| `/hr/policies` | 403 | {"type":"/problems/forbidden","title":"You do not have permission to do this","status":403,"code":"forbidden","instance":"/api/v1/hr/policie |
| `/hr/policy-audiences` | 403 | {"type":"/problems/forbidden","title":"You do not have permission to do this","status":403,"code":"forbidden","instance":"/api/v1/hr/policy- |
| `/me/exit/settlement` | 404 | {"type":"/problems/not-found","title":"Not found","status":404,"code":"not_found","instance":"/api/v1/me/exit/settlement","requestId":"01MAR |
| `/me/gratuity/estimate` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/gr |
| `/me/holidays` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/ho |
| `/me/leave/day-count` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/le |
| `/me/loans/quote` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/lo |
| `/me/onboarding` | 404 | {"type":"/problems/not-found","title":"Not found","status":404,"code":"not_found","instance":"/api/v1/me/onboarding","requestId":"01MARN1TZG |
| `/payroll/ctc-review` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/payro |
| `/payroll/filings` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/payro |
| `/payroll/reports/department-cost` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/payro |
| `/payroll/reports/year-to-date` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/payro |
| `/payroll/reports/year-to-date/employees` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/payro |
| `/policy-document-settings` | 403 | {"type":"/problems/forbidden","title":"You do not have permission to do this","status":403,"code":"forbidden","instance":"/api/v1/policy-doc |
| `/project-hours` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/proje |
| `/projects/reports/utilisation` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/proje |
| `/reports/assets` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/repor |
| `/reports/attendance` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/repor |
| `/reports/billable-expenses` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/repor |
| `/reports/claims-advances` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/repor |
| `/reports/headcount` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/repor |
| `/reports/helpdesk` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/repor |
| `/reports/leave` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/repor |
| `/reports/movement` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/repor |
| `/reports/people` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/repor |
| `/reports/timesheet-hours` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/repor |
| `/reports/utilisation` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/repor |
| `/second-admin-request` | 403 | {"type":"/problems/forbidden","title":"You do not have permission to do this","status":403,"code":"forbidden","instance":"/api/v1/second-adm |
| `/team/reports/attendance` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/team/ |
| `/team/reports/leave` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/team/ |
| `/team/reports/timesheet-hours` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/team/ |
