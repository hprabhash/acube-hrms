# ADR-014: Scheduled report attachments under the recipient's own access

- **Date:** 2026-12-24
- **Status:** Proposed. It implements owner decision D-40 (2026-12-23, option B) and waits for the owner's review. Codex is unavailable until 11 Jan 2027, so it has a written self-review only (CODE_REVIEW_LOG, Z-92a2).
- **Deciders:** the project owner (D-40); the agent proposes the design.
- **Relates to:** KL-159, Z-40e1 (IMP-338), D-30 (1), (2) and (4), rule 11.5, `docs/security/TENANT_CONTEXT_DESIGN.md` v16 (frozen), ADR-008, ADR-009.

## Context

A saved report's schedule (IMP-180, Z-40e1) tells each recipient by notice and email, with a link to the report and never the figures. D-30 (2) lets an aggregate report's schedule choose CSV, Excel or PDF, while the org admin's switch is on. D-40 (option B) decides who gets the file:

- a recipient whose roles need two-step verification always gets the link, never the file, and the scheduled job builds no access for them;
- a recipient who needs no two-step verification gets the file, built under their own access when it is sent (D-30).

Today a report runs only in an `acube_app` transaction bound to a sign-in session. Its row policies and scope functions read `app.tenant_bindings`, whose `session_id` is required. The worker binds `acube_worker` job tokens, which have no rights on the report tables. The SMTP adapter sends no attachments, and outbox payloads are encrypted to the mailer's key.

## Options

1. **The worker reads the report tables as a definer.** This skips row security and the recipient's scope, so a file could hold rows the recipient may not see. Rejected.
2. **A delivery session per recipient and send** (chosen). A sessions row whose purpose is `report_delivery` is bound only by a dedicated binding function. Normal sign-in binding refuses it. It lives for minutes and is used once. The report then runs through the same code and policies as an on-demand export.
3. **Attach nothing and keep the link** (option A of D-40). The owner did not choose it.

## Decision

Implemented in migration 00237 (Z-92a2).

- **Sessions purpose.** `sessions.purpose` is `web` (every existing and new sign-in) or `report_delivery`.
  - `app.bind_session` binds only `web` sessions, so a delivery token can never sign in over HTTP.
  - The live session lists (a user's own, and the company's `app.list_live_sessions`) show only `web` sessions. Delivery sessions end when their file or link is queued, or by their 10-minute lifetime.
- **Delivery rows.** When a due schedule has a file format and the company switch is on, `app.report_schedules_run` (acube_worker) does two things for each recipient of an aggregate report who needs no two-step verification (`app.user_is_privileged` is false):
  - it records a `report_deliveries` row in place of the link email;
  - it records the notice as before.
  Every other recipient gets the link email at once. No runtime role can read or write `report_deliveries`; only the functions below touch it.
- **Delivery runner.** It runs in the worker, after the scheduled report job. Only the worker can mint a delivery session, so the API's role alone can never act as a user. The worker reaches the report tables only through a second, optional `acube_app` connection (`ACUBE_DB_APP_URL` in the worker's settings). Without that connection every delivery goes as the link.
  1. As acube_worker, it claims a row with `app.claim_report_delivery()`, which is granted to acube_worker only. That function creates the recipient's delivery session:
     - 32 random bytes as hex, with only the hash stored;
     - a 10-minute lifetime;
     - never MFA-verified.
     The raw token is returned once. A claim not finished in 15 minutes may be claimed again. After three claims, the link goes.
  2. Over the `acube_app` connection, in a fresh transaction, it binds that session with `app.bind_report_delivery(token)`. The function binds nothing if the session is not a claimed, unbound delivery session, or if:
     - the user is no longer active;
     - their access has ended;
     - any of their roles now needs two-step verification;
     - they no longer see the saved report.
  3. In the same transaction, it runs the saved report through the existing export code (`reports.ScheduledFile`). That code needs `reports.export` (D-08) and an aggregate report (D-30 (2)), and applies the recipient's own permissions, branch scope and row policies, as for their own export.
  4. It hands the bytes to `app.queue_report_file(delivery, file name, media type, bytes)`. That function checks:
     - that the binding is the delivery's own;
     - that the file's type and extension match the schedule's format;
     - that the file is at most 5 MiB.
     It then encrypts the notice's text and the file to the mailer's key into a `notification` outbox row, so the company's switches and the recipient's email choices still apply when it is sent. Finally it ends the session and writes the audit.
  5. When the file cannot be sent, the worker calls `app.report_delivery_link_only(delivery, reason)` (acube_worker only), which queues the link email instead. The reasons:
     - `refused`: binding refused;
     - `no_export`: no export permission;
     - `too_large`;
     - `not_configured`;
     - `failed`.
- **Mailer.** `email.Message` gains attachments: a name, a media type and bytes. The rules:
  - only the `report_file` template may carry one, and at most one;
  - the file must be a CSV, Excel or PDF file of at most 5 MiB, with a safe name;
  - no other email ever carries a file, so a payslip email still only says it is ready (owner item 27).
  The mailer recognises the file in a notification row's decrypted payload. The SMTP adapter writes `multipart/mixed` MIME, with the text first and the file in Base64. The payload stays encrypted at rest, and logs never carry it.
- **Audit.** `app.queue_report_file` audits each file sent as `report.schedule_file_sent`, a database-only name, against the saved report, with the recipient as actor and the format, file name and size. Never the figures.

## Rationale

The file holds exactly what the recipient could export themselves at that moment, because it is built by the same code under the same row policies with their own binding. A recipient who needs two-step verification never has a binding created for them, as D-40 requires. The delivery token never leaves the server, is used once, lives for minutes and cannot bind an HTTP request.

## Consequences

- `app.tenant_bindings` and the frozen v16 binding rules are unchanged. The delivery binding writes the same row shape with a real session id.
- The worker holds an `acube_app` connection, in addition to its own, when `ACUBE_DB_APP_URL` is set for it (`infra/aws/secrets.tf` passes it). With it, the worker can bind a delivery session it minted; any other `acube_app` use still needs a sign-in session.
- Mail carries report data as an attachment. This is allowed only for non-privileged recipients and aggregate reports, with the org admin's switch on, as D-30 (2) and D-40 decided.

## Security

Threat-model additions (`docs/security/THREAT_MODEL.md`, Z-92a2):

- **Token theft.** A delivery token never leaves the worker's memory. `bind_session` refuses it, it binds once and it expires in 10 minutes. Only acube_worker can mint one, so a compromised API process cannot create a session for anyone.
- **Worker compromise.** A compromised worker holding both connections could mint a delivery session for a non-privileged recipient and read what that recipient may read. It could never do so for a recipient who needs two-step verification, nor for anyone in another company. This is accepted for D-40 and recorded in the threat model.
- **Privilege drift.** Two-step need, status and access are checked again when the delivery binds, not only when the row is queued.
- **Over-sharing.** No definer reads report tables. The export runs under row security. Sensitive or personal reports cannot choose a file (D-30 (2)).
- **Mail exposure.** The payload is encrypted to the mailer key and the size is capped. The switch is off by default.

## Performance

A delivery is one export per recipient. Schedules are rare (daily at most), and the worker claims one delivery at a time, up to 500 a run. The worker's `acube_app` pool holds at most two connections.

## Revisit when

The owner reviews this ADR, a hosted mail provider other than SMTP is added (it must support attachments or refuse them), or reports gain row-level personal data in schedules.
