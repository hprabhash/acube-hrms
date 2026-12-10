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

The River adapter is not built yet (KL-28). It will run the same suite against the local PostgreSQL test database, as part of the worker slice (Prompt 09).
