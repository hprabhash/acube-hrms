# Module Boundaries

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03), for the project owner's review
- **Decision:** [ADR-001](../../.project/decisions/ADR-001-modular-monolith.md)

## 1. Layers inside a module

Each module is a package tree under `apps/api/internal/modules/<module>/`.

| Layer       | Folder    | Contains                                                                                       | May depend on                                                                         |
| ----------- | --------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Transport   | `http/`   | Handlers implementing the generated OpenAPI interface; request and response mapping            | Application layer of the same module                                                  |
| Application | `app/`    | Use cases, permission checks through the module's policy, transactions, calls to other modules | Domain, store interfaces, other modules' exported `app` interfaces, platform packages |
| Domain      | `domain/` | Entities, value objects, rules and state machines. No SQL, no HTTP                             | Shared kernel only                                                                    |
| Store       | `store/`  | sqlc queries and generated code, implementing store interfaces                                 | Domain, database packages                                                             |

Rules:

- Business logic is never in handlers. Database details are never in the domain.
- Interfaces are declared where they are used, only where they serve testing or replaceable infrastructure.
- A module exposes one public surface: its `app` package's exported service interface and data types. Other modules never import its `domain`, `store` or `http`.
- No import cycles. A golangci-lint `depguard` rule and an architecture test fail the build on a forbidden import.

## 2. Shared packages

| Package                                   | Purpose                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `internal/platform/tenancy`               | Tenant context type, transaction helper that sets `app.tenant_id`                                 |
| `internal/platform/authz`                 | Permission codes, scope types, the policy interface                                               |
| `internal/platform/db`                    | pgx pool, transaction runner                                                                      |
| `internal/platform/httpx`                 | Middleware, error mapping, request ID                                                             |
| `internal/platform/clock`, `ids`, `money` | Time source, UUIDs, decimal money type                                                            |
| `internal/providers/...`                  | `IdentityProvider`, `EmailSender`, `ObjectStorage`, `JobQueue` contracts and adapters (Prompt 17) |

Shared packages never import business modules.

## 3. Modules

| Module          | Owns (data and behaviour)                                                                     | Depends on                                   | Requirement prefixes |
| --------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------- | -------------------- |
| `platform`      | Tenants, licences, platform admins, platform audit                                            | —                                            | PLAT                 |
| `identity`      | Users, credentials, Google identities, sessions, two-step verification, invitations, recovery | platform                                     | AUTH                 |
| `access`        | Roles, permissions, role assignments, branch scope                                            | identity                                     | RBAC                 |
| `organization`  | Branches, departments, designations, org settings, employee ID sequence, holiday calendars    | platform                                     | ORG, HR-015          |
| `people`        | Employee records, lifecycle, reporting lines, documents, bank details, profile changes        | organization, access, identity               | HR, PORT             |
| `approvals`     | Approval routes, requests, steps, decisions, delegation                                       | people                                       | APR                  |
| `attendance`    | Check-ins, regularisation, shifts                                                             | people, organization, approvals              | ATT                  |
| `leave`         | Leave types, balances, requests                                                               | people, organization, approvals              | LVE                  |
| `projects`      | Clients, projects, assignments                                                                | people                                       | PRJ                  |
| `timesheets`    | Timesheet entries and submissions                                                             | projects, approvals                          | TIME                 |
| `assets`        | Assets, custody, licences, maintenance                                                        | people, approvals                            | AST                  |
| `payroll`       | Salary structures, payroll runs, payslips (blocked)                                           | people, attendance, leave                    | PAY                  |
| `tax`           | Tax declarations and proofs (blocked)                                                         | payroll                                      | TAX                  |
| `loans`         | Loans and advances (blocked)                                                                  | payroll, approvals                           | LOAN                 |
| `claims`        | Reimbursements (blocked)                                                                      | payroll, approvals                           | CLM                  |
| `notifications` | Notification intent, in-app inbox, preferences, delivery attempts                             | identity                                     | NOTIF                |
| `audit`         | Tenant audit records and queries                                                              | —                                            | AUD                  |
| `reporting`     | Read-only reports and exports                                                                 | Read interfaces of the modules it reports on | RPT                  |

Cross-cutting modules (`audit`, `notifications`) are called by every module and depend on no business module.

## 4. Patterns across modules

- **Approvals without cycles.** `approvals` knows nothing about leave or timesheets. A module registers an approval type and a handler interface; when a decision is made, `approvals` calls the registered handler in the same transaction. The owning module depends on `approvals`, never the reverse.
- **Audit.** Each use case calls `audit.Record` inside its transaction, so an action and its audit record commit together.
- **Notifications.** Use cases call `notifications.Publish` with an intent inside the transaction. Delivery happens later in the worker.
- **Reporting** reads through exported read interfaces or dedicated read-only queries with the same tenant scope. It never writes.
- **No shared tables.** Each table has one owning module. Others read through that module's interface.

## 5. Not modules

Task management, Kanban, sprints, Gantt charts, milestones, collaboration and Jira integration are out of scope (`SCOPE-001`). A Jira key is a plain text field on a timesheet entry.
