# Owner decisions, 2026-12-16 (asked one by one)

Context from owner: Indian company based in Bangalore and Tamil Nadu.

1. Offices: only a Bangalore (Karnataka) office. Karnataka PT, Karnataka shop and labour rules only; Tamil Nadu not needed now.
2. Working week (BR-ATT-001): Mon-Fri, General shift 09:00-18:00 with a 60-minute break; Saturday and Sunday weekly offs.
3. Late and half days (BR-ATT-001): 15-minute grace; late marks recorded only, shown to managers. Under 4h30m worked = half day flagged for HR review. No punches and no leave = flagged 'Absent?' for HR to confirm as LOP; never automatic.
4. Leave (BR-LVE-001): Earned leave 18 a year accrued 1.5 a month, carry forward up to 45 days, encashed on exit. Sick/casual 12 a year credited in January, no carry forward. Unpaid leave unlimited. Leave year Jan-Dec. Verify against Karnataka S&CE Act minimums from official sources before applying; flag any shortfall.
5. Special leave (BR-LVE-002): Maternity 26 weeks (12 from the third child; 12 weeks for adopting or commissioning mothers), miscarriage 6 weeks; paternity 5 working days; bereavement 3 days; all on top of EL and sick.
6. EPF (BR-PAY-001): on PF wages capped at Rs 15,000 (max Rs 1,800 each side). Other researched rates kept: ESI 0.75/3.25 up to Rs 21,000 gross; Karnataka PT Rs 200 (Rs 300 Feb) from Rs 25,000; Karnataka LWF Rs 50/Rs 100 yearly with December wages. CA to confirm before real payroll.
7. Salary structure (BR-PAY-002): Basic = 50% of monthly gross; HRA = 40% of Basic (50% if Bengaluru is a metro under the new tax rules; verify); rest Special allowance; employer PF and gratuity inside CTC. No CTC bands until HR enters them.
8. Pay cycle (BR-PAY-003): prorate by calendar days; pay on the last working day of the month; inputs cutoff the 25th; round each component to the nearest rupee.
9. Income tax (BR-TAX-001/002): new regime default unless the employee opts for old; declarations open April-December; proofs due 15 January; slabs and limits as researched, CA to confirm each April.
10. Gratuity (BR-GRT-001): keep the statutory default (15/26 x last wages x years, part year over 6 months counts; 5 years, fifth year 190 days on a 5-day week; fixed-term 1 year; Rs 20 lakh ceiling; paid within 30 days of LWD). CA to confirm the ceiling and Central rules before the first real exit.
11. Exits (BR-EXT-001): keep defaults: notice 30 days on probation, 60 confirmed; shortfall at gross/30 per day, waivable with reason; whole EL balance encashed at gross/26 (overrides handbook 7.11); sick/casual never encashed; settlement within 2 working days of LWD; relieving letter within 10 days.
12. Loans (BR-LOAN-001): salary advance only (up to 1 month's net, interest-free, recovered over 2-6 months). No personal loans; can be turned on later.
13. Reimbursements (BR-CLM-001): default types Travel, Local conveyance, Food/meals, Internet/phone, Client entertainment, Other business expense. Bill upload required above Rs 500. Manager then payroll approval; paid with next salary. Tax-free benefit types off until the CA sets them.
14. Approvals (BR-APR-001): one step, manager (HR fallback). Reminder to the approver after 2 working days; escalates to HR after 5 working days. Approvers can delegate to another person for a date range. Bank/PAN changes stay with HR.
15. Timesheets (BR-TIM-001, TIME-007): submit by Monday 12:00 for the past week; reminders Friday 16:00 and Monday 10:00; late weeks flagged, not blocked. Over 9 h in a day needs a note. Approver can reopen an approved week with a reason. 'Done %' built, hidden by default.
16. Assets (BR-AST-001, AST-007): custody only; loss/damage recorded with notes, handled by HR case by case, no automatic deduction. Accessories (mouse, headset, charger) tracked as countable stock items assigned to people; consumables not tracked.
17. Hosting (BR-INFRA-001): decide later; keep the product cloud-neutral; stays open.
18. Retention (BR-DATA-001): keep indefinitely; no automatic deletion; HR deletes manually.
19. Aadhaar (BR-DATA-002): store encrypted in full, masked on screen, revealed only with a reason (as for bank accounts).
20. Integrations (BR-INT-001, ADM-002): Google sign-in plus email over standard SMTP (credentials supplied at deploy time); generic bank advice CSV. No biometric, Teams/Slack or bank-specific format in the first release.
21. Attendance capture (ATT-002, ATT-007): web check-in without location; add a 'Work from home' request type approved by the manager; a WFH day counts as present; no monthly WFH cap by default (HR can set one).
22. Platform (BR-PLAT-001, BR-PLAT-002): no trial or seat limits in the first release; suspension stays manual; platform staff never see company data; PLAT-005 not built.
23. Post-MVP scope (BR-SCOPE-001, PERF-001, LRN-001, RPT-002): build saved report views (scheduled email once SMTP is configured) and a simple yearly appraisal cycle (self-review, manager rating 1-5 with comments, HR sign-off; no goals/OKRs or pay linkage). Learning platforms dropped.
24. Legacy migration (BR-REF-001/003, BR-MIG-001, MIG-002/003/004): full migration later; owner will supply an anonymised export and the legacy DBA's answers; stays open. No legacy passwords (MIG-001).
25. Statutory filings (PAY-009): generate the EPF ECR text file (EPFO format), ESI and PT monthly registers (CSV), and Form 16 Part B PDF (Part A from TRACES). Form 24Q via the CA's utility. All marked 'verify before filing'.
26. Holidays (HR-015, PORT-003): no pre-filled list; HR builds the calendar each year; mandatory Karnataka days still enforced.
27. Payslip and handbook (PORT-004): payslips stay unpassworded, never emailed as attachments (email only says the payslip is ready). Build a 'Policies' page where HR uploads the handbook and policy PDFs, with employee acknowledgement of each new version.
28. Legal details (BR-ORG-002): add legal name, registered address, PAN, TAN, EPF establishment code, ESI code and Karnataka PT registration to Organisation settings for the org admin; documents show 'Not set' until filled; demo uses fictional values.
29. Help desk and onboarding (BR-HELP-001, BR-ONB-001): current defaults confirmed as company policy; HR edits queues, SLAs and checklists in settings.
30. Leave encashment and negative balances (HR-012, LVE-004): EL encashed only at exit; carry-forward above 45 lapses at year end; balances never below zero (beyond the balance, leave is unpaid).

Source: owner answers in the session of 2026-12-16, one question at a time, each with a recommended option. Statutory values stay provisional until the owner's CA or legal adviser confirms them; no compliance is claimed.

## Owner directive: everything configurable in the UI (2026-12-16)

Owner: "please make sure we need to provide options in the ui interface possible configurations". Every value above is a starting default, not a hard-coded rule. Each one (working week and shift times, grace, half-day threshold, leave types and quantities, accrual, carry-forward, encashment, special leave, WFH caps, PF base, salary-structure percentages, pay date and cutoff, tax windows and deadlines, notice periods and recovery, advance limits and whether personal loans are on, claim types, limits and bill threshold, approval reminder and escalation days, delegation, timesheet deadline, reminders, daily note threshold and Done %, holidays, policies, legal details, help desk queues and SLAs, onboarding checklist) must be editable on a settings screen by the role that owns it (HR, payroll or org admin), versioned and audited, with its source shown, and with the statutory values marked as provisional. Each new unit's spec must name its settings screen and its tests must cover changing the value.

Owner, same day: "and locking if nneded". Settings can be locked: (a) an org admin can lock a setting (with a reason, audited) so that the owning role sees it read-only until an org admin unlocks it; (b) a value already used by an approved or closed period (payroll run, settlement, leave year, tax year, approved timesheet week) is locked for that period automatically, and a change takes effect from a future date as a new version, never rewriting the past. The settings screen shows the lock, who set it and why.

## Follow-up answers after the research (2026-12-16)

The research .project/research/KARNATAKA_POLICY_RESEARCH_2026-12-16.md found conflicts with some answers above; the owner answered each, one at a time. These supersede the earlier items where they differ.

F1. Leave law (supersedes part of 4): headcount and OSH Code registration not known. Build both rule sets as a setting "Leave law: Karnataka Shops Act / OSH Code", default Karnataka Shops Act; flagged for the CA or legal adviser.
F2. Earned leave cap and encashment (supersedes parts of 4, 11 and 30): make it compliant. Carry-forward cap 45 under the Shops Act (30 under OSH); days applied for and refused are tracked and carried over beyond the cap; days above the cap lapse only under the Shops Act and are encashed under OSH (with year-end encashment on demand under OSH); sick leave is paid when someone is discharged while sick; the encashment rate is the higher of gross/26 and the statutory daily average of the previous month's earnings. All configurable.
F3. Maternity (extends 5): add every statutory item: tubectomy leave 2 weeks, pregnancy-illness leave up to 1 month, the 80-day eligibility check, 12 weeks where there are two or more surviving children (not "from the third child"), adoption and commissioning 12 weeks, medical bonus as a payroll earning (Rs 3,500 or the notified amount), nursing-break note, maternity benefits notice among onboarding documents; creche noted (not a software feature). All values configurable.
F4. EPF ceiling (amends 6): verify S.O. 5109(E) from an official source; if confirmed, ceiling Rs 25,000 from 17 Sep 2026 (Rs 15,000 before) as a dated setting; if not, keep Rs 15,000 and flag for the CA. Editable in payroll settings.
F5. Form 16 and ECR (amends 25): produce a "Form 130 Part B/C draft" (Income-tax Rules 2026 rule 215) for the CA to reconcile with the portal's version, marked draft. ECR NCP days = half days rounded up to whole days; amounts exact; rounding rule configurable.
F6. Aadhaar (supersedes 19): store only the last 4 digits, plus the Aadhaar card as a restricted uploaded document if needed; capture consent and the purpose notice. No Aadhaar Data Vault; UAN carries PF linking.
F7. Retention (amends 18): default keep indefinitely, but build retention settings per data category (off by default) and an HR tool to erase an ex-employee's non-statutory data on request; the Aadhaar last 4 digits and card are deleted at exit + 1 year. Legal adviser to confirm.
## Later answers (2026-12-17)

- **L1. Inputs after the payroll cutoff (KL-138):** flag only. Inputs recorded after the 25th (loss-of-pay confirmations, salary revisions, approved claims, loan changes) are listed on the run's review as built in IMP-162; HR decides by hand whether to include them or leave them to the next month. No automatic deferral. Recommended option chosen.
