# Backend read latency (in process)

- Run: 2026-12-26 05:38 IST, windows/amd64, Go go1.27.5, 12 CPUs, GOMAXPROCS 12.
- Data: the demo seed (apitest.SeedDemo); signed in as the demo administrator; planner statistics gathered after seeding: false.
- Method: one warm-up, then 40 sequential requests per endpoint through the full handler stack (httptest; no network, no browser).
- Go runtime at the end: 7 goroutines, heap in use 17.7 MB, 93 GC cycles.

**Summary:** 147 endpoints measured; median of their p95s 6.0 ms; 1 over the 75 ms target.

| Endpoint | p50 ms | p95 ms | p99 ms | max ms | bytes | 429s | other non-200 | statements per request |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/attendance/flags` | 141.6 | 209.7 | 213.3 | 246.9 | 678 | 0 | 0 | 24.0 |
| `/attendance/overtime` | 51.4 | 74.0 | 81.3 | 109.4 | 2156 | 0 | 0 | 29.0 |
| `/pm/dashboard` | 23.5 | 34.1 | 35.1 | 36.8 | 5588 | 0 | 0 | 22.0 |
| `/live-sessions` | 18.1 | 34.0 | 40.7 | 43.9 | 11253 | 0 | 0 | 7.0 |
| `/me/attendance/days` | 12.7 | 29.5 | 30.1 | 34.5 | 9824 | 0 | 0 | 21.0 |
| `/reports/saved` | 18.9 | 29.3 | 31.7 | 34.2 | 3285 | 0 | 0 | 12.0 |
| `/payroll/tax-proofs` | 14.7 | 24.3 | 26.2 | 26.8 | 3346 | 0 | 0 | 15.0 |
| `/me/documents` | 11.1 | 24.2 | 27.4 | 35.1 | 1922 | 0 | 0 | 7.0 |
| `/approvals/inbox` | 10.9 | 23.0 | 24.2 | 30.1 | 4513 | 0 | 0 | 8.0 |
| `/me/tax-statement` | 16.3 | 20.8 | 20.9 | 43.0 | 1118 | 0 | 0 | 18.0 |
| `/me/tax-declaration` | 7.0 | 20.7 | 22.5 | 24.4 | 1298 | 0 | 0 | 12.0 |
| `/organization/ip-allowlist` | 8.7 | 19.9 | 30.6 | 42.7 | 171 | 0 | 0 | 7.0 |
| `/assignments` | 6.8 | 18.5 | 19.7 | 36.3 | 4646 | 0 | 0 | 7.0 |
| `/payroll/settlements` | 10.7 | 17.4 | 19.6 | 21.0 | 1382 | 0 | 0 | 9.0 |
| `/payroll/reimbursements` | 12.2 | 17.2 | 17.4 | 18.6 | 6964 | 0 | 0 | 10.0 |
| `/me/tax-declaration/estimate` | 14.0 | 17.1 | 17.4 | 17.5 | 366 | 0 | 0 | 16.0 |
| `/me/appraisals` | 6.7 | 16.6 | 22.6 | 45.5 | 1136 | 0 | 0 | 8.0 |
| `/payroll/reports/salary-structure` | 9.4 | 16.3 | 21.3 | 50.6 | 6595 | 0 | 0 | 11.0 |
| `/asset-requests` | 9.5 | 15.8 | 16.9 | 16.9 | 2133 | 0 | 0 | 8.0 |
| `/me/gratuity` | 7.6 | 14.3 | 14.4 | 14.7 | 759 | 0 | 0 | 9.0 |
| `/attendance/team/overtime` | 5.6 | 14.2 | 24.7 | 30.3 | 56 | 0 | 0 | 9.0 |
| `/payroll/reports/tax-declarations` | 12.1 | 14.0 | 15.9 | 16.1 | 1290 | 0 | 0 | 12.0 |
| `/me/leave/balances` | 6.1 | 13.7 | 14.7 | 15.6 | 878 | 0 | 0 | 10.0 |
| `/policy-settings` | 9.2 | 13.2 | 13.3 | 13.8 | 8971 | 0 | 0 | 6.0 |
| `/resource-planner` | 10.6 | 13.1 | 13.2 | 26.2 | 6351 | 0 | 0 | 12.0 |
| `/payroll/reports/gratuity` | 11.1 | 12.9 | 14.1 | 14.2 | 4347 | 0 | 0 | 12.0 |
| `/policies` | 6.2 | 12.5 | 12.6 | 14.4 | 2659 | 0 | 0 | 8.0 |
| `/payroll/loans` | 9.8 | 12.4 | 32.1 | 33.8 | 2295 | 0 | 0 | 10.0 |
| `/leave/requests` | 5.3 | 11.9 | 12.0 | 12.0 | 3710 | 0 | 0 | 8.0 |
| `/me/reimbursements` | 9.4 | 11.8 | 12.9 | 13.1 | 6237 | 0 | 0 | 18.0 |
| `/change-requests` | 3.0 | 11.5 | 13.9 | 14.0 | 12 | 0 | 0 | 7.0 |
| `/aadhaar-settings` | 4.4 | 11.0 | 12.8 | 27.5 | 814 | 0 | 0 | 8.0 |
| `/hr/appraisal-cycles` | 7.8 | 10.9 | 11.2 | 11.8 | 506 | 0 | 0 | 8.0 |
| `/licences` | 3.2 | 10.9 | 15.9 | 27.8 | 29 | 0 | 0 | 8.0 |
| `/grades` | 6.5 | 10.2 | 17.1 | 17.8 | 1890 | 0 | 0 | 9.0 |
| `/me/tax-proofs` | 8.2 | 10.0 | 10.2 | 10.2 | 3556 | 0 | 0 | 14.0 |
| `/reports/access-review` | 8.3 | 10.0 | 10.1 | 11.0 | 6376 | 0 | 0 | 13.0 |
| `/me/leave/encashments` | 6.6 | 9.3 | 10.0 | 10.3 | 72 | 0 | 0 | 12.0 |
| `/me/payslips` | 3.6 | 9.0 | 10.4 | 11.7 | 632 | 0 | 0 | 7.0 |
| `/payroll/statutory-rules` | 7.1 | 8.8 | 9.1 | 10.3 | 22877 | 0 | 0 | 11.0 |
| `/integrations` | 6.8 | 8.7 | 9.1 | 10.4 | 1961 | 0 | 0 | 11.0 |
| `/payroll/employees` | 7.0 | 8.6 | 8.8 | 9.9 | 6047 | 0 | 0 | 9.0 |
| `/assets` | 7.1 | 8.4 | 8.5 | 9.6 | 4501 | 0 | 0 | 7.0 |
| `/resource-planner/settings` | 5.2 | 8.2 | 10.1 | 10.8 | 183 | 0 | 0 | 8.0 |
| `/organization/legal-details` | 6.1 | 8.1 | 8.2 | 8.9 | 1564 | 0 | 0 | 11.0 |
| `/asset-due-dates` | 6.0 | 8.1 | 8.1 | 8.9 | 2119 | 0 | 0 | 8.0 |
| `/team/reimbursements` | 6.9 | 8.1 | 8.1 | 8.5 | 4544 | 0 | 0 | 11.0 |
| `/payroll/tax-declarations` | 6.7 | 8.0 | 8.2 | 9.0 | 3115 | 0 | 0 | 11.0 |
| `/leave-types` | 3.8 | 7.9 | 11.5 | 29.2 | 1498 | 0 | 0 | 6.0 |
| `/attendance/corrections` | 5.2 | 7.6 | 8.4 | 9.5 | 1162 | 0 | 0 | 7.0 |
| `/me/loans` | 5.8 | 7.6 | 7.6 | 7.8 | 582 | 0 | 0 | 11.0 |
| `/projects` | 4.8 | 7.6 | 8.1 | 9.3 | 1654 | 0 | 0 | 7.0 |
| `/payroll/salary-structures` | 5.7 | 7.6 | 8.0 | 10.8 | 1195 | 0 | 0 | 9.0 |
| `/retention-settings` | 5.1 | 7.6 | 7.8 | 8.6 | 7333 | 0 | 0 | 11.0 |
| `/accessory-settings` | 5.0 | 7.3 | 7.5 | 7.7 | 464 | 0 | 0 | 8.0 |
| `/audit-events` | 5.4 | 6.9 | 7.0 | 8.8 | 10768 | 0 | 0 | 8.0 |
| `/attendance/today` | 4.9 | 6.9 | 7.0 | 7.3 | 63 | 0 | 0 | 10.0 |
| `/me/salary` | 5.4 | 6.8 | 7.0 | 8.4 | 778 | 0 | 0 | 8.0 |
| `/me/profile` | 3.6 | 6.8 | 6.8 | 12.1 | 1398 | 0 | 0 | 7.0 |
| `/me/leave/requests` | 3.3 | 6.7 | 6.8 | 8.1 | 1510 | 0 | 0 | 8.0 |
| `/me/timesheets` | 3.5 | 6.7 | 7.0 | 7.0 | 673 | 0 | 0 | 7.0 |
| `/accessories` | 5.1 | 6.6 | 6.7 | 6.8 | 751 | 0 | 0 | 8.0 |
| `/me/project-hours` | 4.6 | 6.5 | 6.6 | 6.8 | 603 | 0 | 0 | 8.0 |
| `/employees` | 4.6 | 6.5 | 7.2 | 7.3 | 11663 | 0 | 0 | 8.0 |
| `/me/family` | 5.4 | 6.5 | 6.8 | 9.4 | 484 | 0 | 0 | 13.0 |
| `/auth/session` | 5.2 | 6.4 | 6.6 | 7.6 | 3314 | 0 | 0 | 9.0 |
| `/clients` | 5.3 | 6.4 | 6.6 | 6.6 | 1187 | 0 | 0 | 7.0 |
| `/me/attendance/today` | 5.1 | 6.2 | 7.8 | 8.1 | 79 | 0 | 0 | 9.0 |
| `/asset-summary` | 4.5 | 6.2 | 6.2 | 6.9 | 147 | 0 | 0 | 7.0 |
| `/me/tickets` | 4.6 | 6.1 | 6.2 | 6.2 | 3810 | 0 | 0 | 8.0 |
| `/branches` | 4.9 | 6.1 | 6.1 | 6.2 | 1270 | 0 | 0 | 8.0 |
| `/team/appraisals` | 1.8 | 6.0 | 6.6 | 7.8 | 12 | 0 | 0 | 7.0 |
| `/me/education` | 4.7 | 6.0 | 6.3 | 6.5 | 169 | 0 | 0 | 9.0 |
| `/claim-settings` | 4.3 | 6.0 | 6.1 | 6.3 | 196 | 0 | 0 | 9.0 |
| `/me/approval-delegates` | 4.4 | 5.9 | 6.1 | 6.4 | 89 | 0 | 0 | 7.0 |
| `/payroll/components` | 4.5 | 5.8 | 5.9 | 6.7 | 470 | 0 | 0 | 8.0 |
| `/audit-events/summary` | 5.0 | 5.8 | 5.8 | 6.2 | 63 | 0 | 0 | 7.0 |
| `/leave/work-from-home` | 3.8 | 5.8 | 5.9 | 6.1 | 959 | 0 | 0 | 7.0 |
| `/attendance-settings` | 4.1 | 5.7 | 5.7 | 6.0 | 1861 | 0 | 0 | 8.0 |
| `/hr/erasure-requests` | 5.0 | 5.5 | 5.7 | 5.8 | 4119 | 0 | 0 | 8.0 |
| `/me/skills` | 4.2 | 5.5 | 5.7 | 6.1 | 156 | 0 | 0 | 10.0 |
| `/me/travel-documents` | 4.3 | 5.5 | 5.6 | 6.0 | 150 | 0 | 0 | 9.0 |
| `/pm/staffing-requests` | 2.9 | 5.5 | 6.3 | 8.6 | 12 | 0 | 0 | 7.0 |
| `/account-action-requests` | 4.2 | 5.4 | 5.6 | 5.8 | 12 | 0 | 0 | 7.0 |
| `/me/comp-off` | 3.7 | 5.4 | 5.5 | 5.6 | 101 | 0 | 0 | 11.0 |
| `/me/attendance/corrections` | 3.3 | 5.4 | 5.5 | 5.7 | 599 | 0 | 0 | 7.0 |
| `/departments` | 4.3 | 5.4 | 5.8 | 7.2 | 1336 | 0 | 0 | 7.0 |
| `/attendance/geofences` | 4.0 | 5.4 | 6.1 | 19.6 | 597 | 0 | 0 | 7.0 |
| `/master-lists` | 4.1 | 5.4 | 5.5 | 5.5 | 2633 | 0 | 0 | 8.0 |
| `/holiday-calendars` | 4.0 | 5.3 | 5.7 | 5.7 | 1980 | 0 | 0 | 8.0 |
| `/leave/encashments` | 4.1 | 5.3 | 5.5 | 5.6 | 24 | 0 | 0 | 8.0 |
| `/users` | 3.3 | 5.3 | 6.1 | 10.4 | 2462 | 0 | 0 | 8.0 |
| `/roles` | 3.0 | 5.2 | 5.2 | 5.8 | 17917 | 0 | 0 | 7.0 |
| `/payroll/settings` | 4.6 | 5.2 | 5.2 | 5.9 | 666 | 0 | 0 | 8.0 |
| `/me/assets` | 3.7 | 5.1 | 5.3 | 5.4 | 710 | 0 | 0 | 8.0 |
| `/me/asset-requests` | 4.0 | 5.1 | 5.2 | 5.4 | 436 | 0 | 0 | 7.0 |
| `/helpdesk/settings` | 3.5 | 5.0 | 5.1 | 5.7 | 198 | 0 | 0 | 7.0 |
| `/payroll/runs` | 4.3 | 5.0 | 5.1 | 7.2 | 2246 | 0 | 0 | 7.0 |
| `/me/exit` | 3.9 | 4.9 | 5.0 | 5.6 | 361 | 0 | 0 | 9.0 |
| `/leave/policy` | 3.9 | 4.9 | 5.3 | 5.5 | 740 | 0 | 0 | 9.0 |
| `/loan-settings` | 4.2 | 4.9 | 5.0 | 5.5 | 379 | 0 | 0 | 8.0 |
| `/me/google-identity` | 3.3 | 4.9 | 5.0 | 5.9 | 88 | 0 | 0 | 8.0 |
| `/notification-settings` | 3.8 | 4.8 | 5.2 | 7.2 | 57770 | 0 | 0 | 10.0 |
| `/email-sending` | 4.0 | 4.7 | 5.0 | 5.1 | 427 | 0 | 0 | 8.0 |
| `/me/bank-accounts` | 3.6 | 4.7 | 4.9 | 5.2 | 258 | 0 | 0 | 6.0 |
| `/me/licences` | 2.9 | 4.5 | 4.8 | 7.3 | 12 | 0 | 0 | 7.0 |
| `/me/accessories` | 3.3 | 4.5 | 4.6 | 5.6 | 12 | 0 | 0 | 7.0 |
| `/payroll/claim-types` | 3.8 | 4.5 | 4.5 | 5.2 | 4143 | 0 | 0 | 8.0 |
| `/me/aadhaar` | 3.6 | 4.5 | 6.0 | 29.0 | 958 | 0 | 0 | 8.0 |
| `/announcements` | 3.7 | 4.3 | 4.9 | 5.2 | 788 | 0 | 0 | 6.0 |
| `/role-grant-requests` | 2.7 | 4.3 | 4.3 | 4.6 | 640 | 0 | 0 | 7.0 |
| `/me/team-away` | 2.6 | 4.3 | 4.3 | 4.6 | 53 | 0 | 0 | 6.0 |
| `/payroll/statutory-output-settings` | 3.0 | 4.2 | 4.3 | 6.1 | 5594 | 0 | 0 | 8.0 |
| `/designations` | 3.3 | 4.2 | 4.3 | 4.6 | 1588 | 0 | 0 | 7.0 |
| `/attendance/devices` | 3.7 | 4.2 | 4.2 | 4.6 | 35 | 0 | 0 | 8.0 |
| `/me/notifications` | 3.4 | 4.2 | 4.3 | 4.6 | 7915 | 0 | 0 | 6.0 |
| `/organization/plan` | 3.3 | 4.1 | 4.1 | 4.3 | 87 | 0 | 0 | 7.0 |
| `/me/maternity-benefits` | 3.1 | 4.1 | 4.2 | 4.5 | 260 | 0 | 0 | 8.0 |
| `/staffing-requests` | 2.5 | 4.1 | 4.3 | 6.2 | 12 | 0 | 0 | 8.0 |
| `/employee-record-settings` | 3.4 | 4.1 | 4.2 | 6.2 | 226 | 0 | 0 | 8.0 |
| `/me/approval-delegations` | 3.4 | 4.0 | 4.4 | 4.5 | 438 | 0 | 0 | 7.0 |
| `/organization/settings` | 3.3 | 4.0 | 4.0 | 4.2 | 386 | 0 | 0 | 7.0 |
| `/payroll/grade-bands` | 3.3 | 3.9 | 4.1 | 4.6 | 1163 | 0 | 0 | 8.0 |
| `/leave/settings` | 3.0 | 3.9 | 4.1 | 4.9 | 57 | 0 | 0 | 7.0 |
| `/project-settings` | 3.3 | 3.9 | 4.0 | 4.1 | 220 | 0 | 0 | 7.0 |
| `/permissions` | 3.5 | 3.8 | 3.9 | 3.9 | 7246 | 0 | 0 | 7.0 |
| `/me/work-from-home` | 2.7 | 3.8 | 4.0 | 4.2 | 27 | 0 | 0 | 8.0 |
| `/team/assets` | 2.1 | 3.8 | 4.0 | 4.0 | 12 | 0 | 0 | 6.0 |
| `/approval-settings` | 3.0 | 3.7 | 3.9 | 4.2 | 244 | 0 | 0 | 7.0 |
| `/me/assignments` | 2.5 | 3.6 | 3.9 | 4.1 | 556 | 0 | 0 | 6.0 |
| `/appraisal-settings` | 3.0 | 3.6 | 3.8 | 3.9 | 239 | 0 | 0 | 7.0 |
| `/me/notification-preferences` | 2.9 | 3.6 | 3.7 | 3.8 | 11280 | 0 | 0 | 7.0 |
| `/leave/year-closings` | 2.8 | 3.6 | 3.7 | 3.7 | 12 | 0 | 0 | 7.0 |
| `/me/change-requests` | 2.6 | 3.5 | 3.6 | 3.6 | 12 | 0 | 0 | 6.0 |
| `/attendance/team` | 3.0 | 3.5 | 3.6 | 3.7 | 30 | 0 | 0 | 7.0 |
| `/legal-texts` | 2.9 | 3.3 | 3.4 | 4.2 | 200 | 0 | 0 | 6.0 |
| `/timesheets` | 2.3 | 3.1 | 3.2 | 4.8 | 1686 | 0 | 0 | 7.0 |
| `/me/sessions` | 2.6 | 3.1 | 3.4 | 3.4 | 1570 | 0 | 0 | 6.0 |
| `/team/policies` | 2.5 | 3.0 | 3.2 | 3.5 | 12 | 0 | 0 | 6.0 |
| `/organization/employee-ids` | 2.1 | 3.0 | 3.2 | 3.2 | 55 | 0 | 0 | 6.0 |
| `/role-change-requests` | 1.9 | 2.9 | 3.1 | 3.1 | 12 | 0 | 0 | 7.0 |
| `/team/members` | 2.0 | 2.9 | 2.9 | 4.6 | 12 | 0 | 0 | 6.0 |
| `/shifts` | 1.9 | 2.9 | 3.0 | 3.4 | 1826 | 0 | 0 | 8.0 |
| `/me/notifications/unread-count` | 2.2 | 2.8 | 2.8 | 3.6 | 98 | 0 | 0 | 6.0 |
| `/me/trusted-devices` | 2.3 | 2.7 | 2.9 | 2.9 | 12 | 0 | 0 | 6.0 |
| `/timesheet-settings` | 1.6 | 2.2 | 2.5 | 5.8 | 358 | 0 | 0 | 7.0 |
| `/auth/sign-in-methods` | 1.1 | 1.6 | 1.6 | 1.7 | 16 | 0 | 0 | 2.0 |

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
| `/me/onboarding` | 404 | {"type":"/problems/not-found","title":"Not found","status":404,"code":"not_found","instance":"/api/v1/me/onboarding","requestId":"01MAQTTNZ4 |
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
