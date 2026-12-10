# Notifications

## Intent first, delivery second

1. The application stores the notification (company, recipient user, template, locale, identifier data) in PostgreSQL, in the same transaction as the change that caused it.
2. In that transaction it enqueues one delivery job per enabled channel (`queue.JobQueue.EnqueueTx`), so there is no notification without its jobs and no job for a rolled-back change.
3. Each job calls a `notify.Channel`. A channel failure is retried (`ErrTransient`) or ends in the dead set (`ErrPermanent`, or attempts exhausted). The stored notification is never lost.

## Contract

`notify.Channel` (`apps/api/internal/providers/notify`): `Name()` and `Deliver(ctx, Notification) (Receipt, error)`. Delivery is idempotent per notification ID. `Notification.Validate()` requires UUIDs for the notification, company and user, a template ID, a locale and identifier-only data keys.

## Channels

| Channel             | First release | Notes                                                                                                                          |
| ------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| In-app              | Yes           | The stored row is the delivery. It has read, unread and read-at state, and is read under the company binding.                  |
| Email               | Yes           | Through the mail outbox ([EMAIL_PROVIDERS.md](EMAIL_PROVIDERS.md)).                                                            |
| SMS, WhatsApp, push | No            | Future optional channels. They are not dependencies of the first release, and adding one needs consent and legal-basis review. |

## Preferences and policy

A user's channel preferences and a company's policy decide which channels get a job. Which notifications are mandatory and which a user may turn off is a business rule that has not been decided; it is not invented here. Quiet hours are not built, because no requirement asks for them. Deduplication uses the notification ID and the jobs' unique keys. Templates are localized (English and Tamil first).

## Status

The contract, its suite (`notifytest`) and an in-memory in-app channel exist. The PostgreSQL notification store, read state and the email channel belong to the notification slice (Prompt 09).
