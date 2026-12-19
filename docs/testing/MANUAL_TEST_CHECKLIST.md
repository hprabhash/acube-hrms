# Manual test checklist (demo build, 2026-12-12)

> **Superseded (2026-12-19)** by [the owner acceptance guide](OWNER_ACCEPTANCE_GUIDE.md), which covers every module built since. Kept as history.

Use this with [the local demo guide](../development/LOCAL_DEMO.md), which covers start-up, accounts and passwords. Each row has an action and its expected result. Tick it, or note what you saw. Everything runs on synthetic data, and the rules marked PROVISIONAL are defaults awaiting the owner's decision (`.project/BUSINESS_RULE_DECISIONS.md`). A pass here means the screen behaves as built. It does not mean the rule is right, and it does not mean the product is ready for production.

Accounts (demo password `Correct-Horse-Battery-9`): Asha A, organisation admin (`asha@tenant-a.example`); Priya Venkatesh, Asha's manager; Arjun Subramanian and Meena Krishnan, employees (`…@acubetech.example`); Bala B, another company (`bala@tenant-b.example`).

## 1. Sign-in and security

| # | Action | Expected | ✓ |
| --- | --- | --- | --- |
| 1.1 | Sign in as Asha with the email, then sign out and sign in with `ATS-000001` | Both work; the dashboard opens | |
| 1.2 | Wrong password three times | The same generic message each time, with no hint about whether the account exists | |
| 1.3 | Forgot password for Asha | The link appears in the demo terminal (`>>> [demo email]`) and works once | |
| 1.4 | Open Chitra's invitation link from the terminal in a private window | You set a password and are signed in as Chitra; the link then stops working | |
| 1.5 | My profile → Security: turn on two-step, sign out and back in | The code step appears; recovery codes work once each | |
| 1.6 | Paste `/audit`, then `/assets`, into the address bar while signed in as Arjun | No access is shown; no data appears (the menu does not offer them either) | |

## 1a. Dashboard

| # | Action | Expected | ✓ |
| --- | --- | --- | --- |
| 1a.1 | Sign in as Asha | A greeting for the time of day, her designation, department and branch, and every card filled | |
| 1a.2 | Check in from the Today card, then open Attendance | The same check-in appears in both | |
| 1a.3 | Click the Leave balance and Timesheet tiles | They open Leave and Timesheets; the numbers match | |
| 1a.4 | Sign in as `owner@tenant-a.example` (no employee record; two-step first) | Only the greeting and notifications, with a note saying why | |

## 2. Organisation, users and roles (Asha)

| # | Action | Expected | ✓ |
| --- | --- | --- | --- |
| 2.1 | Add a branch with an existing code | Refused on the code field | |
| 2.2 | Publish the 2027 draft holiday calendar | It becomes read-only | |
| 2.3 | Users & roles → grant Project manager to someone for one branch | Granted at once, shown for that branch | |
| 2.4 | Try to grant HR | Refused (sensitive codes Asha may not assign) | |
| 2.5 | Try to change your own access | Not offered or refused | |

## 3. Employees and self-service

| # | Action | Expected | ✓ |
| --- | --- | --- | --- |
| 3.1 | Employees: filter Probation, then search "Divya" | The list narrows correctly | |
| 3.2 | Add employee | The next ID (ATS-000113 on a fresh demo) is issued | |
| 3.3 | Divya → Change position with a date before her current one | Refused | |
| 3.4 | Add a bank account with mismatched numbers | Refused; after a correct save only the last four digits show | |
| 3.5 | Sign in as Bala: Employees and Holidays | Nothing from Acubetech is visible | |

## 4. Leave and approvals (PROVISIONAL)

| # | Action | Expected | ✓ |
| --- | --- | --- | --- |
| 4.1 | As Arjun, apply for leave across a weekend | The live day count skips weekly offs and holidays | |
| 4.2 | As Asha, Approvals → approve Arjun's request; reject Meena's with a reason | Statuses update; the employee sees the decision and a notification | |
| 4.3 | As Asha, try to approve your own sick leave | Not in your inbox; it waits for Priya | |
| 4.4 | As Arjun, cancel an approved leave that has already started | Refused | |

## 5. Attendance (PROVISIONAL)

| # | Action | Expected | ✓ |
| --- | --- | --- | --- |
| 5.1 | Check in, then check out | Times are stamped by the server; the day shows hours | |
| 5.2 | Request a correction more than 60 days back | Refused | |
| 5.3 | As Priya, decide Asha's pending correction | It moves to decided; the day updates | |

## 6. Clients, projects and timesheets (PROVISIONAL)

| # | Action | Expected | ✓ |
| --- | --- | --- | --- |
| 6.1 | Add more than 12 hours to one day | Refused | |
| 6.2 | Submit the week, then try to edit it | Editing is locked until it is returned | |
| 6.3 | As Asha, reject Arjun's week with a reason | Arjun sees the reason and can edit again | |
| 6.4 | Project without a rate | Flagged "No rate: earns nothing" (billing access only) | |

## 7. Assets (PROVISIONAL)

| # | Action | Expected | ✓ |
| --- | --- | --- | --- |
| 7.1 | Hand a device to yourself | Refused | |
| 7.2 | As Arjun, acknowledge his laptop | Acknowledged once, with a date | |
| 7.3 | Record a return as lost | The device must be retired | |
| 7.4 | Move a request: approve → with vendor → ready → closed | Stages only go forward | |

## 8. Reports (PROVISIONAL, S14)

| # | Action | Expected | ✓ |
| --- | --- | --- | --- |
| 8.1 | Reports → Headcount today | Matches the directory count of current people, by branch and department | |
| 8.2 | Joiners and leavers for this year | Monthly rows; attrition = leavers ÷ average(opening, closing) | |
| 8.3 | Set "To" before "From" | Message: the last day is on or after the first | |
| 8.4 | A period longer than 366 days | Refused | |
| 8.5 | Export CSV, open it in a spreadsheet | The columns match the table; no cell runs as a formula | |
| 8.6 | As Arjun, open `/reports` | No access | |
| 8.7 | People → People overview, then choose Coimbatore | Every card narrows to Coimbatore; the headcount matches the Headcount report for the same branch | |
| 8.8 | As Arjun, open `/hr` | No access | |
| 8.9 | As Priya Venkatesh, open Team → Team leave | Their reports' approved leave today under "Away today", and approved or pending leave in the next 60 days under "Coming up" | |
| 8.10 | As Asha, on People overview, read "On leave today" | The number of people on approved leave today, with names; it does not change with the branch filter, and says so | |

## 9. Cross-cutting

| # | Action | Expected | ✓ |
| --- | --- | --- | --- |
| 9.1 | Each screen at phone width (DevTools, 390 px) and in dark theme | Nothing overflows the page; tables scroll inside their card | |
| 9.2 | Keyboard only: Tab through the sidebar and a form | The focus is visible and in order; dialogs trap focus and close with Esc | |
| 9.3 | Audit log after the steps above | Your changes are listed with the actor and time | |
| 9.4 | Stop the API mid-use (Ctrl+C), then click around | Friendly error states, no blank page | |

## Not built: nothing to test yet

Payroll, statutory deductions, tax declarations, loans, reimbursements, exits and final settlement, the help desk, document uploads, email delivery, Google sign-in, shifts, and payroll and finance reports. See `.project/implementation/PRODUCT_COMPLETION_PLAN.md` and `KNOWN_LIMITATIONS.md`.
