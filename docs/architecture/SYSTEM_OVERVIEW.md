# System Overview

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03), for the project owner's review
- **Decisions:** [ADR index](../../.project/decisions/README.md)

## 1. Purpose

ACUBE HRMS is a multi-tenant HR system. Each customer company is a tenant; each user belongs to one tenant; platform administrators manage tenants. Requirements are in [the PRD](../product/PRD.md).

## 2. Containers

```mermaid
flowchart LR
  U[Browser: employees, managers, HR, admins] -->|HTTPS| W[Next.js web app<br/>apps/web]
  W -->|/api/* forwarded, Server Component calls| A[Go API<br/>apps/api: api]
  A --> P[(PostgreSQL 18)]
  A --> S[(Object storage<br/>S3)]
  K[Go worker<br/>apps/api: worker] --> P
  K --> S
  K --> E[Email provider<br/>SES or Resend]
  A -->|OIDC| G[Google identity]
  A -. telemetry .-> O[OpenTelemetry backend]
  K -. telemetry .-> O
```

| Container         | Technology                                                  | Responsibility                                                                                                                                                                 |
| ----------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Web app           | Next.js 16 App Router, React 19, the approved design system | Renders screens. Server Components by default, Client Components only for interactive parts. Forwards API calls. Holds no business rules and makes no authorization decisions. |
| API               | Go 1.27, Chi, pgx and sqlc                                  | All business logic, authentication, authorization, tenant isolation, audit. Serves the OpenAPI contract under `/api/v1`.                                                       |
| Worker            | Same Go binary, `worker` command, River                     | Emails, reminders, scheduled jobs, exports.                                                                                                                                    |
| Database          | PostgreSQL 18, managed                                      | System of record, including sessions, jobs, audit and notification intent.                                                                                                     |
| Object storage    | S3-compatible, private                                      | Documents, proofs, photos, exports.                                                                                                                                            |
| Email provider    | SES first, Resend second, behind `EmailSender`              | Delivery of email notifications.                                                                                                                                               |
| Identity provider | Google OpenID Connect behind `IdentityProvider`             | Proves who a user is. Grants nothing.                                                                                                                                          |

## 3. Principles

1. **The API is the authority.** The web app shows what the API allows; the API checks every request again.
2. **Tenant from the session, never from the client** (ADR-008).
3. **One transaction for one business action**, including its audit record, notification intent and queued jobs.
4. **Contract first.** OpenAPI is written before handlers; the TypeScript client is generated (ADR-006).
5. **Vendors behind ACUBE interfaces** (identity, email, storage, queue), each with a fake for tests (Prompt 17).
6. **No business rule without approval.** Modules whose rules are not approved stay `Blocked` (`.project/BUSINESS_RULE_DECISIONS.md`).
7. **No microservices** until a measured need (ADR-001).

## 4. Request lifecycle

1. The browser sends a request to the web origin with the session cookie.
2. Next.js forwards `/api/*` to the API, or a Server Component calls the API with the cookie.
3. API middleware: request ID, rate limit, session lookup, CSRF and origin check for unsafe methods, tenant resolution from the user, then a database transaction with `app.tenant_id` set.
4. The handler validates input against the generated types and calls an application use case.
5. The use case checks permission and scope with the module's policy, runs domain logic, writes through the store, records audit, records notification intent and enqueues jobs in the same transaction.
6. Commit. The response follows the error and pagination conventions set in Prompt 05.

## 5. Related documents

- [Module boundaries](MODULE_BOUNDARIES.md)
- [Data flows](DATA_FLOWS.md)
- [Security boundaries](SECURITY_BOUNDARIES.md)
- [Deployment topology](DEPLOYMENT_TOPOLOGY.md)
- [Architecture baseline](../../.project/ARCHITECTURE_BASELINE.md)
