# Local demo for manual testing

`pnpm demo` starts the real Go API and the web app on this machine, so you can try the finished screens in a browser. The data is synthetic and temporary.

## Before the first run

1. Start the local PostgreSQL: `db/scripts/local-db.sh start` ([LOCAL_DATABASE.md](LOCAL_DATABASE.md)).
2. Build the Go test template: `db/scripts/go-test-template.sh`. Rebuild it after any migration or fixture change.
3. Install the web dependencies once: `pnpm install`.

No `.env.local` is needed. The demo creates its own keys and settings, and nothing it uses is a production secret.

## Run it

```sh
pnpm demo          # production build of the web app, closest to real use (about a minute to build)
pnpm demo --dev    # next dev, with hot reload while you change the screens
```

When the banner appears, open <http://localhost:3000> in **Chrome or Edge**. The session cookie is `Secure`; these browsers accept it on `localhost`.

| Person | Sign in with | Company |
| --- | --- | --- |
| Asha A (organisation admin) | `asha@tenant-a.example` or `ATS-000001` | Acubetech Solutions Pvt Ltd (fictional) |
| Bala B | `bala@tenant-b.example` | Tenant B Pvt Ltd |

The password for both is `Correct-Horse-Battery-9`.

Press **Ctrl+C** to stop. The API then drops its database, so the next run starts fresh.

## What you can try

For manual acceptance testing, [the demo guide](../demo/DEMO_GUIDE.md) lists every demo person's sign-in and, module by module, what to try and what to expect, including the modules added since this list (leave policy and work from home, attendance flags, delegation, timesheet rules, pay cycle, the September 2026 EPF ceiling split, statutory outputs, accessories, Aadhaar, policies, saved reports, appraisals and erasure).

- **Dashboard** (everyone lands here): a greeting with your role, the leave balance and this week's timesheet hours, Today with Check in or Check out, the next holiday, recent requests, leave by type, current projects, upcoming holidays and recent notifications. Each card loads on its own; an account without an employee record sees only the greeting and notifications (IMP-071).
- **Sign in, sign out:** by email or employee ID, with "Keep me signed in". Wrong passwords get one generic message; repeated failures hit the approved limits and lockout.
- **Accept an invitation:** at start-up the terminal prints `>>> [demo email] invitation for chitra@tenant-a.example: …/invitation#token=…`. Open it (a private window keeps your own session), set a first password, and you are signed in as Chitra C. The link works once.
- **Forgot password:** request a reset. There is no email provider, so the link appears in the demo's terminal, marked `>>> [demo email]`. Open it in the same browser.
- **My profile · Security** (the account menu at the bottom of the sidebar, then My profile):
  - your signed-in sessions: sign in from a second browser or a private window, then sign that one out;
  - change your password;
  - turn on two-step verification with any authenticator app (Google Authenticator, Microsoft Authenticator and others). Type in the key it shows, then save the recovery codes. Sign out and sign in again to see the code step, and "Trust this browser";
  - generate new recovery codes, forget a trusted browser, and remove the authenticator.

- **Organisation** (Asha A; the menu's Organisation and Settings items):
  - branches (Chennai head office, Coimbatore, Bengaluru, Pune), departments with sub-departments, and designations: add, edit, deactivate; a duplicate name or code is refused on its field;
  - holiday calendars: the 2026 and 2027 organisation-wide calendars are published (read-only); the 2028 draft takes new holidays and can be published. Start a branch calendar from the "Calendar" choice;
  - Settings: the security settings (password length, lockout, two-step, sessions) within the approved limits.
  - Integrations (IMP-151): what the portal connects to, in its true state. Google sign-in is "Not set up" until the operator sets it up. Email delivery shows the demo console and the last 7 days' counts. The bank advice file is available. The rest are "Not available", each with its reason. The Email templates tab is here too: "Send test" sends the saved template, with sample data, to your own email, which is the demo console here.
- **Users & roles** (Asha A; Administration, then Users & roles):
  - Roles & permissions: the company's default roles. Each shows what holders may use and what they may assign to others, and which codes are sensitive;
  - People: search by name or email, filter by status, and open a person. Their access shows the grants and what they add up to, by branch;
  - grant Project manager to someone for all or chosen branches: it is granted at once. Try HR: it is refused, because Asha's demo role may not assign HR's sensitive permissions. A company owner (`owner@tenant-a.example`, the demo password) holds the real Organization admin role; signing in as them needs two-step verification first;
  - revoke a grant, sign a person out everywhere, disable sign-in with a reason and enable it again. You cannot change your own access.
- **Employees** (Asha A; People, then Employees):
  - the directory: thirteen fictional people across branches. Filter by status (try Probation or On notice), branch or department, search by name or ID, and sort;
  - Add employee: the next ID (ATS-000113 on a fresh demo) is issued on save;
  - open a person, for example Divya Natarajan: details, contact, manager and position history. Edit details, or Change position from a later date; an earlier date is refused;
  - Bank accounts: add one (type the number twice; try IFSC `HDFC0001234`). Only the last four digits are shown afterwards;
  - Send invitation: the demo's console mailer prints the link in the `pnpm demo` terminal. A person without a work email is refused until one is added.
- **Notifications** (any user): the bell in the header shows unread notifications; Asha has three demo security notifications. Mark them read or open them. Security preferences are required.
- **Audit log** (Asha, with audit access for all branches): every recorded change, newest first; filter by action (for example `client.created`), record type or dates, and open an event for its details.
- **Clients & projects** (Asha, with project and billing access): Projects lists three demo projects; open one to see its assignments and, with billing access, the rate in force today ("No rate: earns nothing" flags billable work without one). Add clients, projects, assignments and rates; codes are unique.
- **My projects** (any user with an employee record): your own assignments, current and past.
- **Leave** (provisional rules, IMP-066; the allowances are illustrative company settings, not statutory entitlements):
  - Leave (any user with an employee record): balances for the year, your requests with their decisions, Cancel while pending or before an approved leave starts, and Apply leave with a live day count. Weekly offs and your branch's holidays are not counted; half days are allowed on the first and last day.
  - Approvals (Asha): Arjun's and Meena's pending requests. Approve, or Reject with a reason.
  - Asha's own pending sick leave waits for her manager, Priya Venkatesh (`priya.venkatesh@acubetech.example`, the demo password). Sign in as Priya to decide it.
  - Security requests (IMP-200): Kavitha Rao (`kavitha.rao@acubetech.example`, the demo password) is a second organisation administrator with an authenticator, key `GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ`. She decides the owner's pending request for HR for Meena Krishnan in Users & roles, then Security requests.
  - Arjun Subramanian, Meena Krishnan and Farhan Ahmed (`arjun.subramanian@`, `meena.krishnan@`, `farhan.ahmed@acubetech.example`, the demo password) are plain employees: apply as one of them, then decide as Asha.
  - Leave policy (Asha; People, then Leave policy): leave types and days a year, weekly offs, and everyone's requests by status.
  - An employee's profile has a Leave tab: balances by year, adjustments with their reasons, and Adjust balance (never your own).
- **Attendance** (provisional rules, IMP-067; web only, no location, no shifts or late marks):
  - Attendance (any user with an employee record): Check in, then Check out, on the Today card. The calendar shows three weeks of demo days with hours; weekends, holidays and leave are marked. Select a day to see its check-ins.
  - Asha has one recent working day with no record and a pending correction for it; Priya decides it in Approvals, under Attendance corrections.
  - Request correction from a day, or from My corrections: give the start and finish in 15-minute steps (up to 60 days back). Cancel it while it is pending.
  - Approvals (Asha): Arjun's correction waits under Attendance corrections.
  - Attendance corrections (Asha; People, then Attendance corrections): everyone's corrections by status.
  - An employee's profile has an Attendance tab with their month.
- **Timesheets** (provisional rules, IMP-068; 12 hours a day, Monday weeks):
  - Timesheets (any user with an employee record and a project): this week is a draft for Asha. Add entry on a day: choose the client, then the project, a Jira reference (optional), a title and the hours. Submit week asks for confirmation and shows each day's total.
  - Use Recent weeks or the arrows to see last week (approved). Copy last week fills an empty week.
  - Approvals (Asha): Arjun's week waits under Timesheets; open "Show entries", then approve or reject with a reason. Meena's last week was returned with a reason.
  - Timesheet weeks (HR; People, then Timesheet weeks): everyone's weeks by status.
- **Assets** (provisional rules, IMP-069; custody only):
  - My assets (everyone; My records): Asha holds a laptop. Report a problem on a device, or Ask IT for something; cancel a request while it is new. Sign in as Arjun to acknowledge his laptop.
  - Asset inventory (Asha; Operations): nine devices with search, type and status filters. Add device, then open it to Hand over (to someone else; not yourself) or Record return (a lost device must be retired).
  - Asset requests (Asha; Operations): Arjun's battery repair is new; approve it with a note, or reject it with a reason, then move it to the vendor, ready and closed.
- **Team leave** (Priya Venkatesh, a line manager; Team): her direct reports away today, and their approved or pending leave in the next 60 days (IMP-073).
- **People overview** (Asha; People): headcount, joiners and leavers this month, attrition over 12 months, today's attendance rate, departments, this month's leave, who is on approved leave today, her inbox by kind and branch statistics, for all branches or one (IMP-072).
- **Reports** (provisional rules, IMP-070): Reports (Asha; Insights). Headcount today by branch and department; Joiners and leavers this year with attrition; Leave, Attendance and Timesheet hours for a period. Change the branch, department or dates; Export CSV downloads the table.
- **Payroll** (provisional statutory defaults, IMP-104; nothing here is a compliance claim, and every amount is fictional):
  - Payroll runs (Asha; Payroll): September (the EPF wage ceiling's split month, IMP-194), October and November 2026 are paid; December is computed and waits for approval. Open a run for its lines, register, variance, statutory dues and bank advice. Nithya Raman, the intern, has no PAN and is flagged.
  - Approve December as Lakshmi Sundaram (`lakshmi.sundaram@acubetech.example`, the demo password), the accountant: maker-checker means Asha, who computed it, cannot.
  - Payroll setup (Asha): settings (Chennai professional tax, Tamil Nadu labour welfare fund, PF and ESI on), the Basic, HRA and Special allowance components and the Standard structure; salaries on each person's profile (Asha's own salary was recorded by Priya: nobody records their own).
  - Payslips (Asha, Priya, Lakshmi, Arjun, Meena or Farhan): September, October and November, with Download PDF.
  - Payroll reports (Asha): the salary register, cost by department, salary structure, year to date and gratuity liability (provisional, not an actuarial valuation).
  - Bank accounts use the IFSC `DEMO0000001`, which no bank uses; the account numbers and PANs are made up.
- **My profile** (any user): Overview shows your own record; Bank & IDs your own accounts, masked; Security your sessions, password and two-step. Read-only: changes go through HR.
- **Holidays** (any user): the published holidays of the year for your branch and the whole organisation. Bala B, in the other company, sees none of Acubetech's.
- **Platform administration** (IMP-129, IMP-130; a separate zone with its own accounts and cookie, at <http://localhost:3000/platform/sign-in>):
  - Ravi Menon (`ravi@platform.example`, the demo password) has an authenticator: add the key `KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU` to any authenticator app and type its code at the two-step step;
  - Nila Iyer (`nila@platform.example`, the demo password) has none yet: she enrols with the one-time enrolment code `e10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10c`, as the operator would hand it over. Three wrong codes lock enrolment for 15 minutes;
  - Overview: counts per company (employees, active users, the last sign-in day, open requests), never a person's name or email; Companies: create one (its first admin's invitation is printed in the terminal), suspend or reactivate with a reason, re-issue a pending first admin's invitation; Audit log: the platform's own events. Kestrel Labs waits for its first admin; Banyan Retail is suspended.
  - A tenant session is never valid in the platform zone, nor the reverse.

- **Google sign-in** (IMP-148). The demo uses a local test sign-in provider, never Google: "Continue with Google" opens a page titled "Test sign-in provider", where you type any email. Link one first from My profile › Security (it asks for your password), then sign out and sign in with Google using the same email. An email that is not linked gets the generic error; nothing is ever created from an email or a domain.

The demo data is synthetic. The 2026 holiday dates are illustrative, not a government notification. Menu items appear only for screens that are built.

### Real Google sign-in (an operator action)

Google sign-in stays off until the operator configures it. Nothing is committed: the values live in the deployment's secret store.

1. In Google Cloud, create an OAuth client of type "Web application" and its consent screen.
2. Register the exact redirect URI: the public origin followed by `/api/v1/auth/oidc/google/callback` (for example `https://hrms.example/api/v1/auth/oidc/google/callback`).
3. Set all three variables for the API (see `.env.example`):
   - `ACUBE_OIDC_GOOGLE_CLIENT_ID`;
   - `ACUBE_OIDC_GOOGLE_CLIENT_SECRET`;
   - `ACUBE_OIDC_GOOGLE_REDIRECT_URL`, which must be `ACUBE_PUBLIC_ORIGIN` followed by the callback path above.

   Setting only some of them stops the API at startup. `ACUBE_OIDC_GOOGLE_ISSUER_OVERRIDE` points the API at a test provider for development only; production refuses it.
4. Each company can turn Google sign-in off in Admin › Integrations, on the Google sign-in card ("Allow Google sign-in"; `googleSignInAllowed`, on by default).

## How it works

`scripts/demo.mjs` runs the integration test `TestServeDemo` (`apps/api/internal/serve/demo_integration_test.go`), which seeds demo organization data (`apps/api/internal/apitest/seed.go`). The test copies the synthetic test database (`db/tests/_fixtures.sql`) and gives the fixture users the known password. It serves the real API handlers on `127.0.0.1:3298`, loopback only, and runs the real outbox mailer with a console sender instead of an email provider. The web app forwards `/api/v1/*` to it, as in production (ADR-007).

All of this is test code: none of it is compiled into the API, so the demo password and keys cannot reach a real deployment.

The demo stops on Ctrl+C or after 8 hours (`ACUBE_DEMO_TTL`). Ports can be changed with `DEMO_WEB_PORT` and `DEMO_API_PORT`.

## If something goes wrong

- **"api stopped unexpectedly":** check that PostgreSQL is running and the Go test template is built (steps 1 and 2).
- **Another browser does not keep you signed in:** use Chrome or Edge, which are the browsers checked with the demo (see above).
- **A database named `acube_test_go_…` is left behind:** this happens only if the API was killed before it could clean up. Such databases hold synthetic data only and do not affect later runs. Removing them is a destructive step, so it is left to you.
