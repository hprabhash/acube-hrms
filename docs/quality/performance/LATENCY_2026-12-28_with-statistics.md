# Backend read latency (in process)

- Run: 2026-12-28 03:57 IST, windows/amd64, Go go1.27.5, 12 CPUs, GOMAXPROCS 12.
- Data: the demo seed (apitest.SeedDemo); signed in as the demo administrator; planner statistics gathered after seeding: true.
- Method: one warm-up, then 40 sequential requests per endpoint through the full handler stack (httptest; no network, no browser).
- Go runtime at the end: 7 goroutines, heap in use 18.7 MB, 116 GC cycles.

**Summary:** 159 endpoints measured; median of their p95s 3.3 ms; 0 over the 75 ms target.

| Endpoint | p50 ms | p95 ms | p99 ms | max ms | bytes | 429s | other non-200 | statements per request |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/attendance/flags` | 46.9 | 51.8 | 52.1 | 62.5 | 678 | 0 | 0 | 25.0 |
| `/pm/dashboard` | 25.1 | 30.1 | 32.5 | 33.9 | 5586 | 0 | 0 | 22.0 |
| `/attendance/overtime` | 21.3 | 25.8 | 25.9 | 27.7 | 2156 | 0 | 0 | 30.0 |
| `/reports/saved` | 13.8 | 15.9 | 16.1 | 17.9 | 3291 | 0 | 0 | 12.0 |
| `/asset-requests` | 11.5 | 14.1 | 14.8 | 15.1 | 2987 | 0 | 0 | 11.0 |
| `/assignments` | 5.5 | 13.5 | 13.8 | 14.2 | 4646 | 0 | 0 | 7.0 |
| `/users` | 4.2 | 11.9 | 12.0 | 12.1 | 2462 | 0 | 0 | 8.0 |
| `/payroll/settings/payslip-template/sample` | 8.1 | 11.8 | 12.0 | 13.1 | 69102 | 0 | 0 | 9.0 |
| `/me/tax-statement` | 8.6 | 11.6 | 12.2 | 13.1 | 1118 | 0 | 0 | 18.0 |
| `/resource-planner` | 6.8 | 10.9 | 11.8 | 13.1 | 6351 | 0 | 0 | 12.0 |
| `/timesheets/review-summary` | 2.8 | 10.9 | 11.2 | 38.2 | 329 | 0 | 0 | 7.0 |
| `/payroll/tax-proofs` | 8.7 | 10.7 | 12.3 | 12.8 | 3344 | 0 | 0 | 15.0 |
| `/me/skills` | 6.7 | 10.6 | 10.6 | 62.5 | 156 | 0 | 0 | 10.0 |
| `/reports/access-review` | 7.5 | 10.0 | 10.8 | 11.9 | 6376 | 0 | 0 | 13.0 |
| `/me/tax-declaration/estimate` | 7.9 | 10.0 | 10.8 | 11.5 | 366 | 0 | 0 | 16.0 |
| `/me/gratuity` | 5.2 | 9.9 | 10.1 | 10.4 | 759 | 0 | 0 | 9.0 |
| `/approvals/inbox` | 8.6 | 9.8 | 10.0 | 10.9 | 4512 | 0 | 0 | 8.0 |
| `/me/documents` | 8.5 | 9.7 | 9.7 | 14.3 | 1926 | 0 | 0 | 7.0 |
| `/team/reimbursements` | 7.1 | 9.6 | 10.1 | 11.0 | 4550 | 0 | 0 | 11.0 |
| `/payroll/reports/gratuity` | 6.6 | 9.1 | 9.4 | 9.9 | 4347 | 0 | 0 | 12.0 |
| `/payroll/reimbursements` | 7.4 | 8.8 | 9.1 | 9.6 | 6973 | 0 | 0 | 10.0 |
| `/me/attendance/days` | 4.9 | 8.4 | 9.2 | 13.6 | 10358 | 0 | 0 | 26.0 |
| `/payroll/reports/tax-declarations` | 6.7 | 8.3 | 8.4 | 8.7 | 1291 | 0 | 0 | 12.0 |
| `/payroll/reports/salary-structure` | 5.2 | 7.6 | 8.3 | 13.7 | 6595 | 0 | 0 | 11.0 |
| `/me/tax-proofs` | 4.5 | 7.4 | 7.6 | 7.7 | 3559 | 0 | 0 | 14.0 |
| `/asset-due-dates` | 4.6 | 7.3 | 7.9 | 8.1 | 2123 | 0 | 0 | 8.0 |
| `/me/reimbursements` | 5.4 | 7.0 | 7.2 | 7.8 | 6239 | 0 | 0 | 18.0 |
| `/me/appraisals` | 3.2 | 6.8 | 7.4 | 7.5 | 1154 | 0 | 0 | 8.0 |
| `/payroll/settlements` | 5.9 | 6.8 | 7.0 | 7.1 | 1382 | 0 | 0 | 9.0 |
| `/policy-settings` | 5.8 | 6.7 | 7.0 | 7.5 | 9390 | 0 | 0 | 6.0 |
| `/payroll/loans` | 5.1 | 6.7 | 7.5 | 8.5 | 2166 | 0 | 0 | 10.0 |
| `/payroll/employees` | 4.1 | 6.5 | 7.0 | 10.8 | 6047 | 0 | 0 | 9.0 |
| `/team/appraisals` | 1.9 | 6.4 | 7.1 | 7.9 | 12 | 0 | 0 | 7.0 |
| `/me/tax-declaration` | 4.5 | 6.3 | 6.6 | 7.5 | 1300 | 0 | 0 | 12.0 |
| `/me/vpf` | 3.9 | 6.3 | 7.5 | 7.5 | 154 | 0 | 0 | 11.0 |
| `/me/asset-requests` | 2.8 | 6.3 | 7.3 | 9.1 | 582 | 0 | 0 | 8.0 |
| `/employees` | 2.9 | 6.2 | 6.3 | 6.6 | 12739 | 0 | 0 | 8.0 |
| `/leave/requests` | 2.6 | 6.1 | 6.6 | 7.7 | 3710 | 0 | 0 | 8.0 |
| `/audit-events` | 4.4 | 6.1 | 6.3 | 7.0 | 12948 | 0 | 0 | 9.0 |
| `/attendance/corrections` | 3.6 | 6.0 | 6.0 | 6.5 | 1172 | 0 | 0 | 8.0 |
| `/integrations` | 3.3 | 5.7 | 6.5 | 7.2 | 1961 | 0 | 0 | 11.0 |
| `/accessories` | 3.5 | 5.7 | 5.8 | 6.1 | 751 | 0 | 0 | 8.0 |
| `/attendance/today` | 4.3 | 5.6 | 6.0 | 6.9 | 136 | 0 | 0 | 11.0 |
| `/hr/appraisal-cycles` | 4.7 | 5.5 | 5.6 | 5.7 | 507 | 0 | 0 | 8.0 |
| `/projects` | 3.4 | 5.5 | 5.5 | 7.6 | 1654 | 0 | 0 | 7.0 |
| `/organization/ip-allowlist` | 3.6 | 5.4 | 5.5 | 5.8 | 172 | 0 | 0 | 7.0 |
| `/attendance-settings` | 3.1 | 5.4 | 5.6 | 6.5 | 1883 | 0 | 0 | 9.0 |
| `/notification-settings` | 3.1 | 5.3 | 5.3 | 6.2 | 63401 | 0 | 0 | 10.0 |
| `/team/policies` | 4.5 | 5.2 | 5.4 | 5.7 | 12 | 0 | 0 | 6.0 |
| `/me/leave/requests` | 2.4 | 4.9 | 5.1 | 5.2 | 1510 | 0 | 0 | 8.0 |
| `/assets` | 3.6 | 4.8 | 5.0 | 5.4 | 4508 | 0 | 0 | 7.0 |
| `/me/leave/balances` | 3.2 | 4.7 | 4.9 | 5.9 | 878 | 0 | 0 | 10.0 |
| `/payroll/statutory-rules` | 3.3 | 4.6 | 5.1 | 5.2 | 22877 | 0 | 0 | 11.0 |
| `/organization/legal-details` | 3.5 | 4.5 | 4.6 | 5.4 | 1564 | 0 | 0 | 11.0 |
| `/policies` | 3.6 | 4.5 | 5.4 | 6.3 | 2662 | 0 | 0 | 8.0 |
| `/me/leave/encashments` | 3.8 | 4.4 | 4.5 | 5.1 | 72 | 0 | 0 | 12.0 |
| `/retention-settings` | 3.6 | 4.4 | 4.5 | 5.3 | 7333 | 0 | 0 | 11.0 |
| `/branches` | 3.7 | 4.3 | 4.4 | 4.5 | 1418 | 0 | 0 | 8.0 |
| `/payroll/tax-declarations` | 3.6 | 4.3 | 4.5 | 4.6 | 3116 | 0 | 0 | 11.0 |
| `/asset-summary` | 2.9 | 4.3 | 4.3 | 4.4 | 344 | 0 | 0 | 7.0 |
| `/email-sending` | 2.2 | 4.2 | 4.5 | 4.8 | 427 | 0 | 0 | 8.0 |
| `/roles` | 3.2 | 4.0 | 4.6 | 4.8 | 18282 | 0 | 0 | 7.0 |
| `/me/profile` | 1.7 | 4.0 | 4.1 | 4.1 | 1524 | 0 | 0 | 7.0 |
| `/me/work-from-home` | 1.8 | 3.8 | 4.4 | 4.6 | 27 | 0 | 0 | 8.0 |
| `/payroll/claim-types` | 2.0 | 3.8 | 3.9 | 5.2 | 4143 | 0 | 0 | 8.0 |
| `/reports/favourites` | 3.1 | 3.8 | 3.9 | 4.0 | 12 | 0 | 0 | 8.0 |
| `/me/aadhaar` | 2.3 | 3.8 | 3.8 | 4.5 | 958 | 0 | 0 | 8.0 |
| `/timesheets` | 2.7 | 3.8 | 3.9 | 5.9 | 1678 | 0 | 0 | 7.0 |
| `/team/assets` | 2.8 | 3.7 | 4.2 | 5.3 | 12 | 0 | 0 | 6.0 |
| `/employee-record-settings` | 2.3 | 3.7 | 3.8 | 3.9 | 386 | 0 | 0 | 8.0 |
| `/me/salary` | 2.8 | 3.7 | 3.8 | 3.9 | 778 | 0 | 0 | 8.0 |
| `/payroll/grade-bands` | 2.2 | 3.7 | 3.7 | 3.7 | 1163 | 0 | 0 | 8.0 |
| `/attendance/team/overtime` | 2.7 | 3.7 | 3.7 | 3.8 | 56 | 0 | 0 | 9.0 |
| `/clients` | 2.7 | 3.6 | 4.0 | 4.4 | 1187 | 0 | 0 | 7.0 |
| `/me/notifications` | 2.3 | 3.6 | 3.7 | 4.1 | 7917 | 0 | 0 | 6.0 |
| `/live-sessions` | 2.5 | 3.5 | 3.7 | 3.9 | 11250 | 0 | 0 | 7.0 |
| `/me/family` | 2.3 | 3.5 | 3.8 | 4.2 | 484 | 0 | 0 | 13.0 |
| `/payroll/salary-structures` | 2.8 | 3.5 | 3.5 | 3.6 | 1195 | 0 | 0 | 9.0 |
| `/me/project-hours` | 2.2 | 3.4 | 3.9 | 4.0 | 635 | 0 | 0 | 8.0 |
| `/me/tax-certificates` | 2.0 | 3.3 | 3.3 | 3.6 | 12 | 0 | 0 | 7.0 |
| `/me/loans` | 2.6 | 3.3 | 3.9 | 4.6 | 607 | 0 | 0 | 11.0 |
| `/payroll/runs` | 2.6 | 3.3 | 3.5 | 3.6 | 2358 | 0 | 0 | 7.0 |
| `/me/attendance/today` | 1.7 | 3.3 | 3.4 | 3.4 | 79 | 0 | 0 | 9.0 |
| `/me/google-identity` | 1.9 | 3.2 | 4.0 | 5.2 | 88 | 0 | 0 | 8.0 |
| `/role-grant-requests` | 2.2 | 3.2 | 3.3 | 3.4 | 639 | 0 | 0 | 7.0 |
| `/me/profile-status` | 2.1 | 3.1 | 3.2 | 3.7 | 449 | 0 | 0 | 7.0 |
| `/me/assets` | 2.2 | 3.1 | 3.1 | 3.1 | 711 | 0 | 0 | 8.0 |
| `/accessory-settings` | 2.6 | 3.1 | 3.7 | 3.8 | 505 | 0 | 0 | 8.0 |
| `/auth/session` | 2.5 | 3.1 | 4.3 | 4.4 | 3314 | 0 | 0 | 9.0 |
| `/hr/erasure-requests` | 2.6 | 3.0 | 3.1 | 3.6 | 4119 | 0 | 0 | 8.0 |
| `/leave/work-from-home` | 2.1 | 3.0 | 3.3 | 4.4 | 958 | 0 | 0 | 7.0 |
| `/master-lists` | 2.0 | 3.0 | 3.5 | 8.6 | 2869 | 0 | 0 | 8.0 |
| `/attendance/team` | 2.3 | 3.0 | 3.0 | 3.2 | 30 | 0 | 0 | 8.0 |
| `/helpdesk/settings` | 1.9 | 3.0 | 3.0 | 3.4 | 198 | 0 | 0 | 7.0 |
| `/leave/encashments` | 1.8 | 3.0 | 3.0 | 4.2 | 24 | 0 | 0 | 8.0 |
| `/payroll/settings` | 2.5 | 3.0 | 3.2 | 3.6 | 666 | 0 | 0 | 8.0 |
| `/audit-events/summary` | 2.4 | 2.9 | 3.0 | 3.1 | 87 | 0 | 0 | 7.0 |
| `/me/timesheets` | 2.2 | 2.9 | 3.1 | 3.2 | 668 | 0 | 0 | 7.0 |
| `/me/approval-delegates` | 1.7 | 2.9 | 2.9 | 3.3 | 89 | 0 | 0 | 7.0 |
| `/holiday-calendars` | 1.8 | 2.9 | 3.0 | 3.6 | 1980 | 0 | 0 | 8.0 |
| `/payroll/settings/payslip-template` | 2.0 | 2.8 | 2.9 | 3.3 | 274 | 0 | 0 | 8.0 |
| `/payroll/vpf` | 1.9 | 2.8 | 2.9 | 3.3 | 12 | 0 | 0 | 9.0 |
| `/payroll/statutory-output-settings` | 1.9 | 2.8 | 2.8 | 3.0 | 5594 | 0 | 0 | 8.0 |
| `/me/attendance/corrections` | 1.5 | 2.8 | 3.3 | 3.4 | 599 | 0 | 0 | 7.0 |
| `/grades` | 2.3 | 2.8 | 2.8 | 3.1 | 1890 | 0 | 0 | 9.0 |
| `/payroll/components` | 2.4 | 2.8 | 3.2 | 3.3 | 470 | 0 | 0 | 8.0 |
| `/role-change-requests` | 1.8 | 2.7 | 2.7 | 3.0 | 12 | 0 | 0 | 7.0 |
| `/resource-planner/settings` | 1.9 | 2.7 | 2.7 | 2.8 | 183 | 0 | 0 | 8.0 |
| `/me/team-away` | 1.3 | 2.7 | 2.9 | 2.9 | 53 | 0 | 0 | 6.0 |
| `/departments` | 1.9 | 2.7 | 3.0 | 3.5 | 1336 | 0 | 0 | 7.0 |
| `/me/travel-documents` | 2.0 | 2.7 | 2.9 | 3.1 | 150 | 0 | 0 | 9.0 |
| `/claim-settings` | 2.2 | 2.6 | 2.7 | 3.7 | 196 | 0 | 0 | 9.0 |
| `/me/payslips` | 1.9 | 2.6 | 2.7 | 2.8 | 632 | 0 | 0 | 7.0 |
| `/announcements` | 2.1 | 2.6 | 2.7 | 2.7 | 826 | 0 | 0 | 6.0 |
| `/me/tickets` | 2.0 | 2.6 | 2.9 | 3.1 | 3807 | 0 | 0 | 8.0 |
| `/account-action-requests` | 1.8 | 2.6 | 2.7 | 2.9 | 12 | 0 | 0 | 7.0 |
| `/pm/staffing-requests` | 1.7 | 2.5 | 2.8 | 2.8 | 12 | 0 | 0 | 7.0 |
| `/me/comp-off` | 1.8 | 2.5 | 2.6 | 2.6 | 101 | 0 | 0 | 11.0 |
| `/me/exit` | 1.7 | 2.5 | 2.7 | 2.9 | 361 | 0 | 0 | 9.0 |
| `/loan-settings` | 1.9 | 2.5 | 2.6 | 2.6 | 404 | 0 | 0 | 8.0 |
| `/change-requests` | 1.4 | 2.5 | 2.6 | 3.5 | 12 | 0 | 0 | 7.0 |
| `/me/notification-preferences` | 1.5 | 2.5 | 2.6 | 5.0 | 12229 | 0 | 0 | 7.0 |
| `/leave-types` | 1.4 | 2.4 | 2.7 | 2.7 | 1498 | 0 | 0 | 6.0 |
| `/permissions` | 1.5 | 2.4 | 2.7 | 3.1 | 8333 | 0 | 0 | 7.0 |
| `/leave/policy` | 1.8 | 2.4 | 2.4 | 2.6 | 740 | 0 | 0 | 9.0 |
| `/approval-settings` | 1.9 | 2.4 | 2.4 | 2.8 | 244 | 0 | 0 | 7.0 |
| `/attendance/devices` | 1.8 | 2.4 | 2.5 | 2.6 | 35 | 0 | 0 | 8.0 |
| `/timesheet-settings` | 1.8 | 2.4 | 2.4 | 2.5 | 358 | 0 | 0 | 7.0 |
| `/me/education` | 1.9 | 2.3 | 2.6 | 3.1 | 169 | 0 | 0 | 9.0 |
| `/me/assignments` | 1.3 | 2.3 | 2.4 | 2.4 | 556 | 0 | 0 | 6.0 |
| `/aadhaar-settings` | 1.9 | 2.3 | 2.4 | 2.4 | 814 | 0 | 0 | 8.0 |
| `/shifts` | 1.8 | 2.3 | 2.3 | 2.4 | 1826 | 0 | 0 | 8.0 |
| `/designations` | 1.7 | 2.2 | 2.7 | 2.7 | 1588 | 0 | 0 | 7.0 |
| `/organization/plan` | 1.4 | 2.2 | 2.2 | 2.4 | 87 | 0 | 0 | 7.0 |
| `/attendance/geofences` | 1.4 | 2.2 | 2.2 | 2.2 | 597 | 0 | 0 | 7.0 |
| `/appraisal-settings` | 1.8 | 2.2 | 2.2 | 2.3 | 239 | 0 | 0 | 7.0 |
| `/staffing-requests` | 1.7 | 2.1 | 2.2 | 2.3 | 12 | 0 | 0 | 8.0 |
| `/me/accessories` | 1.1 | 2.1 | 2.2 | 2.6 | 12 | 0 | 0 | 7.0 |
| `/me/trusted-devices` | 1.2 | 2.1 | 2.2 | 2.5 | 12 | 0 | 0 | 6.0 |
| `/licences` | 1.5 | 2.1 | 2.2 | 2.3 | 29 | 0 | 0 | 8.0 |
| `/leave/settings` | 1.4 | 2.1 | 2.2 | 2.5 | 98 | 0 | 0 | 7.0 |
| `/me/on-duty` | 1.3 | 2.1 | 2.2 | 2.6 | 12 | 0 | 0 | 7.0 |
| `/project-settings` | 1.4 | 2.1 | 2.1 | 2.1 | 220 | 0 | 0 | 7.0 |
| `/me/licences` | 1.3 | 2.0 | 2.1 | 2.7 | 12 | 0 | 0 | 7.0 |
| `/me/bank-accounts` | 1.4 | 2.0 | 2.1 | 2.7 | 258 | 0 | 0 | 6.0 |
| `/legal-texts` | 1.7 | 2.0 | 2.1 | 2.2 | 200 | 0 | 0 | 6.0 |
| `/team/members` | 1.3 | 2.0 | 2.3 | 2.5 | 12 | 0 | 0 | 6.0 |
| `/me/maternity-benefits` | 1.4 | 2.0 | 2.2 | 2.6 | 260 | 0 | 0 | 8.0 |
| `/organization/settings` | 1.4 | 2.0 | 2.1 | 2.6 | 386 | 0 | 0 | 7.0 |
| `/organization/employee-ids` | 1.4 | 1.9 | 2.0 | 2.0 | 55 | 0 | 0 | 6.0 |
| `/payroll/report-schedules` | 1.2 | 1.9 | 2.0 | 2.9 | 31 | 0 | 0 | 7.0 |
| `/attendance/policy` | 1.3 | 1.8 | 1.9 | 3.4 | 16 | 0 | 0 | 6.0 |
| `/me/sessions` | 1.2 | 1.8 | 1.8 | 2.1 | 1570 | 0 | 0 | 6.0 |
| `/me/notifications/unread-count` | 1.4 | 1.8 | 1.8 | 2.1 | 98 | 0 | 0 | 6.0 |
| `/leave/year-closings` | 1.4 | 1.7 | 1.8 | 1.9 | 12 | 0 | 0 | 7.0 |
| `/me/approval-delegations` | 1.2 | 1.7 | 1.7 | 1.7 | 438 | 0 | 0 | 7.0 |
| `/me/change-requests` | 1.1 | 1.7 | 1.8 | 1.9 | 12 | 0 | 0 | 6.0 |
| `/me/document-requests` | 1.2 | 1.5 | 1.7 | 1.8 | 12 | 0 | 0 | 6.0 |
| `/auth/sign-in-methods` | 0.5 | 1.0 | 1.0 | 1.1 | 16 | 0 | 0 | 2.0 |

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
| `/job-openings` | 403 | {"type":"/problems/forbidden","title":"You do not have permission to do this","status":403,"code":"forbidden","instance":"/api/v1/job-openin |
| `/me/exit/settlement` | 404 | {"type":"/problems/not-found","title":"Not found","status":404,"code":"not_found","instance":"/api/v1/me/exit/settlement","requestId":"01MAW |
| `/me/gratuity/estimate` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/gr |
| `/me/holidays` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/ho |
| `/me/leave/day-count` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/le |
| `/me/loans/quote` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/me/lo |
| `/me/onboarding` | 404 | {"type":"/problems/not-found","title":"Not found","status":404,"code":"not_found","instance":"/api/v1/me/onboarding","requestId":"01MAWSV50Q |
| `/payroll/ctc-review` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/payro |
| `/payroll/filings` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/payro |
| `/payroll/reports/department-cost` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/payro |
| `/payroll/reports/year-to-date` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/payro |
| `/payroll/reports/year-to-date/employees` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/payro |
| `/payroll/tax-certificates` | 422 | {"type":"/problems/validation-failed","title":"Some fields need attention","status":422,"code":"validation_failed","instance":"/api/v1/payro |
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
