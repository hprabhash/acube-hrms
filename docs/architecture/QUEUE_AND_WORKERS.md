# Queue and workers

ADR-009 chose a PostgreSQL-backed queue (River) behind an ACUBE `JobQueue` interface, with no Redis. That decision and its comparison with Redis and cloud queues stand; this page describes the contract.

## Contract

`queue.JobQueue[Tx]` (`apps/api/internal/providers/queue`), where `Tx` is the adapter's transaction type (`pgx.Tx` for River):

- `Enqueue(ctx, Job)` stores a job on its own.
- `EnqueueTx(ctx, tx, Job)` stores it in the caller's transaction, so it exists only if the data change commits. This removes the dual write between the database and the queue, so jobs need no separate outbox.

A `Job` has a kind (`module.action`), the company ID (empty only for platform jobs), JSON-object arguments, an optional run time, the maximum attempts and an optional unique key. `Validate()` enforces these. A `Handler` works one kind.

## Semantics

| Concern              | Rule                                                                                                                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Delivery             | At least once, so handlers are idempotent.                                                                                                                                                      |
| Company context      | The worker binds the job's company ID before touching tenant data, and never infers it (ADR-008).                                                                                               |
| Arguments            | Identifiers only: no secrets and no personal data. The handler loads data under the binding.                                                                                                    |
| Scheduling           | `RunAt` delays a job.                                                                                                                                                                           |
| Uniqueness           | A unique key makes a second enqueue a no-op while the first job is pending, inside or outside a transaction.                                                                                    |
| Retries              | A failed job is retried later with backoff. The fake uses 1, 2, 4 … minutes, capped at one hour; River's own backoff applies in production. These are engineering defaults, not business rules. |
| Permanent failure    | `queue.Permanent(err)` stops retries. The job goes to the dead set, as it does after its last attempt or when no handler exists.                                                                |
| Dead set             | Kept for inspection and retry by an operator (ADR-009).                                                                                                                                         |
| Lease and visibility | River locks a job while it runs (`SKIP LOCKED`) and rescues jobs from crashed workers.                                                                                                          |
| Cancellation         | River can cancel a job that is not running yet. Handlers watch their context.                                                                                                                   |
| Shutdown             | The `worker` command stops fetching, lets running jobs finish within a grace period, then cancels their contexts.                                                                               |
| Concurrency          | Per-queue worker limits, set in configuration.                                                                                                                                                  |
| Metrics              | Jobs enqueued, completed, retried and dead, and queue latency (ADR-011).                                                                                                                        |

## Testing

`queuetest.Run` runs in CI against `queuefake`, a deterministic in-memory queue where the test supplies the clock. The suite covers validation, a single run with company and arguments intact, platform jobs, scheduling, uniqueness, transactional enqueue (no run before commit, none after rollback), retry with backoff, a retry not repeated at the same instant, permanent failure, exhausted attempts, and jobs without a handler.

The River adapter (`apps/api/internal/platform/jobs`, P09) runs the same suite against PostgreSQL in the integration tests: `acube_app` enqueues, and River's own executor, completer and retry policy work each job as `acube_worker` under a stubbed clock (`rivertest`). One contract line was relaxed for it (IMP-046): a duplicate unique enqueue may report no job ID, because `acube_app` holds INSERT only on the queue and cannot read the pending job.

## The River implementation (P09)

| Concern      | Implementation                                                                                                                                                                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema       | Migration 00012 creates schema `river`, owned by `acube_owner`, in River v0.51.2's final form (main migrations 1 to 8 recorded). A test compares it with River's own migrator, object by object, and runs River's `Validate`. River upgrades are new reviewed migrations. |
| Enqueue      | `acube_app`: USAGE on `river`, INSERT on `river_job`, its sequence, and the unique-index predicate function. No SELECT, UPDATE or DELETE. The adapter inserts with `ON CONFLICT DO NOTHING` for unique keys.                                                              |
| Work         | `acube_worker` (one binary, `api worker`): River's tables and the purge functions only. No privilege on company tables, no tenant binding, no DDL, not a member of any role.                                                                                              |
| Company data | A job never runs as the requesting user. When a handler needs the user's authority it calls `app.bind_job` with a one-time job token issued in the enqueuing transaction (`app.issue_job_token`), for a catalogued kind and the user's current permission.                |
| Attempts     | At most 5; a job times out after 60 seconds. River's backoff applies.                                                                                                                                                                                                     |
| Maintenance  | A `maintenance.purge` job every 15 minutes (and at start) deletes expired rate-limit windows, consumed or expired job tokens and expired assertions, in batches. The reindexer is off (`acube_worker` cannot REINDEX).                                                    |
| Logs         | Job ID, kind and attempt only. Arguments, metadata, tokens and error text are dropped, because they can quote data. Queue statistics are logged every minute.                                                                                                             |
| Shutdown     | SIGINT or SIGTERM: stop fetching, 30 seconds for running jobs, then cancel them.                                                                                                                                                                                          |

## Mailer (U-1)

`acube_mailer` works the encrypted outbox (`apps/api/internal/mailer`): `app.mailer_claim_next` claims the oldest row with `SKIP LOCKED`, counts the attempt and sets a 300-second lease; the mailer decrypts the payload with its private OpenPGP key, sends through the email provider with the outbox ID as idempotency key, and `app.mailer_mark_sent` marks it only while the lease holds. A row that fails is claimed again when its lease expires and is marked failed after 5 attempts. The mailer command waits for an email provider (BR-INFRA-001).
