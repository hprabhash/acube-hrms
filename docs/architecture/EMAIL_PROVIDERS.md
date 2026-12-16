# Email providers

## Contract

`email.Sender.Send(ctx, Message) (Result, error)` (`apps/api/internal/providers/email`).

- **Message:** one recipient (so an address is never disclosed to another person), a template ID, a locale (`en`, `ta`, …), template data, an idempotency key and correlation identifiers. `Validate()` refuses a missing or malformed key, address, template or locale; CR, LF or NUL in the name or address (header injection); and personal data in correlation fields.
- **Attachments:** none. Payslips and documents are sent as links into the application, never as attachments, so a file is always behind an authorization check.
- **Result:** the provider's message ID and `StatusAccepted`. Acceptance is never delivery.
- **Errors:** `ErrTransient` (retried with backoff), `ErrPermanent` and `ErrSuppressed` (not retried), `ErrInvalidMessage`.

## Asynchronous delivery

1. The application writes the email intent to an encrypted outbox in the same transaction as the change. Account emails (invitation, reset, two-step) already use `app.auth_email_outbox` (migration 00008, written by the 00009 functions). Notification emails will use the same pattern (Prompt 09).
2. A worker claims the row, renders the template and calls `Send` with the row's idempotency key.
3. The row's state follows `email.DeliveryState`. The outbox has no state columns yet; they are added with the mailer worker (Prompt 09), which stores this model:

| State        | Set by                    | Meaning                                  |
| ------------ | ------------------------- | ---------------------------------------- |
| `queued`     | the application           | in the outbox                            |
| `accepted`   | the send call             | the provider took the message            |
| `delivered`  | a verified provider event | the provider confirmed delivery          |
| `bounced`    | a verified provider event | the provider reported a bounce           |
| `failed`     | the worker                | a permanent error, or retries exhausted  |
| `suppressed` | the worker                | the recipient is on the suppression list |

`email.Advance` allows only these transitions: queued to accepted, failed, suppressed, delivered or bounced (an event can arrive before the send call returns); accepted to delivered, bounced or failed. Final states do not change, and a repeated event is a no-op. A late or out-of-order event is ignored and logged.

## Provider events

Bounce, complaint and delivery events reach a webhook endpoint. The adapter verifies the provider's signature before anything is recorded; an unsigned or wrongly signed event is refused. A hard bounce or a complaint adds the address to the suppression list; later sends to it return `ErrSuppressed`.

## Provider selection

Deployment-wide, chosen by configuration. No product requirement justifies per-company providers. The sender domain must be verified with SPF, DKIM and DMARC before production use.

### SMTP (IMP-172, IMP-173)

The owner chose standard SMTP for the first release (2026-12-16, item 20). `providers/email/smtp` is a standard-library adapter: `ACUBE_EMAIL_PROVIDER=smtp` with the `ACUBE_SMTP_*` values (see `.env.example`). It requires TLS 1.2 or later with a verified certificate, either STARTTLS (587; a server that does not offer it is refused, never downgraded) or implicit TLS (465); authenticates with AUTH PLAIN over TLS only; times out after 30 seconds; and sends plain UTF-8 text, quoted-printable, with no HTML and no attachment. The `Message-ID` comes from the outbox ID, so a repeated send is the same message. A header holding CR, LF or NUL is refused. The From address is the company's only at a domain in `ACUBE_SMTP_FROM_DOMAINS`, otherwise the deployment's; the envelope sender is always the deployment's. Errors carry a stage and an SMTP code (such as `rcpt_550`), never the server's text or a credential: a 5xx at RCPT or DATA is permanent, everything else transient.

The API process runs the mailer when SMTP is set up, connected as `acube_mailer`. With several API replicas, only the one holding the mailer's PostgreSQL advisory lock sends, so the rate below is the deployment's. It spaces sends by `ACUBE_SMTP_MAX_PER_MINUTE`, records a failure under the claim's lease (`app.mailer_mark_failed`: 1, 5, 30 or 120 minutes of backoff; a permanent failure or the fifth attempt is dead-lettered with its reason code) and reads the company's sender under the lease (`app.mailer_sender_of`). Each company's notification email stays off until its org admin sends a test email the server accepts and turns sending on (Admin › Integrations › Email sending). SMTP reports acceptance only: `delivered` and `bounced` are never set (KL-108). Tests use an in-process sink (`smtp/smtptest`); nothing leaves the machine.

The SES and Resend adapters are not built (KL-28): the choice follows the hosting decision (BR-INFRA-001), and their contract runs need a sandbox account. Each will run `emailtest.Run` against its sandbox, and its webhook verification will be tested with the provider's signed test events. Rate limits and quotas belong to the provider account and are not invented here.

## Testing

`emailtest.Run` runs in CI against `emailfake`, which validates, deduplicates by idempotency key, models suppression and fails on demand. `state_test.go` covers every allowed and refused transition.
