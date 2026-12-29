# Demo guide for manual acceptance testing

This guide lists the demo's people, what to try in each module, and what you should see. Start the demo with `pnpm demo` and open <http://localhost:3000> in Chrome or Edge. [LOCAL_DEMO.md](../development/LOCAL_DEMO.md) covers setup, how the demo works and troubleshooting.

Every person, company, number and file in the demo is fictional:

- PANs follow the pattern `AAAPD1001Z`.
- Bank accounts use the IFSC `DEMO0000001`, which no bank uses.
- Aadhaar records keep only four made-up digits.
- UANs follow the pattern `1001001001NN` and the ESI number is `3100000011`, the patterns the tests use. None of them is checked with the EPFO or ESIC.
- Uploaded files are generated PDFs marked as samples.

Statutory rates, ceilings and outputs are **provisional defaults**, not a compliance claim. The demo database is created fresh at each start and dropped on Ctrl+C, so nothing you change carries over to the next run.

**The demo's calendar is December 2026.** The following are fixed in 2026:

- the payroll months (September to December);
- the leave requests and the 2026 holiday calendar;
- the 2026 appraisal cycle.

Check-ins, timesheet weeks, work-from-home requests, the delegation and the help desk times are counted from the day you start the demo. If you start it well after December 2026, the fixed items will read as past.

## Sign-in

The password for every account is `Correct-Horse-Battery-9`.

| Person | Sign in with | Role in the demo |
| --- | --- | --- |
| Asha A | `asha@tenant-a.example` or `ATS-000001` | Organisation admin, HR, payroll maker, appraisals and erasure. Also an employee who reports to Priya. |
| Priya Venkatesh | `priya.venkatesh@acubetech.example` | HR manager and approver: bank and PAN changes, exits, documents, announcements, onboarding, policies and erasure. Line manager of Asha and Suresh. |
| Lakshmi Sundaram | `lakshmi.sundaram@acubetech.example` | Accountant: approves payroll runs (the checker) and handles the payroll help desk queue. |
| Suresh Babu | `suresh.babu@acubetech.example` | IT support: the IT and facilities help desk queues, onboarding IT items and exit IT clearance. |
| Arjun Subramanian | `arjun.subramanian@acubetech.example` | Employee (Engineering). |
| Meena Krishnan | `meena.krishnan@acubetech.example` | Employee (QA, Coimbatore). Her resignation is pending. |
| Farhan Ahmed | `farhan.ahmed@acubetech.example` | Employee on probation. His resignation has been accepted. |
| Company owner | `owner@tenant-a.example` | The real Organisation admin role. Needs two-step verification first. |
| Kavitha Rao | `kavitha.rao@acubetech.example` | A second organisation administrator, with an authenticator: add the key `GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ` to any authenticator app. She approves or rejects the pending security request. |
| Bala B | `bala@tenant-b.example` | Another company. Use it to confirm that no Acubetech data shows. |
| Ravi Menon, Nila Iyer | `ravi@platform.example`, `nila@platform.example` at `/platform/sign-in` | Platform administration (see LOCAL_DEMO.md for the two-step key and the enrolment code). |

**Sign-in limit.** Each account allows 10 sign-ins in 15 minutes, and the demo's own setup uses up to 7 of them for Asha and Priya. If a sign-in is refused as "too many attempts" just after start-up, wait 15 minutes. A private window lets you stay signed in as two people at once.

## What to try, module by module

Unless a person is named, sign in as Asha.

### Everyday (any employee)

- **Dashboard:** your leave balance, this week's hours, Check in or Check out, the next holiday and your notifications.
- **Notifications:** the bell shows a spread of leave, payroll, asset, announcement and help desk notices. Asha also has security notices.
- **Security requests** (Kavitha Rao; Users & roles, then Security requests): the company owner has asked for HR for Meena Krishnan. A sensitive grant needs a second organisation administrator, signed in with two-step verification, who neither asked for it nor is the person concerned. Review shows who asked, the branches, why it needs approval and the role version the approval binds. Approve grants it; Reject needs a reason. As Asha you see the request but cannot decide it.
- **Users & roles (Asha):**
  - **Signed in now** lists everyone's live sessions. "Sign out" ends all of one person's sessions. **Sign everyone out** (incident response) ends every session Asha may end, her own included, and reports who was skipped: try it last.
  - **Roles** shows how many people hold each role. **Edit permissions** opens a role's every permission, with Use and May assign apart.
    - Removing a permission, or adding one that isn't sensitive, applies at once.
    - Adding a permission Asha may not assign herself (for example `employees.records.view` to Project manager) is refused: "The role holds a permission you may not assign".
    - You cannot edit a role you hold yourself.
  - **Disable** an account in People, then **Enable** it again. For a protected account, such as an HR holder, re-enabling becomes a request for a second administrator.
- **Holidays:** the published 2026 calendar and the company's nine holidays of 2027. **Add to calendar** downloads the year shown, for example `Holidays_2026.ics`, for Outlook or Google Calendar. The 2028 draft can be edited under Organisation › Holiday calendar.
- **My profile:**
  - Bank & IDs shows a masked PAN and bank account, the UAN and, for Asha, Arjun and Meena, the Aadhaar last four digits (`XXXX XXXX 1357`, `2468`, `5678`).
  - Security lets you manage sessions, change your password and set up two-step verification.

### Leave, work from home and the year close

- **Leave:** Asha has used 2 days of casual leave. Her sick leave request for 28 to 29 December is pending with Priya, so sign in as Priya to decide it.
- **Approvals (Asha):** Arjun's and Meena's leave requests are waiting.
- **Work from home:**
  - Meena's request for a Wednesday and Thursday about three weeks ahead is waiting in Asha's approvals.
  - Farhan's request for a Wednesday and Thursday next week (or the week after) is approved.
  - Try asking for more days than the monthly cap of 4. It is refused.
- **Leave policy (People › Leave policy):** the policy shows the work-from-home cap of 4 days a month. Try the **year close for 2025** too. The preview lists carry-forward and lapse for each person. Closing cannot be undone (within this demo run).

### Attendance

- **Attendance (employees):** three weeks of check-ins. Arjun, Meena and Farhan work the "General (9 to 6)" shift, so late check-ins are marked.
- **Flags for HR (People › Attendance corrections, Flags):**
  - Farhan's **half day**: he left at 1 pm.
  - Meena's **"Absent?"** day: no punches and no leave.
  - Confirm one as loss of pay or dismiss it with a reason. You cannot decide your own flag.
- **Corrections:** Arjun's late-evening correction is waiting for Asha. Asha's own missing day is waiting for Priya.
- **Team leave (Priya, Team › Leave):** "Who's away this week" shows a dot for each person on approved leave or working from home each weekday, above the away-today, coming-up and work-from-home lists.

### Approvals settings and delegation

- **Approval settings (Administration):** reminders after 2 working days and escalation after 5 (the defaults), with delegation allowed. Reminders come from the background worker, which the demo does not run, so no reminder appears by itself.
- **Delegation:** as Priya, open Team › Approvals and find her delegations on the inbox page. Her approvals pass to Asha for seven days, starting a week from today ("Annual leave over the year end"). Cancel it, or add another one.

### Timesheets

- **Timesheets:** Asha's week is a draft and last week is approved. Arjun's week is waiting for Asha, and Meena's was returned with a reason.
- **Timesheet settings:** a note is now asked above 10 hours a day. The change applies from next Monday, and the screen shows that date. Past weeks keep the old rule.

### Projects and staffing

- **Projects** and **Project dashboard** (Asha): Asha manages the *Internal HR system* project in the demo, so the dashboard offers **Request a person**. Choose the project, describe the person (for example "React engineer"), a share of their time and a start month, and send it. You should see "Request sent to HR" with the details.
- **Staffing requests** (Asha, who also manages project assignments; the menu's Projects section): the request waits under Open requests. **Close** it as fulfilled or declined with a note; it moves to Closed requests, and the requester is notified.
- **Part time** (Asha; Employees, open a person, Edit details): set **Working time** to, say, *Part time, 50%*. The profile shows "Part time, 50% of a full-time week". On the project dashboard their available hours halve, and the **Resource planner** marks "Part time 50%" and judges their allocation against half a month.
- **Dashboard flags:** a flag that holds for consecutive weeks says so ("Second week in a row"), and the approval queue lists work-from-home requests beside timesheets.

### Payroll

- **Payroll runs:**
  - **September 2026** is the EPF ceiling's **split month**: ₹15,000 up to 16 September and ₹25,000 from 17 September. Open a line, for example Asha's: PF wages show two parts, the EPF wages are 19,667 and the government's EPS base is ₹15,000.
  - October and November are paid.
  - December is computed and waits for **Lakshmi's** approval. Asha computed it, so she cannot approve it.
- **Statutory filings:** for September, October or November, download the ECR (with the fictional UANs), the ESI upload and register, and the PT register. Each file is marked "VERIFY BEFORE FILING". Nithya, the intern, holds the only ESI number. She joined on 30 November, so she first appears in November's files (one day's pay). She is not in September's or October's.
- **Payroll settings:**
  - Pay cycle: the pay date rule, the input cut-off and rounding.
  - The salary template and whether the CTC includes employer costs.
  - Statutory outputs: the PF wage ceiling of ₹25,000 from 17 September 2026.
  - Loans settings: advances on, personal loans off.
  - Claims settings: a bill above ₹500 and the manager first.
  - These are all defaults, so try changing one. Each change is versioned.
- **Salary structures:**
  - "Standard" (costed on gross) pays everyone.
  - "Template for new joiners" was made from the template and is costed with employer costs. Nobody is on it yet.
- **Loans & advances:** Priya's advance is being recovered. Lakshmi has one request pending and one rejected.
- **Reimbursements:** claims in every state, each with a sample bill. Arjun's conveyance claim waits for Asha, and Asha's hotel stay waits for payroll to verify.
- **Tax declarations and Proof verification:** submitted, draft and paper declarations, and proofs in every state.

### Assets and accessories

- **Asset inventory and requests:** nine devices, and requests at every stage.
- **Accessories (Operations › Accessories):**
  - Three items. The Jabra headset shows **low stock**: 1 left against a low-stock level of 2.
  - Arjun holds a mouse. His charger came back **damaged** with a note.
  - Meena and Farhan each hold a headset.
  - Issue one, or record a return. A loss or damage needs a note, and you cannot issue to yourself.
- **My assets (Arjun):** his laptop to acknowledge, and his mouse under accessories.

### People records

- **Employees:**
  - 13 demo people, plus joiners and leavers.
  - A profile's **Bank & IDs** tab shows the UAN, the ESI number (Nithya) and the Aadhaar last four digits with the consent date. Record a missing one: the consent box is required, and only 4 digits are accepted.
  - On **Bank & IDs**, add a second account to someone else's record, then use **Make primary**, **Mark verified** and **Close** (closing needs a reason, and the primary cannot be closed). These actions are refused on your own record: there you ask through My profile.
- **Company legal details (Administration › Settings › Organisation):** a fictional legal name, PAN, TAN, GSTIN, EPF and ESI codes and the signatory. The labour welfare fund and shops registrations are deliberately "Not set".
- **Email sending (Administration › Integrations):** **off**. Leave it off. The demo prints mail to the terminal and never sends email.
- **Onboarding, exits and settlements, documents, help desk and announcements:** unchanged. See LOCAL_DEMO.md.

### Policies

- **Policies (employees):** three documents.
  - The **Employee handbook** has a second edition. Arjun acknowledged the first, so it is waiting for him again.
  - Meena has acknowledged the **Work from home policy**.
  - The **IT acceptable use guideline** needs no acknowledgement.
  - As Arjun: open a policy, read the sample PDF and acknowledge it.
- **Policies (HR), as Priya:** acknowledgement progress for each document. Publish a new edition, archive one, or send a reminder. Reminders are in-app only, and one a day per document.

### Reports

- **Reports (Insights):** Asha has three saved reports: "Headcount this month", "Leave this financial year" and "Attendance last month".
  - Run one or export the CSV.
  - The headcount report is shared with Priya and scheduled monthly to her. With email sending off, the schedule **waits** and nothing is sent.

### Appraisals

- **The cycle:** the 2026 cycle is open. Self-reviews are due in 14 days and manager reviews in 30.
- **People › Appraisals (Asha):** one appraisal is **signed off** (Suresh's) and one is at **HR review** (Asha's own, which she can never sign off). The rest are at self-review. Most of their managers cannot sign in to the demo.
- **Appraisals (Suresh):** his rating shows now that it is signed off.
- **Appraisals (Arjun):** write a self-review.
- **Team reviews (Priya):** Asha's rating can still be changed until it is signed off.

### Data retention and erasure

- **Data retention (Administration › Settings):** every category is "Keep" (**off**). Leave it off.
- **Data erasure (People):**
  - A **pending request** for Lalitha Srinivasan, who retired in June 2026. Open the preview to see what would be erased (her contact details) and what is kept (statutory records).
  - Asha asked, so she cannot decide it.
  - **Approve or reject it as Priya.** Approving erases the data at once.

## What has no demo data, and why

- **Approval reminders and escalations:** they are made by the background worker, which `pnpm demo` does not run. The settings are shown at their defaults.
- **Timesheet reminders:** the same reason.
- **A closed leave year:** 2025 is left open on purpose, so that you can try the year close yourself. Closing cannot be undone.
- **Retention periods and email sending:** deliberately off, as asked by the owner.
