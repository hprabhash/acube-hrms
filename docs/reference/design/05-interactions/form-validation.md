# Form validation

Implementation: React Hook Form + Zod, rendered with shadcn `Form` components. Every rule below is enforced on the server too.

## When errors show

1. **Before the first submit attempt:** no errors. Inline hints are allowed (e.g. live CTC range hint).
2. **On submit:** validate everything, show all errors inline, move focus to the first invalid field, and announce "2 fields need attention" in a polite live region. The submit button stays enabled.
3. **After the first attempt:** re-validate each field on change, so errors disappear as they are fixed.
4. **Async checks** (duplicate email, employee code taken) run on blur with a 14px spinner inside the field.

## How errors look

- Field border `--ac-error`, `aria-invalid="true"`.
- Message under the field: 12px `--ac-error`, `role="alert"`, linked via `aria-describedby`. The message tells the user how to fix it: "Only ₹3,200 of your Phone & internet limit is left this year." (not "Invalid amount").
- Errors that span the form (e.g. "Custom amounts add up to more than the CTC") show as an error Alert above the action buttons, and the submit button is disabled with that reason.

## Field rules used across the product

| Field | Rule | Message pattern |
|---|---|---|
| Required | not empty after trim | "{Label} is required." |
| Email | RFC-lite pattern; work email must end in the company domain where specified | "Enter a valid email address." |
| Indian mobile | 10 digits, starts 6–9; optional +91 | "Enter a 10-digit mobile number." |
| PAN | `^[A-Z]{5}[0-9]{4}[A-Z]$` (auto uppercase) | "PAN looks like ABCDE1234F." |
| Aadhaar | 12 digits, Verhoeff checksum; stored masked | "Aadhaar has 12 digits." |
| IFSC | `^[A-Z]{4}0[A-Z0-9]{6}$` | "11 characters, e.g. HDFC0001234" (hint and error) |
| UAN | 12 digits | "UAN has 12 digits." |
| Bank account | 9–18 digits, entered twice | "Account numbers don't match." |
| Money | ≥ 0, integer rupees unless stated, Indian grouping on blur | "Enter an amount in rupees." |
| Limits | amount ≤ remaining limit (claims, 80C, VPF) | "Only ₹X of your {limit} is left." |
| Dates | valid; end ≥ start; not in a locked payroll month | "End date can't be before the start date." / "November payroll is locked. Ask payroll to unlock it." |
| Hours | 0.25-hour steps, ≤ 24 a day, ≤ daily limit policy | "Days can't have more than 12 logged hours." |
| Jira key | free text, optional, `^[A-Z][A-Z0-9]+-\d+$` if present (no API lookup) | "Use the ticket key, e.g. KRT-1051." |
| Password | ≥ 12 characters, 3 of 4 classes, not the email; strength meter | "Use at least 12 characters." |
| OTP | 6 digits; 3 attempts then 15-minute lock | "That code didn't work. 2 attempts left." |
| Range | min < max (salary ranges) | "Maximum must be more than the minimum." |
| Conditional | guardian required when nominee is under 18; reason required when rejecting; bill required for tax-free benefits | "Add a guardian for a nominee under 18." |

## Saving

- The primary button shows a busy state; the drawer stays open until the server confirms.
- On success: close the drawer, update the list optimistically, and show a success toast with a next step.
- On server validation failure: re-open the errors inline. On network failure: an error toast with Retry, and the form keeps every value.
- Drafts: long forms autosave every 10s and on blur. The status text shows "Saving…" → "All changes saved · 13:31".

## Locked and approved states

Submitted or approved records become read-only and show why ("Submitted Sun 29 Nov · waiting for Karthik Raman"). Edits after approval go through a new request (e.g. attendance correction, salary revision), never in place.
