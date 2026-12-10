# Provider contracts

ACUBE's application code depends on interfaces it owns. Vendor SDKs live only inside adapters, and no vendor request or response type crosses an adapter boundary (Prompt 17). Every adapter passes a shared contract-test suite; CI runs the suites against fakes or local adapters, and each vendor adapter runs the same suite against its sandbox before it is enabled.

Code: `apps/api/internal/providers/` (Go module `github.com/hprabhash/acube-hrms/apps/api`, standard library only).

| Capability       | Contract                              | Contract tests          | CI adapter                                       | Production adapter                                   | Detail                                                                   |
| ---------------- | ------------------------------------- | ----------------------- | ------------------------------------------------ | ---------------------------------------------------- | ------------------------------------------------------------------------ |
| Sign-in (OIDC)   | `identity.Provider`                   | `identity/identitytest` | `identity/identityfake`                          | Google OIDC: not built yet (KL-28)                   | [AUTHENTICATION_AND_GOOGLE_LOGIN.md](AUTHENTICATION_AND_GOOGLE_LOGIN.md) |
| Email            | `email.Sender`, `email.DeliveryState` | `email/emailtest`       | `email/emailfake`                                | SES or Resend: not built yet (KL-28)                 | [EMAIL_PROVIDERS.md](EMAIL_PROVIDERS.md)                                 |
| Notifications    | `notify.Channel`                      | `notify/notifytest`     | `notify/inapp` (memory)                          | In-app (PostgreSQL) and email channels: Prompt 09    | [NOTIFICATIONS.md](NOTIFICATIONS.md)                                     |
| Background jobs  | `queue.JobQueue[Tx]`, `queue.Handler` | `queue/queuetest`       | `queue/queuefake`                                | River on PostgreSQL (ADR-009): not built yet (KL-28) | [QUEUE_AND_WORKERS.md](QUEUE_AND_WORKERS.md)                             |
| Object storage   | `storage.Storage`                     | `storage/storagetest`   | `storage/storagelocal` (filesystem, signed URLs) | AWS S3 (ADR-010): not built yet (KL-28)              | [OBJECT_STORAGE.md](OBJECT_STORAGE.md)                                   |
| Malware scanning | `scan.Scanner`                        | `scan/scantest`         | `scan/scanfake` (EICAR only)                     | Not chosen (D8 proposal)                             | [OBJECT_STORAGE.md](OBJECT_STORAGE.md)                                   |

The provider matrix, with alternatives, limits and configuration, is in [`.project/provider-matrix.md`](../../.project/provider-matrix.md).

## Rules for every contract

1. **Minimal and capability-based.** A contract names what ACUBE needs, not what a vendor offers. A new method needs a caller.
2. **Errors are mapped.** Each package defines its errors (`ErrInvalid…`, `ErrTransient`, `ErrPermanent`, `ErrUnavailable` and capability-specific ones). Adapters map vendor errors onto them; callers use `errors.Is`. Only transient errors are retried.
3. **Validation before any call.** Each request type has `Validate()`. An invalid request never reaches a vendor.
4. **Idempotency.** Email has an idempotency key per outbox row; notification channels are idempotent per notification ID; jobs have unique keys and at-least-once delivery, so handlers are idempotent.
5. **Context and timeouts.** Every call takes a `context.Context`. A cancelled or timed-out call returns an error, never a success or a verdict. Proposed engineering defaults: 10 s for an outbound provider call and 30 s for a scan; these are not business rules and are set in configuration.
6. **No personal data in logs or correlation.** `email.Message.String()` omits the address and template data; correlation fields hold identifiers only; job arguments hold identifiers only.
7. **Company context is explicit.** Storage keys carry the company ID and copies never cross companies; jobs carry the company ID, and the worker binds it before touching tenant data (ADR-008).
8. **Configuration is deployment-level.** Providers are chosen by typed configuration validated at startup (`.env.example` lists the variables, with placeholders only). A client can never name a provider or an endpoint. Per-company providers are not supported; if a real requirement appears, their secrets go in a managed secret store, never in PostgreSQL as plaintext.
9. **Fakes never ship.** Fakes and the local storage adapter are for development and tests. Production configuration must select a real adapter, and startup refuses a fake (to be enforced by the configuration loader, Prompt 07).

## Rate limits, quotas and data residency

Provider rate limits and quotas depend on the account and region chosen at the hosting decision (BR-INFRA-001, ADR-003, ADR-012). They are not invented here. Data residency follows the same decision.

## Verification

`go test ./...` in `apps/api` runs every contract against its CI adapter. Mutation checks (IMP-030 evidence) confirmed that removing any guarded rule (PKCE, nonce, audience, single-use codes, redirect allowlist, header-injection checks, checksum, expiry, signature, same-company copy, backoff, permanent failure, transactional enqueue, state transitions) makes a test fail. Three mutants were equivalent and are recorded in the evidence.
