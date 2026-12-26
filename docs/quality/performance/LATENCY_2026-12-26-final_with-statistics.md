# Backend read latency (in process)

- Run: 2026-12-26 13:17 IST, windows/amd64, Go go1.27.5, 12 CPUs, GOMAXPROCS 12.
- Data: the demo seed (apitest.SeedDemo); signed in as the demo administrator; planner statistics gathered after seeding: true.
- Method: one warm-up, then 40 sequential requests per endpoint through the full handler stack (httptest; no network, no browser).
- Go runtime at the end: 7 goroutines, heap in use 18.8 MB, 91 GC cycles.

**Summary:** 147 endpoints measured; median of their p95s 2.9 ms; 0 over the 75 ms target.

| Endpoint | p50 ms | p95 ms | p99 ms | max ms | bytes | 429s | other non-200 | statements per request |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/attendance/flags` | 38.8 | 41.7 | 44.3 | 56.4 | 678 | 0 | 0 | 24.0 |
| `/pm/dashboard` | 26.2 | 29.3 | 29.7 | 30.7 | 5587 | 0 | 0 | 22.0 |
| `/attendance/overtime` | 18.0 | 22.0 | 22.1 | 23.0 | 2156 | 0 | 0 | 29.0 |
| `/payroll/reports/gratuity` | 7.1 | 17.8 | 18.5 | 43.3 | 4347 | 0 | 0 | 12.0 |
| `/reports/saved` | 13.7 | 15.6 | 15.9 | 16.3 | 3291 | 0 | 0 | 12.0 |
| `/me/tax-declaration/estimate` | 8.2 | 10.9 | 11.9 | 13.9 | 366 | 0 | 0 | 16.0 |
| `/approvals/inbox` | 8.4 | 10.8 | 10.9 | 12.3 | 4511 | 0 | 0 | 8.0 |
| `/me/tax-statement` | 8.0 | 10.6 | 10.8 | 11.3 | 1118 | 0 | 0 | 18.0 |
| `/payroll/tax-proofs` | 7.4 | 10.0 | 10.1 | 10.2 | 3344 | 0 | 0 | 15.0 |
| `/me/documents` | 8.5 | 9.7 | 9.8 | 9.9 | 1924 | 0 | 0 | 7.0 |
| `/me/gratuity` | 4.6 | 9.5 | 10.0 | 10.4 | 759 | 0 | 0 | 9.0 |
| `/reports/access-review` | 7.1 | 9.4 | 10.2 | 10.3 | 6376 | 0 | 0 | 13.0 |
| `/team/reimbursements` | 6.9 | 8.4 | 8.5 | 9.8 | 4544 | 0 | 0 | 11.0 |
| `/payroll/reimbursements` | 7.0 | 8.4 | 8.9 | 9.0 | 6963 | 0 | 0 | 10.0 |
| `/resource-planner` | 6.4 | 7.7 | 7.8 | 8.0 | 6351 | 0 | 0 | 12.0 |
| `/payroll/reports/tax-declarations` | 6.4 | 7.3 | 7.6 | 8.6 | 1291 | 0 | 0 | 12.0 |
| `/team/policies` | 4.2 | 6.9 | 7.4 | 11.5 | 12 | 0 | 0 | 6.0 |
| `/policy-settings` | 5.6 | 6.9 | 7.2 | 8.5 | 8972 | 0 | 0 | 6.0 |
| `/payroll/settlements` | 5.6 | 6.8 | 6.9 | 7.8 | 1382 | 0 | 0 | 9.0 |
| `/payroll/reports/salary-structure` | 4.4 | 6.5 | 7.0 | 9.0 | 6595 | 0 | 0 | 11.0 |
| `/asset-requests` | 5.1 | 6.1 | 6.3 | 8.1 | 2129 | 0 | 0 | 8.0 |
| `/me/attendance/days` | 5.0 | 6.1 | 6.6 | 7.1 | 9824 | 0 | 0 | 21.0 |
| `/me/reimbursements` | 4.4 | 6.0 | 6.1 | 6.6 | 6237 | 0 | 0 | 18.0 |
| `/assets` | 3.7 | 5.8 | 6.0 | 6.6 | 4509 | 0 | 0 | 7.0 |
| `/me/appraisals` | 3.5 | 5.7 | 7.0 | 7.7 | 1137 | 0 | 0 | 8.0 |
| `/asset-due-dates` | 4.5 | 5.7 | 6.2 | 7.6 | 2123 | 0 | 0 | 8.0 |
| `/retention-settings` | 4.1 | 5.6 | 5.8 | 6.7 | 7333 | 0 | 0 | 11.0 |
| `/payroll/loans` | 4.7 | 5.5 | 5.5 | 6.0 | 2294 | 0 | 0 | 10.0 |
| `/hr/appraisal-cycles` | 4.5 | 5.4 | 5.5 | 5.6 | 507 | 0 | 0 | 8.0 |
| `/asset-summary` | 3.2 | 5.3 | 5.6 | 5.9 | 147 | 0 | 0 | 7.0 |
| `/me/tax-declaration` | 3.0 | 5.2 | 5.3 | 6.1 | 1300 | 0 | 0 | 12.0 |
| `/me/tax-proofs` | 4.2 | 5.2 | 5.3 | 5.6 | 3556 | 0 | 0 | 14.0 |
| `/assignments` | 3.6 | 5.1 | 5.4 | 6.6 | 4646 | 0 | 0 | 7.0 |
| `/leave/requests` | 2.2 | 5.0 | 5.1 | 5.8 | 3710 | 0 | 0 | 8.0 |
| `/leave/work-from-home` | 2.7 | 4.8 | 4.9 | 5.1 | 958 | 0 | 0 | 7.0 |
| `/team/appraisals` | 1.2 | 4.7 | 4.7 | 5.8 | 12 | 0 | 0 | 7.0 |
| `/me/leave/requests` | 1.8 | 4.7 | 5.4 | 6.2 | 1510 | 0 | 0 | 8.0 |
| `/employees` | 2.8 | 4.6 | 5.0 | 5.0 | 11663 | 0 | 0 | 8.0 |
| `/payroll/employees` | 3.6 | 4.5 | 4.6 | 4.7 | 6047 | 0 | 0 | 9.0 |
| `/live-sessions` | 2.7 | 4.5 | 5.2 | 6.5 | 11251 | 0 | 0 | 7.0 |
| `/attendance/corrections` | 2.2 | 4.5 | 4.5 | 5.4 | 1160 | 0 | 0 | 7.0 |
| `/audit-events` | 2.9 | 4.4 | 5.1 | 5.2 | 10772 | 0 | 0 | 8.0 |
| `/me/skills` | 2.4 | 4.4 | 4.7 | 5.6 | 156 | 0 | 0 | 10.0 |
| `/auth/session` | 2.4 | 4.3 | 4.5 | 4.6 | 3314 | 0 | 0 | 9.0 |
| `/payroll/statutory-rules` | 3.1 | 4.2 | 4.2 | 4.6 | 22877 | 0 | 0 | 11.0 |
| `/projects` | 3.2 | 4.2 | 5.1 | 5.2 | 1654 | 0 | 0 | 7.0 |
| `/payroll/tax-declarations` | 3.2 | 4.1 | 4.2 | 5.1 | 3116 | 0 | 0 | 11.0 |
| `/policies` | 3.4 | 4.1 | 6.2 | 6.6 | 2659 | 0 | 0 | 8.0 |
| `/roles` | 2.8 | 4.0 | 4.2 | 4.2 | 17917 | 0 | 0 | 7.0 |
| `/organization/ip-allowlist` | 2.8 | 4.0 | 4.3 | 4.7 | 171 | 0 | 0 | 7.0 |
| `/integrations` | 2.9 | 4.0 | 4.7 | 6.2 | 1961 | 0 | 0 | 11.0 |
| `/me/leave/encashments` | 3.0 | 4.0 | 4.0 | 5.8 | 72 | 0 | 0 | 12.0 |
| `/users` | 3.0 | 4.0 | 4.3 | 5.9 | 2462 | 0 | 0 | 8.0 |
| `/me/leave/balances` | 2.7 | 4.0 | 4.4 | 5.1 | 878 | 0 | 0 | 10.0 |
| `/payroll/settings` | 2.7 | 3.8 | 4.2 | 4.3 | 666 | 0 | 0 | 8.0 |
| `/branches` | 3.0 | 3.7 | 4.1 | 4.6 | 1270 | 0 | 0 | 8.0 |
| `/accessories` | 2.8 | 3.7 | 3.8 | 4.2 | 751 | 0 | 0 | 8.0 |
| `/payroll/salary-structures` | 2.8 | 3.6 | 3.7 | 4.0 | 1195 | 0 | 0 | 9.0 |
| `/payroll/runs` | 2.5 | 3.5 | 3.7 | 4.0 | 2248 | 0 | 0 | 7.0 |
| `/organization/settings` | 1.8 | 3.5 | 3.7 | 4.2 | 386 | 0 | 0 | 7.0 |
| `/attendance/team/overtime` | 2.5 | 3.5 | 3.5 | 4.1 | 56 | 0 | 0 | 9.0 |
| `/me/asset-requests` | 2.1 | 3.5 | 3.5 | 5.3 | 436 | 0 | 0 | 7.0 |
| `/me/loans` | 2.2 | 3.4 | 3.5 | 3.7 | 582 | 0 | 0 | 11.0 |
| `/organization/legal-details` | 2.8 | 3.3 | 3.4 | 3.5 | 1564 | 0 | 0 | 11.0 |
| `/clients` | 2.5 | 3.3 | 3.3 | 3.4 | 1187 | 0 | 0 | 7.0 |
| `/timesheets` | 2.5 | 3.2 | 3.2 | 3.3 | 1690 | 0 | 0 | 7.0 |
| `/team/assets` | 2.3 | 3.2 | 3.5 | 3.8 | 12 | 0 | 0 | 6.0 |
| `/aadhaar-settings` | 2.4 | 3.1 | 3.5 | 3.6 | 814 | 0 | 0 | 8.0 |
| `/hr/erasure-requests` | 2.5 | 3.1 | 3.3 | 3.6 | 4119 | 0 | 0 | 8.0 |
| `/me/salary` | 2.4 | 3.0 | 3.3 | 4.3 | 778 | 0 | 0 | 8.0 |
| `/me/timesheets` | 2.1 | 3.0 | 3.2 | 3.4 | 674 | 0 | 0 | 7.0 |
| `/loan-settings` | 2.0 | 3.0 | 3.2 | 10.3 | 379 | 0 | 0 | 8.0 |
| `/role-grant-requests` | 2.0 | 3.0 | 3.1 | 3.6 | 640 | 0 | 0 | 7.0 |
| `/licences` | 1.4 | 2.9 | 3.7 | 5.5 | 29 | 0 | 0 | 8.0 |
| `/master-lists` | 2.3 | 2.9 | 2.9 | 3.9 | 2633 | 0 | 0 | 8.0 |
| `/me/project-hours` | 1.8 | 2.9 | 3.0 | 3.0 | 603 | 0 | 0 | 8.0 |
| `/helpdesk/settings` | 1.7 | 2.9 | 3.1 | 3.2 | 198 | 0 | 0 | 7.0 |
| `/me/attendance/corrections` | 1.7 | 2.8 | 2.9 | 4.0 | 598 | 0 | 0 | 7.0 |
| `/me/assets` | 1.5 | 2.8 | 2.8 | 3.0 | 711 | 0 | 0 | 8.0 |
| `/notification-settings` | 1.9 | 2.8 | 2.9 | 3.2 | 57770 | 0 | 0 | 10.0 |
| `/me/payslips` | 1.7 | 2.7 | 2.9 | 3.1 | 632 | 0 | 0 | 7.0 |
| `/attendance/today` | 1.8 | 2.7 | 3.1 | 3.6 | 63 | 0 | 0 | 10.0 |
| `/accessory-settings` | 1.8 | 2.7 | 2.9 | 3.4 | 464 | 0 | 0 | 8.0 |
| `/grades` | 2.1 | 2.7 | 2.7 | 4.0 | 1890 | 0 | 0 | 9.0 |
| `/role-change-requests` | 1.8 | 2.7 | 2.8 | 3.9 | 12 | 0 | 0 | 7.0 |
| `/me/attendance/today` | 1.9 | 2.7 | 2.7 | 3.1 | 79 | 0 | 0 | 9.0 |
| `/me/licences` | 1.3 | 2.7 | 2.7 | 4.1 | 12 | 0 | 0 | 7.0 |
| `/me/team-away` | 1.2 | 2.7 | 3.0 | 3.4 | 53 | 0 | 0 | 6.0 |
| `/me/profile` | 1.2 | 2.7 | 2.9 | 3.1 | 1398 | 0 | 0 | 7.0 |
| `/email-sending` | 1.9 | 2.7 | 2.7 | 2.8 | 427 | 0 | 0 | 8.0 |
| `/me/family` | 2.0 | 2.6 | 2.7 | 3.9 | 484 | 0 | 0 | 13.0 |
| `/me/sessions` | 1.2 | 2.6 | 3.4 | 3.6 | 1570 | 0 | 0 | 6.0 |
| `/payroll/statutory-output-settings` | 2.0 | 2.6 | 2.8 | 2.8 | 5594 | 0 | 0 | 8.0 |
| `/payroll/components` | 1.8 | 2.6 | 2.7 | 2.7 | 470 | 0 | 0 | 8.0 |
| `/me/google-identity` | 1.6 | 2.6 | 2.7 | 2.7 | 88 | 0 | 0 | 8.0 |
| `/attendance/team` | 1.7 | 2.6 | 2.6 | 2.7 | 30 | 0 | 0 | 7.0 |
| `/resource-planner/settings` | 1.9 | 2.6 | 4.4 | 5.5 | 183 | 0 | 0 | 8.0 |
| `/me/accessories` | 1.2 | 2.5 | 2.6 | 2.7 | 12 | 0 | 0 | 7.0 |
| `/claim-settings` | 2.0 | 2.5 | 2.5 | 2.9 | 196 | 0 | 0 | 9.0 |
| `/me/notifications` | 1.5 | 2.5 | 2.5 | 3.0 | 7918 | 0 | 0 | 6.0 |
| `/me/travel-documents` | 2.0 | 2.5 | 2.5 | 2.5 | 150 | 0 | 0 | 9.0 |
| `/holiday-calendars` | 1.9 | 2.4 | 2.4 | 3.0 | 1980 | 0 | 0 | 8.0 |
| `/approval-settings` | 1.9 | 2.4 | 2.5 | 3.3 | 244 | 0 | 0 | 7.0 |
| `/announcements` | 1.8 | 2.4 | 2.4 | 3.0 | 788 | 0 | 0 | 6.0 |
| `/pm/staffing-requests` | 1.2 | 2.3 | 2.4 | 2.4 | 12 | 0 | 0 | 7.0 |
| `/change-requests` | 1.5 | 2.3 | 2.4 | 2.4 | 12 | 0 | 0 | 7.0 |
| `/attendance-settings` | 1.8 | 2.3 | 2.4 | 2.8 | 1861 | 0 | 0 | 8.0 |
| `/attendance/devices` | 1.4 | 2.3 | 3.1 | 3.4 | 35 | 0 | 0 | 8.0 |
| `/departments` | 1.9 | 2.3 | 2.3 | 4.0 | 1336 | 0 | 0 | 7.0 |
| `/payroll/claim-types` | 1.4 | 2.3 | 2.3 | 2.5 | 4143 | 0 | 0 | 8.0 |
| `/payroll/grade-bands` | 1.5 | 2.3 | 2.3 | 2.6 | 1163 | 0 | 0 | 8.0 |
| `/me/comp-off` | 1.7 | 2.3 | 2.6 | 2.6 | 101 | 0 | 0 | 11.0 |
| `/audit-events/summary` | 1.7 | 2.3 | 2.3 | 3.0 | 63 | 0 | 0 | 7.0 |
| `/me/aadhaar` | 1.8 | 2.2 | 2.5 | 2.9 | 958 | 0 | 0 | 8.0 |
| `/timesheet-settings` | 1.6 | 2.2 | 2.3 | 2.5 | 358 | 0 | 0 | 7.0 |
| `/appraisal-settings` | 1.5 | 2.2 | 2.2 | 2.2 | 239 | 0 | 0 | 7.0 |
| `/account-action-requests` | 1.6 | 2.2 | 2.4 | 2.6 | 12 | 0 | 0 | 7.0 |
| `/me/approval-delegates` | 1.7 | 2.1 | 2.2 | 3.0 | 89 | 0 | 0 | 7.0 |
| `/me/maternity-benefits` | 1.1 | 2.1 | 2.5 | 2.8 | 260 | 0 | 0 | 8.0 |
| `/employee-record-settings` | 1.8 | 2.1 | 2.3 | 2.6 | 226 | 0 | 0 | 8.0 |
| `/project-settings` | 1.3 | 2.1 | 2.1 | 2.2 | 220 | 0 | 0 | 7.0 |
| `/me/tickets` | 1.7 | 2.0 | 2.1 | 2.2 | 3808 | 0 | 0 | 8.0 |
| `/me/education` | 1.4 | 2.0 | 2.1 | 2.7 | 169 | 0 | 0 | 9.0 |
| `/designations` | 1.3 | 2.0 | 2.2 | 2.3 | 1588 | 0 | 0 | 7.0 |
| `/me/exit` | 1.3 | 2.0 | 2.3 | 2.3 | 361 | 0 | 0 | 9.0 |
| `/me/approval-delegations` | 1.3 | 2.0 | 3.0 | 3.5 | 438 | 0 | 0 | 7.0 |
| `/leave/policy` | 1.3 | 2.0 | 2.2 | 2.2 | 740 | 0 | 0 | 9.0 |
| `/me/work-from-home` | 1.2 | 2.0 | 2.5 | 2.8 | 27 | 0 | 0 | 8.0 |
| `/leave/encashments` | 1.3 | 1.9 | 2.2 | 2.8 | 24 | 0 | 0 | 8.0 |
| `/me/notification-preferences` | 1.2 | 1.9 | 1.9 | 2.0 | 11280 | 0 | 0 | 7.0 |
| `/shifts` | 1.2 | 1.9 | 2.0 | 2.2 | 1826 | 0 | 0 | 8.0 |
| `/me/trusted-devices` | 1.1 | 1.9 | 1.9 | 2.0 | 12 | 0 | 0 | 6.0 |
| `/organization/plan` | 1.2 | 1.9 | 1.9 | 2.0 | 87 | 0 | 0 | 7.0 |
| `/me/assignments` | 1.2 | 1.8 | 2.0 | 2.1 | 556 | 0 | 0 | 6.0 |
| `/me/notifications/unread-count` | 1.3 | 1.8 | 1.9 | 1.9 | 98 | 0 | 0 | 6.0 |
| `/attendance/geofences` | 1.2 | 1.8 | 1.8 | 2.1 | 597 | 0 | 0 | 7.0 |
| `/me/change-requests` | 1.2 | 1.8 | 1.9 | 1.9 | 12 | 0 | 0 | 6.0 |
| `/me/bank-accounts` | 1.2 | 1.8 | 1.9 | 2.2 | 258 | 0 | 0 | 6.0 |
| `/staffing-requests` | 1.3 | 1.7 | 1.9 | 2.2 | 12 | 0 | 0 | 8.0 |
| `/organization/employee-ids` | 1.2 | 1.7 | 1.8 | 2.3 | 55 | 0 | 0 | 6.0 |
| `/leave/year-closings` | 1.2 | 1.7 | 1.8 | 1.8 | 12 | 0 | 0 | 7.0 |
| `/legal-texts` | 1.2 | 1.7 | 1.8 | 1.9 | 200 | 0 | 0 | 6.0 |
| `/leave/settings` | 1.1 | 1.7 | 1.7 | 1.8 | 57 | 0 | 0 | 7.0 |
| `/team/members` | 1.1 | 1.6 | 2.1 | 2.2 | 12 | 0 | 0 | 6.0 |
| `/permissions` | 1.2 | 1.5 | 1.9 | 2.1 | 7246 | 0 | 0 | 7.0 |
| `/leave-types` | 0.9 | 1.2 | 1.3 | 1.4 | 1498 | 0 | 0 | 6.0 |
| `/auth/sign-in-methods` | 0.6 | 0.7 | 0.8 | 0.9 | 16 | 0 | 0 | 2.0 |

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
| `/me/onboarding` | 404 | {"type":"/problems/not-found","title":"Not found","status":404,"code":"not_found","instance":"/api/v1/me/onboarding","requestId":"01MARN2TJ1 |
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
