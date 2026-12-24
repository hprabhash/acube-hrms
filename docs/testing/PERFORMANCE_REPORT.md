# Performance report (NFR-004)

Measured on 2026-12-19 on the development laptop (Windows 11, PostgreSQL 19 locally). This is not a production-like server, so the figures show relative cost and catch regressions; they are not a capacity promise. The targets are NFR-04a and NFR-04b in `docs/product/NON_FUNCTIONAL_REQUIREMENTS.md`, still `RECOMMENDATION` status: the owner confirms the final targets and the expected scale (NFR-04e).

## API response times (NFR-04b)

How to run it: `ACUBE_PERF_OUT=<file> go test -tags "integration perf" -count=1 -run TestPerformance ./internal/perf/ -v` from `apps/api`, with the Go test template built (`bash db/scripts/go-test-template.sh`).

What it measures:

- **Data.** The demo company, plus 1,000 more people, 3,000 leave requests, 3,000 attendance corrections, 20,000 timesheet weeks and 100,000 audit events.
- **Calls.** Each operation is called 20 times through the whole stack, in process: routing, authentication, the rate limiter, tenant binding, row-level security and PostgreSQL. The caller is the demo person who would use it; "branch HR" is an HR holder for one branch only.
- **Targets.** Reads must be at most 300 ms at p95, writes at most 500 ms. Reports are measured but not held to the target (NFR-04b excludes them).

| Operation | Request | p50 ms | p95 ms | Target ms | Verdict |
| --- | --- | --- | --- | --- | --- |
| Directory, first page | `GET /employees?limit=25` | 1 | 4 | 300 | within |
| Directory, search | `GET /employees?limit=25&q=Person%2042` | 2 | 3 | 300 | within |
| Users, first page | `GET /users?limit=25` | 95 | 98 | 300 | within |
| Roles | `GET /roles` | 2 | 2 | 300 | within |
| Signed in now | `GET /live-sessions` | 92 | 96 | 300 | within |
| Audit log, first page | `GET /audit-events?limit=50` | 8 | 14 | 300 | within |
| Leave requests (HR) | `GET /leave/requests?limit=25` | 5 | 8 | 300 | within |
| Team leave | `GET /leave/requests?team=true&from=2026-01-01&to=2026-12-31&limit=100` | 12 | 13 | 300 | within |
| Attendance corrections (HR) | `GET /attendance/corrections?limit=25` | 5 | 6 | 300 | within |
| Timesheet weeks (HR) | `GET /timesheets?limit=25` | 37 | 40 | 300 | within |
| Leave requests (branch HR) | `GET /leave/requests?limit=25` | 28 | 31 | 300 | within |
| Attendance corrections (branch HR) | `GET /attendance/corrections?limit=25` | 28 | 35 | 300 | within |
| Timesheet weeks (branch HR) | `GET /timesheets?limit=25` | 49 | 51 | 300 | within |
| Approvals inbox | `GET /approvals/inbox` | 5 | 6 | 300 | within |
| My notifications | `GET /me/notifications` | 1 | 2 | 300 | within |
| Unread count | `GET /me/notifications/unread-count` | 0 | 2 | 300 | within |
| My leave balances | `GET /me/leave/balances?year=2026` | 2 | 3 | 300 | within |
| My attendance month | `GET /me/attendance/days?month=2026-12` | 5 | 6 | 300 | within |
| My profile | `GET /me/profile` | 1 | 2 | 300 | within |
| Announcements | `GET /announcements` | 1 | 2 | 300 | within |
| Onboarding (HR) | `GET /hr/onboarding` | 20 | 21 | 300 | within |
| Exits (HR) | `GET /hr/exits` | 14 | 16 | 300 | within |
| Payroll runs | `GET /payroll/runs` | 8 | 8 | 300 | within |
| Projects | `GET /projects` | 4 | 6 | 300 | within |
| Help desk queue | `GET /helpdesk/queue` | 3 | 4 | 300 | within |
| Headcount report | `GET /reports/headcount?on=2026-12-19` | 267 | 275 | 300 | report (measured only) |
| Leave report | `GET /reports/leave?from=2026-01-01&to=2026-12-31` | 736 | 760 | 300 | report (measured only) |
| Notification preferences | `PUT /me/notification-preferences` | 1 | 2 | 500 | within |
| Create an employee | `POST /employees` | 2 | 4 | 500 | within |
| Draft an announcement | `POST /hr/announcements` | 3 | 4 | 500 | within |

Before migration 00102 (IMP-225), four HR lists were over target. All-branch HR measured:

- leave requests: p95 1,137 ms;
- team leave: 801 ms;
- attendance corrections: 1,145 ms;
- timesheet weeks: 7,476 ms.

Branch-scoped HR measured 963 ms, 966 ms and 4,950 ms. The cause was row-level security calling its scope functions once per row; 00102 evaluates them once per statement, with no change to who can see what (database test 124).

## Page experience (NFR-04a)

How to run it: `E2E_VITALS=1 npx playwright test e2e/perf-vitals.spec.ts --workers=1` from `apps/web` (the full suite skips it). It uses the production build over the mock API, so server time is not included. Light theme only, two runs on each screen size. CLS is the largest session window, as the web-vitals library defines it. INP is the longest event duration of one interaction: the theme switch, or typing in the directory search.

Targets: LCP at most 2,500 ms, INP at most 200 ms, CLS at most 0.1.

| Page | Size | LCP ms | CLS | INP ms |
| --- | --- | --- | --- | --- |
| Dashboard | desktop | 536–616 | 0.020 | 64 |
| Dashboard | tablet | 464–524 | 0.019–0.065 | 40–48 |
| Dashboard | mobile | 428–440 | 0.000 | 32–56 |
| Directory | desktop | 468–528 | 0.000 | 56 |
| Directory | tablet | 436–452 | 0.014 | 32–40 |
| Directory | mobile | 112–120 | 0.000 | 24–40 |
| Team leave | desktop | 384 | 0.000 | 40–64 |
| Team leave | tablet | 116 | 0.000 | 24–32 |
| Team leave | mobile | 104–112 | 0.000 | 32 |
| My holidays | desktop | 392–416 | 0.000 | 48 |
| My holidays | tablet | 364–368 | 0.000 | 32–48 |
| My holidays | mobile | 316–332 | 0.000 | 16–24 |

Before the fix, the mobile dashboard measured CLS 0.126 to 0.147, which is over target. Two things moved the page:

- the hero's leave and timesheet tiles loaded as bars 24 px shorter than the tiles;
- the role line grew from the company's name to two lines.

The placeholders now take the tile's own box, and on a phone the role line holds two lines from the start.

With three test workers sharing the laptop's CPU, the desktop theme switch measured up to 216 ms INP. With one worker it measures 64 ms, so that reading was contention rather than the page.

## Operational reports (NFR-004, IMP-387), 2026-12-24

Measured by `go test -tags "integration perf" ./internal/perf/ -run TestOperationalReportPerformance`, after migrations 00246 and 00247, on the development laptop. The company has 2,000 people and a year of punches and timesheets. "One branch" is a reader whose grant covers a single branch.

| Report | Request | p50 ms | p95 ms | Verdict (300 ms) |
| --- | --- | --- | --- | --- |
| Attendance, a year, all branches | `/reports/attendance?from=2026-01-01&to=2026-12-31` | 1934 | 2001 | OVER |
| Attendance, a month, all branches | `/reports/attendance?from=2026-03-01&to=2026-03-31` | 246 | 320 | OVER |
| Timesheet hours, a year, all branches | `/reports/timesheet-hours?from=2026-01-01&to=2026-12-31` | 1092 | 1210 | OVER |
| Timesheet hours, a month, all branches | `/reports/timesheet-hours?from=2026-03-01&to=2026-03-31` | 253 | 303 | OVER |
| Utilisation, a year, all branches | `/reports/utilisation?from=2026-01-01&to=2026-12-31` | 2215 | 2501 | OVER |
| Utilisation, a month, all branches | `/reports/utilisation?from=2026-03-01&to=2026-03-31` | 584 | 612 | OVER |
| Attendance, a year, one branch | `/reports/attendance?from=2026-01-01&to=2026-12-31` | 721 | 780 | OVER |
| Attendance, a month, one branch | `/reports/attendance?from=2026-03-01&to=2026-03-31` | 117 | 125 | within |
| Timesheet hours, a year, one branch | `/reports/timesheet-hours?from=2026-01-01&to=2026-12-31` | 379 | 421 | OVER |
| Timesheet hours, a month, one branch | `/reports/timesheet-hours?from=2026-03-01&to=2026-03-31` | 82 | 89 | within |
| Utilisation, a year, one branch | `/reports/utilisation?from=2026-01-01&to=2026-12-31` | 747 | 840 | OVER |
| Utilisation, a month, one branch | `/reports/utilisation?from=2026-03-01&to=2026-03-31` | 206 | 237 | within |
| Billable expenses, a year, all branches | `/reports/billable-expenses?from=2026-01-01&to=2026-12-31` | 28 | 31 | within |
| Assets, a year, all branches | `/reports/assets?from=2026-01-01&to=2026-12-31` | 92 | 99 | within |
| Help desk, a year, all branches | `/reports/helpdesk?from=2026-01-01&to=2026-12-31` | 22 | 25 | within |
| Claims and advances, a year, all branches | `/reports/claims-advances?from=2026-01-01&to=2026-12-31` | 52 | 63 | within |
| Access review, all branches | `/reports/access-review` | 15 | 20 | within |

Before this work, a year of utilisation took 25.6 s, a year of timesheet hours 12.7 s and assets 0.73 s. A year aggregates about 420,000 timesheet entries and a million punches. Getting it under 300 ms needs a maintained weekly summary (KL-180).

## Open

- **NFR-04d:** reports and exports as background jobs.
- **NFR-04e:** the owner's expected scale.
- **KL-180:** the leave report takes about 0.75 s. Year ranges of the attendance, timesheet-hours and utilisation reports take 0.42 to 2.5 s, and the all-branch utilisation month 0.61 s (above).
