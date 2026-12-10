# P09 proposal: background jobs, the worker role and job tokens

- **Status:** proposed for the owner's approval, 2026-12-10. Nothing in this document is approved or implemented.
- **Sources:** ADR-009 (River behind `JobQueue`, accepted 2026-12-05); TENANT_CONTEXT_DESIGN.md v16 (frozen) §3, §4, §7 and §13; THREAT_MODEL T-O2 and T-O8; SECURITY_CONTROLS "Company boundary"; `prompts/09`; the Prompt 06 owner review package, U-1 and U-14.
- **Why a proposal:** v16 §13 states requirements: job tokens tied to one job and one purpose, short-lived and checked atomically; a separate worker role; tests for replay, queue access and tenant mismatch. It does not state a mechanism. Every tenant policy is `TO acube_app`, and `app.tenant_bindings` requires a user and a session. A worker binding therefore touches the tenant boundary, and changes to it have gone through reviewed proposals the owner approved (Stage D r1 to r5). Implementation waits for approval (IMP-044).

## 1. What needs a worker today

| Use (prompts/09)                                                 | Approved?                                             | Needs the worker?                                           |
| ---------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------- |
| Invitation and second-admin email (outbox)                       | Writers approved; the claim protocol is **not** (U-1) | Yes, through `acube_mailer` (v16 §11.6), not the job worker |
| Password-reset email                                             | No outbox kind (U-14)                                 | Blocked                                                     |
| Exports                                                          | D11 limits not approved                               | Later                                                       |
| Purging finished rate-limit windows, expired consumed assertions | Mechanism approved (00010); owner-only functions      | Yes: a scheduled job                                        |
| Attendance, leave, payroll, PDFs, reminders                      | Reserved modules                                      | No                                                          |

So the first jobs are maintenance. No tenant job is needed until exports, or until a reserved module is approved.

## 2. Recommended design (DEFAULTS, for approval)

**D-1. Two runtime roles, not one.**

- `acube_worker` (new) runs River and the maintenance jobs. It has no tenant-table privileges, appears in no tenant policy, and is outside the app, auth and platform grants (v16 §13).
- `acube_mailer` (v16 §11.6) stays separate and waits for U-1.

**D-2. River's tables in their own schema, `river`, owned by `acube_owner`.**

- `acube_worker` gets the privileges River needs on that schema only.
- `acube_app` gets INSERT on `river.river_job` only, so the API can enqueue in the same transaction as its data change (ADR-009). It cannot read, update or delete jobs.
- River's migrations become goose migrations pinned to River v0.51.2, and the catalogue tests cover them.

**D-3. Maintenance jobs call owner-defined functions granted to `acube_worker` alone.** Examples are `app.rate_limit_purge` and a new purge of expired consumed assertions. These jobs take no tenant: they bind nothing and touch no tenant row.

**D-4. Tenant jobs, when the first one is approved (exports), bind through a job token.**

- `app.issue_job_token(p_kind text, p_purpose text) RETURNS text` is granted to `acube_app`. It runs inside a bound session and takes the company and user from `app.current_binding()`, never from arguments. It generates 32 random bytes in the database, stores only the hash with the kind, purpose, company, user and an expiry from a new approved parameter `job_token_seconds`, and returns the token. The token goes into the job's arguments, enqueued in the same transaction.
- `app.bind_job(p_token text, p_kind text, p_purpose text)` is granted to `acube_worker`.
  - It has the same first-statement guard as `bind_session` (ACB01).
  - It consumes the token atomically (`UPDATE … SET consumed_at = now() WHERE hash = … AND consumed_at IS NULL AND expires_at > now() AND kind = p_kind AND purpose = p_purpose RETURNING …`).
  - It checks that the company and user are still active.
  - It writes a binding row marked as a job binding.
- Per-kind definer functions, granted to `acube_worker`, read through that binding. No tenant policy gains the worker.
- **Replay:** a consumed token fails. **Tenant mismatch:** the company comes only from the token row. **Queue access:** a token is useless without `acube_worker` and the right kind and purpose.
- **Known limit (v16 §13):** the worker reads the whole queue, so a compromised worker can bind any company with a pending job.

**D-5. Retry policy.**

- Maximum attempts: 5. Exponential backoff with jitter (River's default curve).
- Timeout: 60 seconds per job by default; per kind in the job catalogue.
- Failed jobs stay in River's discarded state for inspection. A tenant job's token is single-use, so a retry needs a new token: the handler is idempotent, and a retry re-issues the token through a new job.

**D-6. Worker process.**

- The `worker` command of the same binary (ADR-001), with graceful shutdown (River `StopAndCancel` after a grace period) and a concurrency limit per queue.
- Health and metrics: queue depth, lag, failures and retries (ADR-011).
- Safe logs: job kind and ID only, never arguments, because a token is in the arguments.

**D-7. Notifications.** In-app notifications stay first-class and are written synchronously in the business transaction (existing `inapp` provider). Email is an outbox channel. "Delivered" is recorded only when the provider confirms.

## 3. Decisions needed from the owner

1. Approve or amend D-1 to D-7.
2. A value for `job_token_seconds`. **Recommendation only:** 3,600 seconds, enough for queue lag and retries within an hour.
3. U-1 (the outbox claim, lease and delivery protocol). The mailer and every email depend on it. A separate proposal can follow if the owner wants one.
4. U-14 (a password-reset outbox kind).

## 4. Tests that would come first (v16 §14 order)

Each attack test is first shown to succeed against the schema without the change, then to fail after it:

- `acube_app` reading, updating or deleting River jobs;
- `acube_worker` reading any tenant table;
- replaying a consumed job token;
- binding with another kind or purpose;
- binding a suspended company;
- binding outside the first statement;
- a token whose company differs from the job's claimed company.

Positive tests: enqueue in the same transaction as a data change (rolled back together); a maintenance job purging finished windows.

## Status addendum (2026-12-10)

Approved by the owner on 2026-12-10 (IMP-045) and implemented the same day (IMP-046). The proposal text above is unchanged. Where the implementation chose a mechanism the proposal left open, IMP-046 records it as an INTERPRETATION or DEFAULT. Open items: KL-39 to KL-44.
