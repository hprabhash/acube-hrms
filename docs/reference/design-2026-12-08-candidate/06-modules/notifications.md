# Notifications

**Who:** everyone. **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/01-05_notifications.png`

- **Bell popover** (latest 8) and the Notifications page.
- Filters: All, Approvals, Payroll, Leave, System, plus Unread. "Mark all read".
- Each item: category icon, title, detail line, relative time and a deep link to the exact record/tab.
- Actionable items (e.g. "Approve timesheet") can show inline Approve/Open buttons.
- **Preferences** (My profile › Notifications): per category, in-app, email and Teams.
- **Events:** payslip ready, approvals assigned, request decisions, declaration and proof deadlines, holiday calendar published, asset assignment, ticket replies, announcements.
- Email and Teams templates are managed in Integrations › Email templates.

## Candidate r1: security notifications (01-05-c1)

- **No security notification type is approved yet.** The candidate shows illustrative titles only and labels them; the types, titles and outbox email kinds are proposed in `.project/security/PROMPT06_STAGE_D_NAMING_PROPOSAL.md` §3 and wait for the owner.
- Security alerts are **mandatory**: they cannot be turned off in preferences (the existing contract's mandatory flag).
- **The person a company suspension request concerns is never notified and never sees the request.** Nor does the platform learn who filed it or whom it concerns.
- Notifications never contain tokens, codes or links that act on their own; actions open the screen, where the server checks again.
- States: unread (highlighted, with a screen-reader "Unread" label), read, empty, loading (skeleton), error with retry, and filtered-empty.
