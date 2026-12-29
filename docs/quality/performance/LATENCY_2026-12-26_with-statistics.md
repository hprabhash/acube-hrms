# Backend read latency (in process)

- Run: 2026-12-26 05:39 IST, windows/amd64, Go go1.27.5, 12 CPUs, GOMAXPROCS 12.
- Data: the demo seed (apitest.SeedDemo); signed in as the demo administrator; planner statistics gathered after seeding: true.
- Method: one warm-up, then 40 sequential requests per endpoint through the full handler stack (httptest; no network, no browser).
- Go runtime at the end: 7 goroutines, heap in use 20.0 MB, 91 GC cycles.

**Summary:** 147 endpoints measured; median of their p95s 3.6 ms; 1 over the 75 ms target.

| Endpoint | p50 ms | p95 ms | p99 ms | max ms | bytes | 429s | other non-200 | statements per request |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/attendance/flags` | 126.1 | 135.2 | 140.1 | 142.3 | 678 | 0 | 0 | 24.0 |
| `/pm/dashboard` | 35.7 | 64.7 | 73.0 | 85.8 | 5588 | 0 | 0 | 22.0 |
| `/attendance/overtime` | 41.2 | 45.5 | 46.0 | 48.1 | 2156 | 0 | 0 | 29.0 |
| `/approvals/inbox` | 8.7 | 24.7 | 27.0 | 29.1 | 4513 | 0 | 0 | 8.0 |
| `/reports/saved` | 13.5 | 15.1 | 16.7 | 17.6 | 3291 | 0 | 0 | 12.0 |
| `/me/tax-statement` | 10.2 | 14.5 | 15.1 | 15.9 | 1118 | 0 | 0 | 18.0 |
| `/me/leave/balances` | 6.0 | 12.6 | 13.9 | 14.0 | 878 | 0 | 0 | 10.0 |
| `/payroll/tax-proofs` | 10.0 | 12.2 | 12.3 | 16.3 | 3345 | 0 | 0 | 15.0 |
| `/me/tax-declaration/estimate` | 8.9 | 11.1 | 11.4 | 11.9 | 366 | 0 | 0 | 16.0 |
| `/me/gratuity` | 5.6 | 10.4 | 10.9 | 10.9 | 759 | 0 | 0 | 9.0 |
| `/me/documents` | 9.1 | 10.4 | 12.5 | 15.4 | 1923 | 0 | 0 | 7.0 |
| `/me/attendance/days` | 8.4 | 9.6 | 9.6 | 9.7 | 9824 | 0 | 0 | 21.0 |
| `/payroll/reports/gratuity` | 7.8 | 9.6 | 9.7 | 10.8 | 4347 | 0 | 0 | 12.0 |
| `/payroll/reimbursements` | 8.3 | 9.4 | 9.7 | 10.1 | 6969 | 0 | 0 | 10.0 |
| `/me/reimbursements` | 6.8 | 9.4 | 10.1 | 10.8 | 6238 | 0 | 0 | 18.0 |
| `/team/reimbursements` | 6.4 | 9.1 | 9.9 | 10.2 | 4548 | 0 | 0 | 11.0 |
| `/payroll/reports/tax-declarations` | 7.3 | 8.8 | 12.3 | 12.4 | 1291 | 0 | 0 | 12.0 |
| `/policy-settings` | 6.3 | 8.7 | 9.0 | 10.8 | 8971 | 0 | 0 | 6.0 |
| `/payroll/settlements` | 6.8 | 8.0 | 8.0 | 8.2 | 1382 | 0 | 0 | 9.0 |
| `/asset-requests` | 6.8 | 7.9 | 8.3 | 8.6 | 2133 | 0 | 0 | 8.0 |
| `/asset-due-dates` | 5.4 | 7.9 | 8.0 | 8.3 | 2123 | 0 | 0 | 8.0 |
| `/payroll/reports/salary-structure` | 5.7 | 7.7 | 7.9 | 8.0 | 6595 | 0 | 0 | 11.0 |
| `/reports/access-review` | 7.0 | 7.7 | 7.7 | 8.2 | 6376 | 0 | 0 | 13.0 |
| `/resource-planner` | 6.2 | 7.5 | 7.7 | 7.8 | 6351 | 0 | 0 | 12.0 |
| `/team/policies` | 4.3 | 7.2 | 7.2 | 7.3 | 12 | 0 | 0 | 6.0 |
| `/leave/requests` | 4.0 | 7.0 | 7.3 | 7.3 | 3710 | 0 | 0 | 8.0 |
| `/me/appraisals` | 3.4 | 6.7 | 7.1 | 7.3 | 1137 | 0 | 0 | 8.0 |
| `/payroll/loans` | 6.0 | 6.7 | 6.8 | 8.0 | 2294 | 0 | 0 | 10.0 |
| `/payroll/employees` | 5.0 | 6.6 | 6.6 | 7.0 | 6047 | 0 | 0 | 9.0 |
| `/audit-events` | 4.5 | 6.5 | 6.8 | 7.0 | 10770 | 0 | 0 | 8.0 |
| `/me/leave/encashments` | 5.0 | 6.2 | 6.3 | 7.1 | 72 | 0 | 0 | 12.0 |
| `/organization/ip-allowlist` | 3.6 | 6.1 | 6.3 | 6.5 | 171 | 0 | 0 | 7.0 |
| `/me/tax-declaration` | 4.9 | 6.0 | 6.1 | 7.5 | 1300 | 0 | 0 | 12.0 |
| `/me/salary` | 3.4 | 6.0 | 6.4 | 6.6 | 778 | 0 | 0 | 8.0 |
| `/assignments` | 3.9 | 5.8 | 6.0 | 8.2 | 4646 | 0 | 0 | 7.0 |
| `/hr/appraisal-cycles` | 5.1 | 5.8 | 6.0 | 7.0 | 507 | 0 | 0 | 8.0 |
| `/policies` | 4.2 | 5.7 | 6.0 | 6.8 | 2658 | 0 | 0 | 8.0 |
| `/payroll/statutory-rules` | 4.1 | 5.7 | 6.2 | 6.3 | 22877 | 0 | 0 | 11.0 |
| `/me/tax-proofs` | 4.9 | 5.7 | 5.7 | 6.5 | 3556 | 0 | 0 | 14.0 |
| `/accessories` | 4.0 | 5.7 | 6.1 | 6.6 | 751 | 0 | 0 | 8.0 |
| `/me/leave/requests` | 3.1 | 5.6 | 5.7 | 6.1 | 1510 | 0 | 0 | 8.0 |
| `/employees` | 3.2 | 5.3 | 5.5 | 5.8 | 11663 | 0 | 0 | 8.0 |
| `/attendance/team/overtime` | 3.6 | 5.3 | 5.5 | 5.9 | 56 | 0 | 0 | 9.0 |
| `/assets` | 4.1 | 5.3 | 5.4 | 7.1 | 4508 | 0 | 0 | 7.0 |
| `/notification-settings` | 3.3 | 5.3 | 5.5 | 6.3 | 57770 | 0 | 0 | 10.0 |
| `/payroll/tax-declarations` | 4.5 | 5.2 | 5.7 | 6.0 | 3116 | 0 | 0 | 11.0 |
| `/organization/legal-details` | 4.0 | 5.2 | 5.4 | 5.6 | 1564 | 0 | 0 | 11.0 |
| `/roles` | 3.1 | 5.1 | 5.3 | 6.1 | 17917 | 0 | 0 | 7.0 |
| `/accessory-settings` | 3.3 | 5.0 | 5.2 | 5.6 | 464 | 0 | 0 | 8.0 |
| `/branches` | 4.2 | 4.9 | 5.5 | 5.5 | 1270 | 0 | 0 | 8.0 |
| `/team/appraisals` | 1.7 | 4.8 | 5.3 | 5.4 | 12 | 0 | 0 | 7.0 |
| `/retention-settings` | 3.4 | 4.8 | 4.9 | 5.0 | 7333 | 0 | 0 | 11.0 |
| `/projects` | 3.2 | 4.5 | 4.6 | 4.6 | 1654 | 0 | 0 | 7.0 |
| `/leave/policy` | 2.8 | 4.3 | 4.4 | 4.5 | 740 | 0 | 0 | 9.0 |
| `/payroll/runs` | 3.3 | 4.3 | 4.3 | 4.4 | 2246 | 0 | 0 | 7.0 |
| `/me/loans` | 3.3 | 4.3 | 4.3 | 4.4 | 582 | 0 | 0 | 11.0 |
| `/me/assets` | 2.8 | 4.2 | 4.5 | 4.5 | 711 | 0 | 0 | 8.0 |
| `/attendance/corrections` | 2.7 | 4.2 | 4.2 | 4.5 | 1162 | 0 | 0 | 7.0 |
| `/attendance/team` | 2.5 | 4.2 | 4.5 | 5.9 | 30 | 0 | 0 | 7.0 |
| `/clients` | 2.9 | 4.2 | 4.4 | 5.0 | 1187 | 0 | 0 | 7.0 |
| `/me/family` | 3.2 | 4.1 | 4.5 | 4.5 | 484 | 0 | 0 | 13.0 |
| `/me/project-hours` | 2.8 | 4.1 | 4.3 | 4.4 | 603 | 0 | 0 | 8.0 |
| `/attendance/today` | 3.0 | 4.1 | 4.2 | 4.2 | 63 | 0 | 0 | 10.0 |
| `/integrations` | 3.4 | 4.1 | 4.5 | 7.1 | 1961 | 0 | 0 | 11.0 |
| `/asset-summary` | 3.1 | 4.1 | 4.2 | 4.6 | 147 | 0 | 0 | 7.0 |
| `/role-grant-requests` | 2.2 | 4.1 | 4.9 | 5.2 | 640 | 0 | 0 | 7.0 |
| `/announcements` | 2.9 | 4.0 | 4.0 | 4.0 | 786 | 0 | 0 | 6.0 |
| `/me/skills` | 2.9 | 3.9 | 4.1 | 4.7 | 156 | 0 | 0 | 10.0 |
| `/me/tickets` | 3.0 | 3.9 | 4.0 | 4.2 | 3809 | 0 | 0 | 8.0 |
| `/hr/erasure-requests` | 2.8 | 3.9 | 4.0 | 8.4 | 4119 | 0 | 0 | 8.0 |
| `/payroll/salary-structures` | 3.3 | 3.9 | 3.9 | 4.1 | 1195 | 0 | 0 | 9.0 |
| `/account-action-requests` | 3.0 | 3.8 | 4.1 | 4.5 | 12 | 0 | 0 | 7.0 |
| `/timesheet-settings` | 2.0 | 3.8 | 3.8 | 4.4 | 358 | 0 | 0 | 7.0 |
| `/me/education` | 2.9 | 3.6 | 3.8 | 3.8 | 169 | 0 | 0 | 9.0 |
| `/me/timesheets` | 2.7 | 3.6 | 3.7 | 3.9 | 674 | 0 | 0 | 7.0 |
| `/live-sessions` | 3.1 | 3.6 | 4.3 | 5.6 | 11253 | 0 | 0 | 7.0 |
| `/me/profile` | 2.1 | 3.6 | 3.6 | 3.8 | 1398 | 0 | 0 | 7.0 |
| `/audit-events/summary` | 2.8 | 3.6 | 3.6 | 3.8 | 63 | 0 | 0 | 7.0 |
| `/payroll/components` | 2.7 | 3.5 | 3.6 | 3.6 | 470 | 0 | 0 | 8.0 |
| `/me/payslips` | 2.4 | 3.5 | 3.7 | 4.0 | 632 | 0 | 0 | 7.0 |
| `/designations` | 1.9 | 3.5 | 3.9 | 4.0 | 1588 | 0 | 0 | 7.0 |
| `/auth/session` | 2.8 | 3.5 | 3.5 | 3.6 | 3314 | 0 | 0 | 9.0 |
| `/payroll/settings` | 2.7 | 3.5 | 3.6 | 3.9 | 666 | 0 | 0 | 8.0 |
| `/me/attendance/today` | 2.3 | 3.5 | 3.5 | 3.6 | 79 | 0 | 0 | 9.0 |
| `/grades` | 2.8 | 3.5 | 3.9 | 3.9 | 1890 | 0 | 0 | 9.0 |
| `/me/travel-documents` | 2.5 | 3.5 | 3.6 | 4.1 | 150 | 0 | 0 | 9.0 |
| `/claim-settings` | 2.7 | 3.5 | 3.5 | 3.6 | 196 | 0 | 0 | 9.0 |
| `/payroll/claim-types` | 2.3 | 3.4 | 3.4 | 3.9 | 4143 | 0 | 0 | 8.0 |
| `/aadhaar-settings` | 2.6 | 3.4 | 3.6 | 4.4 | 814 | 0 | 0 | 8.0 |
| `/me/attendance/corrections` | 2.0 | 3.3 | 3.4 | 3.4 | 599 | 0 | 0 | 7.0 |
| `/licences` | 2.2 | 3.3 | 3.9 | 3.9 | 29 | 0 | 0 | 8.0 |
| `/me/notification-preferences` | 2.1 | 3.3 | 3.6 | 3.9 | 11280 | 0 | 0 | 7.0 |
| `/loan-settings` | 2.5 | 3.3 | 3.5 | 3.7 | 379 | 0 | 0 | 8.0 |
| `/me/google-identity` | 2.0 | 3.3 | 3.4 | 4.1 | 88 | 0 | 0 | 8.0 |
| `/team/assets` | 2.4 | 3.2 | 3.7 | 4.2 | 12 | 0 | 0 | 6.0 |
| `/leave/work-from-home` | 2.4 | 3.2 | 3.4 | 3.7 | 959 | 0 | 0 | 7.0 |
| `/leave/encashments` | 2.4 | 3.2 | 3.2 | 3.2 | 24 | 0 | 0 | 8.0 |
| `/users` | 2.6 | 3.2 | 3.4 | 4.0 | 2462 | 0 | 0 | 8.0 |
| `/me/exit` | 2.3 | 3.1 | 3.2 | 3.3 | 361 | 0 | 0 | 9.0 |
| `/master-lists` | 2.7 | 3.1 | 3.5 | 4.3 | 2633 | 0 | 0 | 8.0 |
| `/timesheets` | 2.3 | 3.1 | 3.2 | 4.1 | 1690 | 0 | 0 | 7.0 |
| `/email-sending` | 2.5 | 3.1 | 3.2 | 4.2 | 427 | 0 | 0 | 8.0 |
| `/approval-settings` | 2.3 | 3.1 | 3.2 | 3.7 | 244 | 0 | 0 | 7.0 |
| `/permissions` | 2.5 | 3.0 | 3.2 | 3.4 | 7246 | 0 | 0 | 7.0 |
| `/me/comp-off` | 2.0 | 3.0 | 3.0 | 3.2 | 101 | 0 | 0 | 11.0 |
| `/payroll/grade-bands` | 2.3 | 3.0 | 3.0 | 3.0 | 1163 | 0 | 0 | 8.0 |
| `/payroll/statutory-output-settings` | 2.4 | 2.9 | 3.0 | 3.1 | 5594 | 0 | 0 | 8.0 |
| `/me/work-from-home` | 2.0 | 2.9 | 2.9 | 8.6 | 27 | 0 | 0 | 8.0 |
| `/me/team-away` | 1.9 | 2.8 | 3.1 | 3.7 | 53 | 0 | 0 | 6.0 |
| `/holiday-calendars` | 2.1 | 2.8 | 3.0 | 3.3 | 1980 | 0 | 0 | 8.0 |
| `/departments` | 2.3 | 2.8 | 2.8 | 3.0 | 1336 | 0 | 0 | 7.0 |
| `/appraisal-settings` | 2.2 | 2.7 | 2.8 | 3.2 | 239 | 0 | 0 | 7.0 |
| `/change-requests` | 2.0 | 2.7 | 3.0 | 3.1 | 12 | 0 | 0 | 7.0 |
| `/me/sessions` | 1.5 | 2.6 | 2.7 | 3.0 | 1570 | 0 | 0 | 6.0 |
| `/me/notifications` | 2.2 | 2.6 | 3.1 | 4.1 | 7918 | 0 | 0 | 6.0 |
| `/attendance-settings` | 2.1 | 2.6 | 2.9 | 2.9 | 1861 | 0 | 0 | 8.0 |
| `/organization/plan` | 2.0 | 2.6 | 2.7 | 2.7 | 87 | 0 | 0 | 7.0 |
| `/attendance/devices` | 1.9 | 2.6 | 2.7 | 3.2 | 35 | 0 | 0 | 8.0 |
| `/employee-record-settings` | 2.1 | 2.6 | 2.6 | 3.0 | 226 | 0 | 0 | 8.0 |
| `/role-change-requests` | 1.9 | 2.5 | 2.7 | 2.8 | 12 | 0 | 0 | 7.0 |
| `/me/licences` | 1.8 | 2.5 | 2.7 | 2.8 | 12 | 0 | 0 | 7.0 |
| `/shifts` | 1.7 | 2.5 | 2.7 | 2.8 | 1826 | 0 | 0 | 8.0 |
| `/me/bank-accounts` | 2.0 | 2.5 | 2.6 | 3.2 | 258 | 0 | 0 | 6.0 |
| `/me/assignments` | 1.4 | 2.5 | 2.5 | 2.5 | 556 | 0 | 0 | 6.0 |
| `/pm/staffing-requests` | 1.9 | 2.5 | 2.6 | 2.6 | 12 | 0 | 0 | 7.0 |
| `/resource-planner/settings` | 1.9 | 2.4 | 2.5 | 2.6 | 183 | 0 | 0 | 8.0 |
| `/organization/settings` | 2.1 | 2.4 | 2.5 | 2.8 | 386 | 0 | 0 | 7.0 |
| `/me/approval-delegates` | 1.8 | 2.4 | 2.5 | 2.5 | 89 | 0 | 0 | 7.0 |
| `/me/accessories` | 1.5 | 2.4 | 2.6 | 2.7 | 12 | 0 | 0 | 7.0 |
| `/me/aadhaar` | 1.8 | 2.3 | 2.4 | 2.5 | 958 | 0 | 0 | 8.0 |
| `/legal-texts` | 1.9 | 2.3 | 3.1 | 3.3 | 200 | 0 | 0 | 6.0 |
| `/me/change-requests` | 1.7 | 2.3 | 2.3 | 2.5 | 12 | 0 | 0 | 6.0 |
| `/me/maternity-benefits` | 1.8 | 2.3 | 3.4 | 5.0 | 260 | 0 | 0 | 8.0 |
| `/helpdesk/settings` | 1.8 | 2.3 | 2.3 | 2.3 | 198 | 0 | 0 | 7.0 |
| `/leave/year-closings` | 1.4 | 2.2 | 2.2 | 2.4 | 12 | 0 | 0 | 7.0 |
| `/me/notifications/unread-count` | 1.7 | 2.2 | 2.4 | 2.5 | 98 | 0 | 0 | 6.0 |
| `/leave/settings` | 1.8 | 2.2 | 2.4 | 2.6 | 57 | 0 | 0 | 7.0 |
| `/attendance/geofences` | 1.4 | 2.1 | 2.1 | 2.6 | 597 | 0 | 0 | 7.0 |
| `/me/asset-requests` | 1.7 | 2.1 | 2.3 | 2.4 | 437 | 0 | 0 | 7.0 |
| `/project-settings` | 1.4 | 2.1 | 2.1 | 2.6 | 220 | 0 | 0 | 7.0 |
| `/staffing-requests` | 1.5 | 2.0 | 2.2 | 2.2 | 12 | 0 | 0 | 8.0 |
| `/leave-types` | 1.4 | 2.0 | 2.4 | 2.7 | 1498 | 0 | 0 | 6.0 |
| `/me/trusted-devices` | 1.5 | 2.0 | 2.2 | 2.5 | 12 | 0 | 0 | 6.0 |
| `/team/members` | 1.3 | 1.9 | 1.9 | 2.9 | 12 | 0 | 0 | 6.0 |
| `/me/approval-delegations` | 1.2 | 1.9 | 1.9 | 2.0 | 438 | 0 | 0 | 7.0 |
| `/organization/employee-ids` | 1.4 | 1.9 | 1.9 | 2.1 | 55 | 0 | 0 | 6.0 |
| `/auth/sign-in-methods` | 0.7 | 0.7 | 0.8 | 0.8 | 16 | 0 | 0 | 2.0 |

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
| `/me/exit/settlement` | 404 | {"type":"/problems/not-found","title":"Not found","status":404,"code":"not_found","instance":"/api/v1/me/exit/settlement","requestId":"01MAQ |
| `/me/gratuity/estimate` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/gr |
| `/me/holidays` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/ho |
| `/me/leave/day-count` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/le |
| `/me/loans/quote` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/lo |
| `/me/onboarding` | 404 | {"type":"/problems/not-found","title":"Not found","status":404,"code":"not_found","instance":"/api/v1/me/onboarding","requestId":"01MAQTWCYT |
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
