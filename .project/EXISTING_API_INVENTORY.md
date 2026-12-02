# Existing API Inventory

Checked on 2026-12-02.

## Result

- `FACT` This repository has no HTTP API, route handlers, OpenAPI contract or generated client.
- `FACT` `docs/reference/legacy/api/` is empty. No legacy endpoints, request formats, authentication or error behaviour are documented.
- `QUESTION` REF-001: it is not known whether documentation or source code exists, or whether any other system uses the legacy API.

No legacy API behaviour has been inferred or assumed.

## Indirect evidence

`FACT` The legacy schema has 17 stored procedures. They show some database operations the old application could call. They do not describe an API. They are listed in [DATABASE_INVENTORY.md](DATABASE_INVENTORY.md).

## Integrations named in the design

`SOURCE` `docs/reference/design/06-modules/settings-and-admin.md` and `attendance.md` name these. No contracts, credentials or existing connections were found.

| Integration                    | Stated purpose                                                     |
| ------------------------------ | ------------------------------------------------------------------ |
| Microsoft 365                  | Single sign-on. See AUTH-001.                                      |
| eSSL biometric devices         | Attendance punches every 5 minutes                                 |
| HDFC bank file                 | Salary payment file                                                |
| TRACES                         | Listed in the integrations page; purpose not described in the spec |
| Teams, Slack, Google Workspace | Teams is used for notifications; the others are only listed        |
| Jira Cloud                     | Future or optional only. Timesheet references are typed by hand.   |

`QUESTION` Which of these are needed in the first release is undecided. Prompt 02 should record them as requirements to confirm.
