# Backend read latency (in process)

- Run: 2026-12-27 04:06 IST, windows/amd64, Go go1.27.5, 12 CPUs, GOMAXPROCS 12.
- Data: the demo seed (apitest.SeedDemo); signed in as the demo administrator; planner statistics gathered after seeding: false.
- Method: one warm-up, then 40 sequential requests per endpoint through the full handler stack (httptest; no network, no browser).
- Go runtime at the end: 7 goroutines, heap in use 21.0 MB, 94 GC cycles.

**Summary:** 147 endpoints measured; median of their p95s 7.0 ms; 0 over the 75 ms target.

| Endpoint | p50 ms | p95 ms | p99 ms | max ms | bytes | 429s | other non-200 | statements per request |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/attendance/flags` | 50.2 | 71.9 | 72.8 | 111.5 | 678 | 0 | 0 | 24.0 |
| `/attendance/overtime` | 30.0 | 43.7 | 54.6 | 55.3 | 2156 | 0 | 0 | 29.0 |
| `/asset-summary` | 6.4 | 39.4 | 46.2 | 56.1 | 147 | 0 | 0 | 7.0 |
| `/pm/dashboard` | 28.3 | 38.2 | 42.2 | 50.8 | 5588 | 0 | 0 | 22.0 |
| `/asset-requests` | 15.3 | 37.0 | 37.6 | 42.2 | 2508 | 0 | 0 | 9.0 |
| `/reports/saved` | 22.1 | 29.7 | 30.1 | 34.2 | 3291 | 0 | 0 | 12.0 |
| `/integrations` | 10.2 | 27.1 | 27.3 | 29.2 | 1961 | 0 | 0 | 11.0 |
| `/resource-planner` | 15.3 | 26.9 | 28.1 | 29.7 | 6351 | 0 | 0 | 12.0 |
| `/payroll/tax-proofs` | 17.7 | 25.2 | 28.1 | 38.0 | 3344 | 0 | 0 | 15.0 |
| `/approvals/inbox` | 15.7 | 25.2 | 64.8 | 84.6 | 4513 | 0 | 0 | 8.0 |
| `/team/reimbursements` | 11.1 | 23.8 | 28.5 | 36.1 | 4546 | 0 | 0 | 11.0 |
| `/me/tax-statement` | 15.7 | 22.3 | 23.2 | 23.7 | 1118 | 0 | 0 | 18.0 |
| `/reports/access-review` | 18.4 | 22.2 | 22.6 | 25.3 | 6376 | 0 | 0 | 13.0 |
| `/appraisal-settings` | 5.3 | 21.4 | 21.8 | 47.8 | 239 | 0 | 0 | 7.0 |
| `/attendance/corrections` | 8.6 | 21.0 | 32.0 | 35.0 | 1172 | 0 | 0 | 8.0 |
| `/live-sessions` | 17.7 | 20.9 | 24.1 | 37.4 | 11253 | 0 | 0 | 7.0 |
| `/payroll/reports/tax-declarations` | 13.7 | 20.8 | 21.3 | 32.9 | 1291 | 0 | 0 | 12.0 |
| `/me/tax-declaration/estimate` | 16.6 | 20.7 | 25.2 | 30.3 | 366 | 0 | 0 | 16.0 |
| `/me/documents` | 13.6 | 20.6 | 22.9 | 25.2 | 1923 | 0 | 0 | 7.0 |
| `/policy-settings` | 11.9 | 18.8 | 22.2 | 30.6 | 8982 | 0 | 0 | 6.0 |
| `/me/attendance/days` | 12.1 | 18.7 | 19.0 | 19.1 | 9924 | 0 | 0 | 25.0 |
| `/master-lists` | 5.0 | 17.7 | 18.6 | 19.8 | 2633 | 0 | 0 | 8.0 |
| `/payroll/reimbursements` | 12.2 | 17.3 | 18.2 | 19.8 | 6966 | 0 | 0 | 10.0 |
| `/payroll/reports/gratuity` | 11.9 | 16.2 | 18.7 | 18.9 | 4347 | 0 | 0 | 12.0 |
| `/payroll/reports/salary-structure` | 11.3 | 16.1 | 18.2 | 18.2 | 6595 | 0 | 0 | 11.0 |
| `/me/gratuity` | 8.9 | 15.7 | 16.1 | 16.1 | 759 | 0 | 0 | 9.0 |
| `/me/google-identity` | 3.6 | 13.9 | 14.2 | 21.9 | 88 | 0 | 0 | 8.0 |
| `/payroll/statutory-rules` | 10.5 | 13.9 | 14.0 | 14.4 | 22877 | 0 | 0 | 11.0 |
| `/payroll/settlements` | 12.2 | 13.8 | 13.9 | 16.6 | 1382 | 0 | 0 | 9.0 |
| `/announcements` | 5.6 | 13.5 | 14.1 | 15.9 | 788 | 0 | 0 | 6.0 |
| `/payroll/employees` | 6.6 | 13.2 | 15.4 | 33.9 | 6047 | 0 | 0 | 9.0 |
| `/payroll/loans` | 10.6 | 13.1 | 13.7 | 13.7 | 2295 | 0 | 0 | 10.0 |
| `/assets` | 10.2 | 13.1 | 13.8 | 14.2 | 4509 | 0 | 0 | 7.0 |
| `/grades` | 6.8 | 13.0 | 17.2 | 19.1 | 1890 | 0 | 0 | 9.0 |
| `/staffing-requests` | 4.7 | 12.8 | 17.0 | 35.8 | 12 | 0 | 0 | 8.0 |
| `/leave/year-closings` | 3.5 | 12.3 | 16.3 | 28.7 | 12 | 0 | 0 | 7.0 |
| `/claim-settings` | 5.0 | 11.9 | 13.0 | 19.4 | 196 | 0 | 0 | 9.0 |
| `/team/appraisals` | 4.4 | 11.9 | 13.0 | 14.0 | 12 | 0 | 0 | 7.0 |
| `/me/tickets` | 4.6 | 11.8 | 13.4 | 29.0 | 3808 | 0 | 0 | 8.0 |
| `/payroll/tax-declarations` | 8.6 | 11.7 | 11.8 | 14.7 | 3116 | 0 | 0 | 11.0 |
| `/me/reimbursements` | 9.7 | 11.5 | 11.6 | 15.6 | 6237 | 0 | 0 | 18.0 |
| `/me/tax-proofs` | 9.5 | 11.5 | 11.7 | 13.2 | 3556 | 0 | 0 | 14.0 |
| `/me/appraisals` | 5.8 | 10.9 | 11.2 | 11.9 | 1137 | 0 | 0 | 8.0 |
| `/me/assets` | 5.4 | 10.6 | 25.8 | 41.0 | 711 | 0 | 0 | 8.0 |
| `/projects` | 8.6 | 10.5 | 11.0 | 11.1 | 1654 | 0 | 0 | 7.0 |
| `/assignments` | 7.6 | 10.3 | 10.4 | 12.7 | 4646 | 0 | 0 | 7.0 |
| `/me/profile` | 5.9 | 10.2 | 11.8 | 20.9 | 1398 | 0 | 0 | 7.0 |
| `/hr/appraisal-cycles` | 9.4 | 10.2 | 11.0 | 11.1 | 507 | 0 | 0 | 8.0 |
| `/policies` | 8.1 | 9.9 | 10.1 | 13.5 | 2657 | 0 | 0 | 8.0 |
| `/attendance/today` | 4.2 | 9.8 | 11.7 | 30.7 | 105 | 0 | 0 | 11.0 |
| `/me/salary` | 6.6 | 9.5 | 9.9 | 16.8 | 778 | 0 | 0 | 8.0 |
| `/leave/requests` | 5.1 | 9.4 | 9.5 | 9.8 | 3710 | 0 | 0 | 8.0 |
| `/retention-settings` | 7.4 | 9.4 | 9.9 | 11.0 | 7333 | 0 | 0 | 11.0 |
| `/me/comp-off` | 5.7 | 9.1 | 15.9 | 19.6 | 101 | 0 | 0 | 11.0 |
| `/me/leave/encashments` | 7.0 | 9.1 | 9.7 | 9.7 | 72 | 0 | 0 | 12.0 |
| `/attendance/team/overtime` | 5.2 | 9.0 | 9.2 | 11.0 | 56 | 0 | 0 | 9.0 |
| `/asset-due-dates` | 7.1 | 8.7 | 8.8 | 10.0 | 2123 | 0 | 0 | 8.0 |
| `/organization/legal-details` | 6.9 | 8.5 | 9.0 | 9.4 | 1564 | 0 | 0 | 11.0 |
| `/accessories` | 7.3 | 8.4 | 8.6 | 9.2 | 751 | 0 | 0 | 8.0 |
| `/organization/ip-allowlist` | 5.8 | 8.4 | 8.6 | 10.1 | 172 | 0 | 0 | 7.0 |
| `/me/leave/balances` | 5.9 | 8.3 | 8.5 | 10.1 | 878 | 0 | 0 | 10.0 |
| `/payroll/salary-structures` | 6.6 | 8.2 | 9.3 | 9.4 | 1195 | 0 | 0 | 9.0 |
| `/timesheets` | 5.4 | 8.0 | 8.3 | 8.7 | 1690 | 0 | 0 | 7.0 |
| `/me/project-hours` | 5.5 | 7.9 | 9.2 | 10.8 | 644 | 0 | 0 | 8.0 |
| `/me/maternity-benefits` | 3.2 | 7.9 | 11.3 | 14.9 | 260 | 0 | 0 | 8.0 |
| `/me/tax-declaration` | 6.7 | 7.8 | 8.1 | 8.1 | 1300 | 0 | 0 | 12.0 |
| `/branches` | 5.8 | 7.8 | 7.9 | 8.1 | 1270 | 0 | 0 | 8.0 |
| `/clients` | 5.9 | 7.7 | 7.9 | 8.1 | 1187 | 0 | 0 | 7.0 |
| `/me/leave/requests` | 4.4 | 7.5 | 7.5 | 11.6 | 1510 | 0 | 0 | 8.0 |
| `/payroll/settings` | 5.3 | 7.4 | 7.8 | 8.5 | 666 | 0 | 0 | 8.0 |
| `/leave-types` | 3.2 | 7.3 | 7.9 | 8.0 | 1498 | 0 | 0 | 6.0 |
| `/aadhaar-settings` | 5.4 | 7.3 | 7.3 | 8.8 | 814 | 0 | 0 | 8.0 |
| `/users` | 5.8 | 7.1 | 7.4 | 7.4 | 2462 | 0 | 0 | 8.0 |
| `/me/aadhaar` | 5.0 | 7.0 | 7.0 | 7.5 | 958 | 0 | 0 | 8.0 |
| `/payroll/runs` | 5.8 | 6.9 | 7.2 | 7.7 | 2247 | 0 | 0 | 7.0 |
| `/team/assets` | 5.5 | 6.9 | 7.4 | 7.9 | 12 | 0 | 0 | 6.0 |
| `/employees` | 5.0 | 6.8 | 7.6 | 7.8 | 11663 | 0 | 0 | 8.0 |
| `/me/attendance/corrections` | 4.5 | 6.8 | 8.1 | 8.4 | 599 | 0 | 0 | 7.0 |
| `/audit-events` | 5.4 | 6.6 | 6.7 | 6.8 | 10769 | 0 | 0 | 8.0 |
| `/accessory-settings` | 6.0 | 6.6 | 6.7 | 6.9 | 464 | 0 | 0 | 8.0 |
| `/leave/work-from-home` | 4.7 | 6.5 | 6.6 | 6.7 | 959 | 0 | 0 | 7.0 |
| `/team/policies` | 4.8 | 6.5 | 6.7 | 7.5 | 12 | 0 | 0 | 6.0 |
| `/notification-settings` | 5.5 | 6.3 | 6.4 | 6.6 | 57770 | 0 | 0 | 10.0 |
| `/me/travel-documents` | 4.5 | 6.3 | 6.5 | 7.2 | 150 | 0 | 0 | 9.0 |
| `/me/skills` | 4.3 | 6.2 | 6.3 | 6.8 | 156 | 0 | 0 | 10.0 |
| `/me/payslips` | 3.6 | 6.1 | 8.9 | 11.0 | 632 | 0 | 0 | 7.0 |
| `/me/loans` | 4.8 | 6.1 | 7.3 | 7.4 | 582 | 0 | 0 | 11.0 |
| `/holiday-calendars` | 4.8 | 6.1 | 6.1 | 6.8 | 1980 | 0 | 0 | 8.0 |
| `/me/accessories` | 3.6 | 5.9 | 6.1 | 7.5 | 12 | 0 | 0 | 7.0 |
| `/approval-settings` | 4.3 | 5.9 | 6.2 | 6.4 | 244 | 0 | 0 | 7.0 |
| `/payroll/grade-bands` | 4.6 | 5.8 | 5.9 | 6.2 | 1163 | 0 | 0 | 8.0 |
| `/auth/session` | 4.9 | 5.8 | 6.8 | 7.7 | 3314 | 0 | 0 | 9.0 |
| `/roles` | 4.2 | 5.7 | 6.4 | 30.1 | 18092 | 0 | 0 | 7.0 |
| `/me/work-from-home` | 3.9 | 5.7 | 5.8 | 6.3 | 27 | 0 | 0 | 8.0 |
| `/timesheet-settings` | 4.3 | 5.7 | 5.7 | 6.8 | 358 | 0 | 0 | 7.0 |
| `/hr/erasure-requests` | 4.9 | 5.7 | 6.2 | 6.2 | 4119 | 0 | 0 | 8.0 |
| `/me/timesheets` | 4.5 | 5.6 | 5.9 | 6.0 | 674 | 0 | 0 | 7.0 |
| `/account-action-requests` | 4.5 | 5.5 | 6.0 | 6.1 | 12 | 0 | 0 | 7.0 |
| `/leave/encashments` | 4.3 | 5.5 | 5.9 | 6.7 | 24 | 0 | 0 | 8.0 |
| `/payroll/statutory-output-settings` | 4.4 | 5.4 | 5.4 | 5.8 | 5594 | 0 | 0 | 8.0 |
| `/me/family` | 4.2 | 5.4 | 5.5 | 9.9 | 484 | 0 | 0 | 13.0 |
| `/loan-settings` | 4.5 | 5.4 | 5.4 | 5.6 | 379 | 0 | 0 | 8.0 |
| `/legal-texts` | 3.8 | 5.3 | 5.4 | 6.6 | 200 | 0 | 0 | 6.0 |
| `/team/members` | 4.5 | 5.3 | 5.4 | 5.8 | 12 | 0 | 0 | 6.0 |
| `/role-grant-requests` | 3.7 | 5.3 | 5.5 | 5.7 | 640 | 0 | 0 | 7.0 |
| `/email-sending` | 4.0 | 5.3 | 5.5 | 5.5 | 427 | 0 | 0 | 8.0 |
| `/role-change-requests` | 3.3 | 5.3 | 6.3 | 6.7 | 12 | 0 | 0 | 7.0 |
| `/me/attendance/today` | 4.4 | 5.2 | 5.4 | 7.3 | 79 | 0 | 0 | 9.0 |
| `/audit-events/summary` | 4.3 | 5.1 | 5.4 | 6.5 | 63 | 0 | 0 | 7.0 |
| `/leave/policy` | 4.4 | 5.0 | 5.1 | 5.3 | 740 | 0 | 0 | 9.0 |
| `/permissions` | 4.2 | 5.0 | 5.2 | 5.4 | 8008 | 0 | 0 | 7.0 |
| `/me/asset-requests` | 4.1 | 5.0 | 5.4 | 6.1 | 437 | 0 | 0 | 7.0 |
| `/attendance/devices` | 4.1 | 5.0 | 5.2 | 5.8 | 35 | 0 | 0 | 8.0 |
| `/project-settings` | 4.5 | 5.0 | 5.0 | 6.4 | 220 | 0 | 0 | 7.0 |
| `/payroll/components` | 4.1 | 5.0 | 5.0 | 5.2 | 470 | 0 | 0 | 8.0 |
| `/me/education` | 4.1 | 4.9 | 5.8 | 6.0 | 169 | 0 | 0 | 9.0 |
| `/resource-planner/settings` | 4.2 | 4.9 | 5.0 | 5.1 | 183 | 0 | 0 | 8.0 |
| `/attendance/team` | 4.1 | 4.8 | 5.0 | 5.9 | 30 | 0 | 0 | 8.0 |
| `/leave/settings` | 3.3 | 4.8 | 5.4 | 5.4 | 57 | 0 | 0 | 7.0 |
| `/attendance-settings` | 4.3 | 4.8 | 4.9 | 5.0 | 1861 | 0 | 0 | 8.0 |
| `/departments` | 4.1 | 4.7 | 4.8 | 4.8 | 1336 | 0 | 0 | 7.0 |
| `/helpdesk/settings` | 3.8 | 4.7 | 4.9 | 7.1 | 198 | 0 | 0 | 7.0 |
| `/me/assignments` | 3.6 | 4.7 | 5.0 | 5.0 | 556 | 0 | 0 | 6.0 |
| `/licences` | 3.9 | 4.7 | 4.7 | 4.7 | 29 | 0 | 0 | 8.0 |
| `/me/notifications` | 3.8 | 4.6 | 4.9 | 5.9 | 7918 | 0 | 0 | 6.0 |
| `/me/exit` | 3.6 | 4.4 | 4.4 | 4.5 | 361 | 0 | 0 | 9.0 |
| `/shifts` | 3.7 | 4.3 | 4.4 | 4.6 | 1826 | 0 | 0 | 8.0 |
| `/me/approval-delegates` | 3.9 | 4.3 | 4.4 | 5.4 | 89 | 0 | 0 | 7.0 |
| `/employee-record-settings` | 3.5 | 4.3 | 4.4 | 4.6 | 226 | 0 | 0 | 8.0 |
| `/organization/settings` | 3.5 | 4.2 | 4.3 | 4.3 | 386 | 0 | 0 | 7.0 |
| `/me/licences` | 3.2 | 4.1 | 4.2 | 4.3 | 12 | 0 | 0 | 7.0 |
| `/me/trusted-devices` | 2.9 | 4.1 | 4.5 | 5.0 | 12 | 0 | 0 | 6.0 |
| `/organization/plan` | 3.1 | 4.1 | 5.5 | 5.9 | 87 | 0 | 0 | 7.0 |
| `/change-requests` | 2.9 | 4.0 | 4.4 | 4.5 | 12 | 0 | 0 | 7.0 |
| `/me/notification-preferences` | 3.2 | 4.0 | 4.1 | 4.1 | 11280 | 0 | 0 | 7.0 |
| `/me/team-away` | 2.8 | 3.9 | 4.0 | 4.2 | 53 | 0 | 0 | 6.0 |
| `/designations` | 3.2 | 3.9 | 4.0 | 6.8 | 1588 | 0 | 0 | 7.0 |
| `/pm/staffing-requests` | 2.8 | 3.7 | 4.0 | 4.7 | 12 | 0 | 0 | 7.0 |
| `/attendance/geofences` | 3.0 | 3.7 | 3.8 | 4.0 | 597 | 0 | 0 | 7.0 |
| `/me/bank-accounts` | 3.1 | 3.7 | 4.2 | 4.4 | 258 | 0 | 0 | 6.0 |
| `/organization/employee-ids` | 2.9 | 3.5 | 3.7 | 3.9 | 55 | 0 | 0 | 6.0 |
| `/me/approval-delegations` | 2.9 | 3.3 | 3.3 | 3.7 | 438 | 0 | 0 | 7.0 |
| `/payroll/claim-types` | 2.5 | 3.2 | 3.3 | 3.3 | 4143 | 0 | 0 | 8.0 |
| `/me/notifications/unread-count` | 2.7 | 3.2 | 3.3 | 3.4 | 98 | 0 | 0 | 6.0 |
| `/me/change-requests` | 2.5 | 3.2 | 3.3 | 3.4 | 12 | 0 | 0 | 6.0 |
| `/me/sessions` | 2.4 | 3.1 | 3.2 | 3.2 | 1570 | 0 | 0 | 6.0 |
| `/auth/sign-in-methods` | 1.1 | 1.8 | 2.0 | 2.0 | 16 | 0 | 0 | 2.0 |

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
| `/me/exit/settlement` | 404 | {"type":"/problems/not-found","title":"Not found","status":404,"code":"not_found","instance":"/api/v1/me/exit/settlement","requestId":"01MAT |
| `/me/gratuity/estimate` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/gr |
| `/me/holidays` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/ho |
| `/me/leave/day-count` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/le |
| `/me/loans/quote` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/lo |
| `/me/onboarding` | 404 | {"type":"/problems/not-found","title":"Not found","status":404,"code":"not_found","instance":"/api/v1/me/onboarding","requestId":"01MAT7ZBX2 |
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
