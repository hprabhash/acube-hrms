# ADR-009: Queue and background jobs

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03, awaiting the project owner's approval at the architecture gate)
- **Deciders:** Project owner

## Context

Background work includes emails, reminders, scheduled notifications, exports and later payroll runs. `prompts/17` asks to compare a PostgreSQL-backed queue with a Redis-backed one, pick one default, keep transactional enqueue and avoid running both.

## Options

1. **PostgreSQL-backed queue with River** (`riverqueue/river`, v0.51.2, 2026-11-09, MPL-2.0). Jobs are rows, so a job is enqueued in the same transaction as the data change.
2. **Redis-backed queue** (for example asynq). Lower latency and higher throughput, but another service to run, and enqueueing after a database commit can lose jobs unless an outbox is added.
3. **A cloud queue** (SQS) with an outbox table.

## Decision

Option 1, River, behind an ACUBE `JobQueue` interface (Prompt 17). The worker is the `worker` command of the same binary (ADR-001). Redis is not introduced.

## Rationale

Expected volume is small (hundreds of employees per tenant). Transactional enqueue removes the dual-write problem without a separate outbox for jobs. No extra infrastructure.

## Consequences

- River is pre-1.0. Wrapping it behind `JobQueue` limits the cost of a change. Pin the version and read release notes on upgrade.
- Job handlers must be idempotent: a job can run more than once.
- Notification intent is stored in its own table first; the email job only delivers it, so a failed channel never loses the notification.
- Failed jobs stay visible for inspection and retry from an admin screen or command.

## Security

Every job's arguments include the tenant ID, and the handler sets the tenant scope before touching data (ADR-008). Job arguments must not contain secrets or more personal data than needed.

## Performance

River uses `LISTEN/NOTIFY` and `SKIP LOCKED`, which suits this volume. Revisit if job throughput reaches thousands per second or job tables hurt database performance.

## Revisit when

Measured job volume or latency needs exceed PostgreSQL; or River's licence or maintenance changes.
