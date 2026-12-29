# Backend read latency (in process)

- Run: 2026-12-28 03:56 IST, windows/amd64, Go go1.27.5, 12 CPUs, GOMAXPROCS 12.
- Data: the demo seed (apitest.SeedDemo); signed in as the demo administrator; planner statistics gathered after seeding: false.
- Method: one warm-up, then 40 sequential requests per endpoint through the full handler stack (httptest; no network, no browser).
- Go runtime at the end: 7 goroutines, heap in use 20.7 MB, 116 GC cycles.

**Summary:** 159 endpoints measured; median of their p95s 3.3 ms; 0 over the 75 ms target.

| Endpoint | p50 ms | p95 ms | p99 ms | max ms | bytes | 429s | other non-200 | statements per request |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/attendance/overtime` | 21.6 | 49.5 | 53.9 | 56.4 | 2156 | 0 | 0 | 30.0 |
| `/attendance/flags` | 39.8 | 43.1 | 46.0 | 47.2 | 678 | 0 | 0 | 25.0 |
| `/me/tax-statement` | 10.6 | 25.5 | 27.0 | 54.8 | 1118 | 0 | 0 | 18.0 |
| `/pm/dashboard` | 16.0 | 21.6 | 22.1 | 22.9 | 5587 | 0 | 0 | 22.0 |
| `/live-sessions` | 17.2 | 19.1 | 19.2 | 20.7 | 11253 | 0 | 0 | 7.0 |
| `/asset-requests` | 14.3 | 17.2 | 17.7 | 20.3 | 2987 | 0 | 0 | 11.0 |
| `/reports/saved` | 12.5 | 14.0 | 14.2 | 15.3 | 3291 | 0 | 0 | 12.0 |
| `/payroll/tax-proofs` | 9.4 | 13.0 | 13.3 | 17.7 | 3340 | 0 | 0 | 15.0 |
| `/resource-planner` | 10.0 | 12.3 | 12.7 | 14.6 | 6351 | 0 | 0 | 12.0 |
| `/me/tax-declaration/estimate` | 8.9 | 11.7 | 13.2 | 13.4 | 366 | 0 | 0 | 16.0 |
| `/me/tax-certificates` | 9.4 | 11.3 | 11.9 | 11.9 | 12 | 0 | 0 | 7.0 |
| `/approvals/inbox` | 7.5 | 11.1 | 11.5 | 11.8 | 4513 | 0 | 0 | 8.0 |
| `/me/gratuity` | 6.2 | 10.7 | 11.0 | 13.5 | 759 | 0 | 0 | 9.0 |
| `/payroll/settings/payslip-template/sample` | 7.8 | 10.6 | 11.5 | 17.3 | 69102 | 0 | 0 | 9.0 |
| `/reports/access-review` | 6.8 | 10.0 | 10.3 | 10.6 | 6376 | 0 | 0 | 13.0 |
| `/payroll/settlements` | 8.6 | 9.9 | 10.3 | 10.3 | 1382 | 0 | 0 | 9.0 |
| `/assets` | 8.0 | 9.5 | 11.8 | 15.0 | 4509 | 0 | 0 | 7.0 |
| `/me/documents` | 8.0 | 9.3 | 9.3 | 12.4 | 1925 | 0 | 0 | 7.0 |
| `/payroll/reports/gratuity` | 7.2 | 9.2 | 9.8 | 11.2 | 4347 | 0 | 0 | 12.0 |
| `/payroll/reports/tax-declarations` | 7.2 | 8.8 | 9.0 | 10.0 | 1291 | 0 | 0 | 12.0 |
| `/payroll/reimbursements` | 7.6 | 8.6 | 8.7 | 8.8 | 6972 | 0 | 0 | 10.0 |
| `/payroll/loans` | 6.0 | 8.5 | 9.0 | 9.7 | 2166 | 0 | 0 | 10.0 |
| `/me/attendance/days` | 5.9 | 8.1 | 8.6 | 16.1 | 10358 | 0 | 0 | 26.0 |
| `/payroll/reports/salary-structure` | 5.4 | 8.1 | 8.2 | 8.4 | 6595 | 0 | 0 | 11.0 |
| `/team/reimbursements` | 6.6 | 7.4 | 7.5 | 8.8 | 4548 | 0 | 0 | 11.0 |
| `/hr/appraisal-cycles` | 6.5 | 7.4 | 7.5 | 7.8 | 507 | 0 | 0 | 8.0 |
| `/me/appraisals` | 4.3 | 7.4 | 8.1 | 9.1 | 1154 | 0 | 0 | 8.0 |
| `/asset-due-dates` | 4.0 | 7.3 | 8.1 | 9.2 | 2123 | 0 | 0 | 8.0 |
| `/policy-settings` | 6.5 | 7.1 | 7.2 | 7.9 | 9390 | 0 | 0 | 6.0 |
| `/me/vpf` | 4.0 | 6.5 | 6.8 | 6.9 | 154 | 0 | 0 | 11.0 |
| `/me/tax-declaration` | 4.4 | 6.4 | 6.6 | 10.9 | 1300 | 0 | 0 | 12.0 |
| `/me/reimbursements` | 4.6 | 6.2 | 6.3 | 6.4 | 6240 | 0 | 0 | 18.0 |
| `/assignments` | 3.9 | 6.2 | 6.4 | 9.2 | 4646 | 0 | 0 | 7.0 |
| `/attendance/today` | 3.1 | 6.1 | 8.1 | 10.2 | 136 | 0 | 0 | 11.0 |
| `/integrations` | 3.8 | 6.0 | 8.2 | 8.8 | 1961 | 0 | 0 | 11.0 |
| `/me/leave/balances` | 3.2 | 5.7 | 6.1 | 6.5 | 878 | 0 | 0 | 10.0 |
| `/leave/requests` | 2.6 | 5.7 | 5.9 | 6.1 | 3710 | 0 | 0 | 8.0 |
| `/hr/erasure-requests` | 3.3 | 5.7 | 5.8 | 9.8 | 4119 | 0 | 0 | 8.0 |
| `/payroll/employees` | 4.2 | 5.6 | 5.7 | 6.1 | 6047 | 0 | 0 | 9.0 |
| `/me/asset-requests` | 3.7 | 5.6 | 6.5 | 8.3 | 582 | 0 | 0 | 8.0 |
| `/team/appraisals` | 1.8 | 5.5 | 5.7 | 7.1 | 12 | 0 | 0 | 7.0 |
| `/me/tax-proofs` | 4.2 | 5.4 | 5.5 | 5.6 | 3560 | 0 | 0 | 14.0 |
| `/me/leave/requests` | 2.2 | 5.2 | 5.5 | 6.1 | 1510 | 0 | 0 | 8.0 |
| `/attendance/corrections` | 3.5 | 5.2 | 5.4 | 5.4 | 1172 | 0 | 0 | 8.0 |
| `/policies` | 3.6 | 5.0 | 5.1 | 5.8 | 2660 | 0 | 0 | 8.0 |
| `/payroll/tax-declarations` | 4.1 | 5.0 | 5.1 | 5.2 | 3116 | 0 | 0 | 11.0 |
| `/retention-settings` | 3.9 | 4.9 | 5.0 | 5.5 | 7333 | 0 | 0 | 11.0 |
| `/organization/ip-allowlist` | 3.3 | 4.9 | 5.2 | 5.7 | 172 | 0 | 0 | 7.0 |
| `/employees` | 3.0 | 4.9 | 5.1 | 5.5 | 12739 | 0 | 0 | 8.0 |
| `/notification-settings` | 3.3 | 4.7 | 4.8 | 5.0 | 63401 | 0 | 0 | 10.0 |
| `/audit-events` | 3.5 | 4.6 | 4.7 | 5.8 | 12942 | 0 | 0 | 9.0 |
| `/me/leave/encashments` | 3.4 | 4.5 | 4.9 | 5.9 | 72 | 0 | 0 | 12.0 |
| `/asset-summary` | 3.3 | 4.5 | 4.9 | 5.1 | 344 | 0 | 0 | 7.0 |
| `/projects` | 3.6 | 4.4 | 4.6 | 5.7 | 1654 | 0 | 0 | 7.0 |
| `/payroll/statutory-rules` | 3.6 | 4.4 | 4.8 | 7.0 | 22877 | 0 | 0 | 11.0 |
| `/users` | 3.3 | 4.4 | 4.4 | 4.7 | 2462 | 0 | 0 | 8.0 |
| `/approval-settings` | 2.2 | 4.1 | 4.2 | 5.0 | 244 | 0 | 0 | 7.0 |
| `/departments` | 2.0 | 4.1 | 4.3 | 6.0 | 1336 | 0 | 0 | 7.0 |
| `/organization/legal-details` | 3.4 | 4.0 | 4.2 | 4.4 | 1564 | 0 | 0 | 11.0 |
| `/team/assets` | 2.5 | 4.0 | 4.2 | 4.2 | 12 | 0 | 0 | 6.0 |
| `/payroll/salary-structures` | 3.3 | 4.0 | 4.1 | 4.2 | 1195 | 0 | 0 | 9.0 |
| `/grades` | 2.9 | 4.0 | 4.0 | 5.2 | 1890 | 0 | 0 | 9.0 |
| `/me/timesheets` | 2.2 | 3.9 | 4.0 | 4.0 | 671 | 0 | 0 | 7.0 |
| `/me/work-from-home` | 1.3 | 3.9 | 5.0 | 5.9 | 27 | 0 | 0 | 8.0 |
| `/staffing-requests` | 2.8 | 3.8 | 3.9 | 4.3 | 12 | 0 | 0 | 8.0 |
| `/reports/favourites` | 2.7 | 3.7 | 4.1 | 4.7 | 12 | 0 | 0 | 8.0 |
| `/branches` | 2.9 | 3.7 | 3.8 | 4.3 | 1418 | 0 | 0 | 8.0 |
| `/accessories` | 2.9 | 3.7 | 4.3 | 16.7 | 751 | 0 | 0 | 8.0 |
| `/payroll/runs` | 3.1 | 3.7 | 5.0 | 5.1 | 2357 | 0 | 0 | 7.0 |
| `/timesheets` | 2.7 | 3.6 | 3.8 | 3.9 | 1690 | 0 | 0 | 7.0 |
| `/me/loans` | 2.8 | 3.6 | 3.7 | 3.8 | 607 | 0 | 0 | 11.0 |
| `/me/salary` | 3.2 | 3.6 | 3.7 | 4.5 | 778 | 0 | 0 | 8.0 |
| `/attendance/team/overtime` | 2.5 | 3.6 | 4.3 | 5.4 | 56 | 0 | 0 | 9.0 |
| `/roles` | 2.7 | 3.5 | 4.6 | 4.9 | 18282 | 0 | 0 | 7.0 |
| `/me/attendance/today` | 1.9 | 3.4 | 4.5 | 5.0 | 79 | 0 | 0 | 9.0 |
| `/me/bank-accounts` | 2.1 | 3.4 | 3.5 | 3.6 | 258 | 0 | 0 | 6.0 |
| `/me/payslips` | 2.4 | 3.4 | 4.3 | 4.7 | 632 | 0 | 0 | 7.0 |
| `/me/project-hours` | 2.2 | 3.4 | 3.5 | 3.6 | 635 | 0 | 0 | 8.0 |
| `/leave/work-from-home` | 2.5 | 3.3 | 3.7 | 13.6 | 959 | 0 | 0 | 7.0 |
| `/team/policies` | 2.4 | 3.3 | 3.3 | 3.4 | 12 | 0 | 0 | 6.0 |
| `/me/change-requests` | 1.8 | 3.3 | 3.4 | 3.6 | 12 | 0 | 0 | 6.0 |
| `/timesheets/review-summary` | 2.5 | 3.3 | 3.3 | 3.4 | 329 | 0 | 0 | 7.0 |
| `/auth/session` | 2.6 | 3.2 | 12.6 | 15.8 | 3314 | 0 | 0 | 9.0 |
| `/me/family` | 2.3 | 3.2 | 3.3 | 4.2 | 484 | 0 | 0 | 13.0 |
| `/me/profile` | 1.7 | 3.2 | 3.3 | 4.6 | 1524 | 0 | 0 | 7.0 |
| `/role-grant-requests` | 2.2 | 3.2 | 3.3 | 3.5 | 640 | 0 | 0 | 7.0 |
| `/me/profile-status` | 2.1 | 3.1 | 3.9 | 4.7 | 449 | 0 | 0 | 7.0 |
| `/me/comp-off` | 2.3 | 3.1 | 3.4 | 4.2 | 101 | 0 | 0 | 11.0 |
| `/clients` | 2.6 | 3.1 | 4.0 | 5.0 | 1187 | 0 | 0 | 7.0 |
| `/payroll/vpf` | 2.2 | 3.0 | 3.0 | 3.5 | 12 | 0 | 0 | 9.0 |
| `/me/assets` | 2.0 | 3.0 | 3.0 | 3.2 | 711 | 0 | 0 | 8.0 |
| `/payroll/settings` | 2.5 | 3.0 | 3.1 | 3.5 | 666 | 0 | 0 | 8.0 |
| `/payroll/statutory-output-settings` | 2.2 | 2.9 | 3.1 | 3.1 | 5594 | 0 | 0 | 8.0 |
| `/me/on-duty` | 1.4 | 2.9 | 3.1 | 3.3 | 12 | 0 | 0 | 7.0 |
| `/payroll/settings/payslip-template` | 2.3 | 2.9 | 3.0 | 3.0 | 274 | 0 | 0 | 8.0 |
| `/account-action-requests` | 1.8 | 2.8 | 2.9 | 3.2 | 12 | 0 | 0 | 7.0 |
| `/claim-settings` | 2.3 | 2.8 | 2.8 | 3.1 | 196 | 0 | 0 | 9.0 |
| `/me/travel-documents` | 2.1 | 2.8 | 3.0 | 3.5 | 150 | 0 | 0 | 9.0 |
| `/audit-events/summary` | 2.3 | 2.8 | 2.9 | 3.1 | 87 | 0 | 0 | 7.0 |
| `/accessory-settings` | 2.4 | 2.8 | 3.0 | 3.2 | 505 | 0 | 0 | 8.0 |
| `/me/notifications` | 2.0 | 2.8 | 3.7 | 4.0 | 7915 | 0 | 0 | 6.0 |
| `/payroll/components` | 2.4 | 2.7 | 2.8 | 3.3 | 470 | 0 | 0 | 8.0 |
| `/loan-settings` | 2.3 | 2.7 | 3.0 | 3.5 | 404 | 0 | 0 | 8.0 |
| `/designations` | 1.7 | 2.7 | 3.3 | 3.7 | 1588 | 0 | 0 | 7.0 |
| `/email-sending` | 2.0 | 2.7 | 2.7 | 3.0 | 427 | 0 | 0 | 8.0 |
| `/me/attendance/corrections` | 1.6 | 2.7 | 3.6 | 6.4 | 599 | 0 | 0 | 7.0 |
| `/me/approval-delegates` | 1.9 | 2.7 | 2.8 | 7.4 | 89 | 0 | 0 | 7.0 |
| `/me/google-identity` | 1.6 | 2.6 | 2.8 | 4.3 | 88 | 0 | 0 | 8.0 |
| `/me/education` | 1.9 | 2.6 | 2.9 | 3.0 | 169 | 0 | 0 | 9.0 |
| `/attendance/devices` | 1.8 | 2.6 | 2.7 | 2.9 | 35 | 0 | 0 | 8.0 |
| `/aadhaar-settings` | 1.9 | 2.6 | 2.9 | 3.3 | 814 | 0 | 0 | 8.0 |
| `/role-change-requests` | 1.8 | 2.6 | 2.7 | 2.7 | 12 | 0 | 0 | 7.0 |
| `/team/members` | 1.9 | 2.6 | 3.2 | 3.2 | 12 | 0 | 0 | 6.0 |
| `/me/team-away` | 1.7 | 2.6 | 2.6 | 2.6 | 53 | 0 | 0 | 6.0 |
| `/me/skills` | 2.2 | 2.5 | 2.8 | 3.2 | 156 | 0 | 0 | 10.0 |
| `/payroll/grade-bands` | 1.8 | 2.5 | 3.0 | 3.5 | 1163 | 0 | 0 | 8.0 |
| `/attendance/team` | 1.8 | 2.5 | 2.6 | 2.6 | 30 | 0 | 0 | 8.0 |
| `/leave/settings` | 1.3 | 2.5 | 3.3 | 8.2 | 98 | 0 | 0 | 7.0 |
| `/me/notifications/unread-count` | 1.3 | 2.5 | 2.8 | 3.7 | 98 | 0 | 0 | 6.0 |
| `/master-lists` | 2.0 | 2.5 | 2.5 | 2.9 | 2869 | 0 | 0 | 8.0 |
| `/payroll/claim-types` | 1.8 | 2.5 | 2.8 | 2.8 | 4143 | 0 | 0 | 8.0 |
| `/timesheet-settings` | 1.9 | 2.4 | 2.5 | 2.7 | 358 | 0 | 0 | 7.0 |
| `/resource-planner/settings` | 2.0 | 2.4 | 2.5 | 2.7 | 183 | 0 | 0 | 8.0 |
| `/me/aadhaar` | 1.8 | 2.4 | 2.7 | 2.8 | 958 | 0 | 0 | 8.0 |
| `/me/tickets` | 1.9 | 2.4 | 2.4 | 2.4 | 3810 | 0 | 0 | 8.0 |
| `/shifts` | 1.8 | 2.3 | 2.4 | 2.4 | 1826 | 0 | 0 | 8.0 |
| `/permissions` | 1.5 | 2.3 | 2.4 | 2.4 | 8333 | 0 | 0 | 7.0 |
| `/employee-record-settings` | 1.7 | 2.3 | 2.4 | 8.7 | 386 | 0 | 0 | 8.0 |
| `/holiday-calendars` | 1.8 | 2.3 | 2.6 | 2.6 | 1980 | 0 | 0 | 8.0 |
| `/leave/policy` | 1.7 | 2.3 | 2.3 | 2.3 | 740 | 0 | 0 | 9.0 |
| `/leave/encashments` | 1.7 | 2.2 | 2.4 | 2.5 | 24 | 0 | 0 | 8.0 |
| `/helpdesk/settings` | 1.5 | 2.2 | 2.2 | 2.6 | 198 | 0 | 0 | 7.0 |
| `/change-requests` | 1.5 | 2.2 | 2.3 | 2.5 | 12 | 0 | 0 | 7.0 |
| `/organization/plan` | 1.3 | 2.2 | 2.2 | 2.4 | 87 | 0 | 0 | 7.0 |
| `/me/exit` | 1.3 | 2.1 | 2.5 | 2.9 | 361 | 0 | 0 | 9.0 |
| `/attendance/geofences` | 1.5 | 2.1 | 2.2 | 2.8 | 597 | 0 | 0 | 7.0 |
| `/attendance-settings` | 1.9 | 2.1 | 2.1 | 3.0 | 1883 | 0 | 0 | 9.0 |
| `/pm/staffing-requests` | 1.4 | 2.1 | 2.3 | 2.8 | 12 | 0 | 0 | 7.0 |
| `/licences` | 1.5 | 2.1 | 2.2 | 2.7 | 29 | 0 | 0 | 8.0 |
| `/announcements` | 1.7 | 2.1 | 2.2 | 2.3 | 826 | 0 | 0 | 6.0 |
| `/legal-texts` | 1.5 | 2.1 | 2.2 | 2.5 | 200 | 0 | 0 | 6.0 |
| `/appraisal-settings` | 1.7 | 2.1 | 2.1 | 2.1 | 239 | 0 | 0 | 7.0 |
| `/me/accessories` | 1.3 | 2.0 | 2.1 | 2.1 | 12 | 0 | 0 | 7.0 |
| `/me/notification-preferences` | 1.3 | 2.0 | 2.0 | 2.0 | 12229 | 0 | 0 | 7.0 |
| `/leave/year-closings` | 1.3 | 2.0 | 2.0 | 2.2 | 12 | 0 | 0 | 7.0 |
| `/attendance/policy` | 1.2 | 2.0 | 2.1 | 2.8 | 16 | 0 | 0 | 6.0 |
| `/project-settings` | 1.4 | 1.9 | 1.9 | 2.2 | 220 | 0 | 0 | 7.0 |
| `/me/licences` | 1.2 | 1.9 | 2.1 | 2.4 | 12 | 0 | 0 | 7.0 |
| `/me/maternity-benefits` | 1.2 | 1.9 | 1.9 | 2.0 | 260 | 0 | 0 | 8.0 |
| `/organization/settings` | 1.3 | 1.8 | 2.3 | 2.3 | 386 | 0 | 0 | 7.0 |
| `/organization/employee-ids` | 1.3 | 1.8 | 1.9 | 2.1 | 55 | 0 | 0 | 6.0 |
| `/me/document-requests` | 1.2 | 1.8 | 1.8 | 2.2 | 12 | 0 | 0 | 6.0 |
| `/me/assignments` | 1.3 | 1.8 | 1.8 | 2.3 | 556 | 0 | 0 | 6.0 |
| `/payroll/report-schedules` | 1.2 | 1.8 | 2.0 | 2.1 | 31 | 0 | 0 | 7.0 |
| `/me/sessions` | 1.2 | 1.6 | 1.7 | 2.2 | 1568 | 0 | 0 | 6.0 |
| `/me/trusted-devices` | 1.2 | 1.6 | 1.9 | 2.1 | 12 | 0 | 0 | 6.0 |
| `/me/approval-delegations` | 1.3 | 1.6 | 1.8 | 1.9 | 438 | 0 | 0 | 7.0 |
| `/leave-types` | 1.1 | 1.5 | 1.9 | 2.1 | 1498 | 0 | 0 | 6.0 |
| `/auth/sign-in-methods` | 0.6 | 0.7 | 1.1 | 1.1 | 16 | 0 | 0 | 2.0 |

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
| `/me/onboarding` | 404 | {"type":"/problems/not-found","title":"Not found","status":404,"code":"not_found","instance":"/api/v1/me/onboarding","requestId":"01MAWST018 |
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
