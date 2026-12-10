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

The SES and Resend adapters are not built yet (KL-28): the choice follows the hosting decision (BR-INFRA-001), and their contract runs need a sandbox account. Each will run `emailtest.Run` against its sandbox, and its webhook verification will be tested with the provider's signed test events. Rate limits and quotas belong to the provider account and are not invented here.

## Testing

`emailtest.Run` runs in CI against `emailfake`, which validates, deduplicates by idempotency key, models suppression and fails on demand. `state_test.go` covers every allowed and refused transition.
