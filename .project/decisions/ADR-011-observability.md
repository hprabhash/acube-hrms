# ADR-011: Observability

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03, awaiting the project owner's approval at the architecture gate)
- **Deciders:** Project owner

## Context

The non-functional requirements set latency targets and ask for traces, metrics and logs without personal data leaking. The backend tooling is not chosen and costs money.

## Options

1. **OpenTelemetry** for traces and metrics (`opentelemetry-go` v1.48.0), standard `log/slog` for structured logs, exported over OTLP to a backend chosen later.
2. **A vendor SDK** (Datadog, New Relic) directly in code.
3. **Logs only.**

## Decision

Option 1. Next.js uses its built-in `instrumentation.ts` hook with OpenTelemetry. The collector and backend (for example Grafana Cloud, AWS CloudWatch or a self-hosted stack) are chosen with the hosting decision.

## Rationale

Vendor-neutral, so the backend can change without touching application code. `slog` is in the standard library.

## Consequences

- Every request gets a request ID returned in a response header and in error responses, so support can trace a problem.
- Logs carry tenant ID, user ID and request ID, never names, emails, phone numbers, bank, tax or identity numbers. A redaction layer and a test enforce this.
- The audit log is not the application log. Audit records are business data in PostgreSQL (ADR-008), kept and protected separately.

## Security

Telemetry must not contain request bodies, cookies or tokens. Access to the telemetry backend is restricted like production data.

## Performance

Trace sampling is configurable; start at 100% in staging and a lower rate in production.

## Revisit when

The hosting choice provides a better-integrated option, or telemetry cost becomes significant.
