# API examples and demo data

- **Status:** Approved by the project owner, 2026-12-06
- **Related:** [README.md](README.md), `db/tests/_fixtures.sql`, `db/tests/06_project_billing.sql`

Every example in the contract uses the two synthetic test companies from the database tests: **Tenant A** (employee ID prefix `ATS`) and **Tenant B** (`TBX`). No production seeders exist yet. The contract check (`openapi/scripts/check-contract.mjs`) fails if an example uses an ID that is not in the database fixtures or in the register below, an email outside `tenant-a.example`, `tenant-b.example` or `platform.example`, or an employee ID outside `ATS-` and `TBX-`.

## Records from the database fixtures

| ID ending                          | Record                                                                  | Source                   |
| ---------------------------------- | ----------------------------------------------------------------------- | ------------------------ |
| `…00000000000a` / `…00000000000b`  | Tenant A Pvt Ltd (`ATS`), Tenant B Pvt Ltd (`TBX`)                      | `_fixtures.sql`          |
| `…0000000000a1`                    | User Asha A, `asha@tenant-a.example`                                    | `_fixtures.sql`          |
| `…0000000000a2` to `…0000000000a4` | Branch HQ "Head office A", department Engineering, designation Engineer | `_fixtures.sql`          |
| `…0000000000a5`                    | Employee `ATS-000001` Asha A, joined 2026-01-05                         | `_fixtures.sql`          |
| `…0000000000a6`                    | Asha's session                                                          | `_fixtures.sql`          |
| `…0000000000a7` to `…0000000000a9` | Client CL1, billable project P1, Asha's billable 50% assignment         | `06_project_billing.sql` |

Rates of 1500.00 INR from 2026-05-01 and 1800.00 INR from 2026-10-01 on that assignment also come from `06_project_billing.sql`; their IDs are registered below because the test lets the database generate them.

## Example-only records

These records appear in examples but not in the database fixtures. Values are deliberately synthetic (for example "Example holiday", IFSC `TEST0000001`). **Prompt 07's demo-data seeders must create each of them with these IDs and values**, so that examples, seeded data and API tests agree.

| ID                                     | Record                              | Values used in examples                                          |
| -------------------------------------- | ----------------------------------- | ---------------------------------------------------------------- |
| `00000000-0000-7000-8000-0000000000c1` | Asha's trusted browser              | created 2026-12-01, expires 2026-12-31                           |
| `00000000-0000-7000-8000-0000000000c2` | Asha's bank account                 | holder Asha A, last 4 digits `4321`, IFSC `TEST0000001`, primary |
| `00000000-0000-7000-8000-0000000000c3` | Holiday                             | "Example holiday", 2026-01-26, in calendar `…c5`                 |
| `00000000-0000-7000-8000-0000000000c4` | Notification to Asha                | type `holiday_calendar.published`, email delivered               |
| `00000000-0000-7000-8000-0000000000c5` | Organization-wide holiday calendar  | year 2026                                                        |
| `00000000-0000-7000-8000-0000000000c6` | System role `employee`              | from the default role set                                        |
| `00000000-0000-7000-8000-0000000000c7` | Asha's grant of the `employee` role | all branches                                                     |
| `00000000-0000-7000-8000-0000000000c8` | Asha's first position               | from 2026-01-05 at HQ, Engineering, Engineer                     |
| `00000000-0000-7000-8000-0000000000c9` | Example position change             | from 2026-07-01                                                  |
| `00000000-0000-7000-8000-0000000000ca` | Employee document                   | Asha A's PAN card (IMP-119), pending review                      |
| `00000000-0000-7000-8000-0000000000cb` | File                                | `example.pdf`, 1024 bytes                                        |
| `00000000-0000-7000-8000-0000000000cc` | Approval request                    | type `example.request` (no real request types exist yet)         |
| `00000000-0000-7000-8000-0000000000cd` | Its first step                      |                                                                  |
| `00000000-0000-7000-8000-0000000000ce` | User "Example approver" in Tenant A |                                                                  |
| `00000000-0000-7000-8000-0000000000cf` | Audit export operation; also a saved-report export |                                                                  |
| `00000000-0000-7000-8000-0000000000d0` | Audit event                         | `employee.updated` on Asha's record                              |
| `00000000-0000-7000-8000-0000000000d1` | Rate 1500.00 INR                    | 2026-05-01 to 2026-10-01                                         |
| `00000000-0000-7000-8000-0000000000d2` | Rate 1800.00 INR                    | from 2026-10-01                                                  |
| `00000000-0000-7000-8000-0000000000d3` | Export result file                  |                                                                  |
| `00000000-0000-7000-8000-0000000000e1` | Platform admin                      | `admin@platform.example`                                         |
| `00000000-0000-7000-8000-0000000000e2` | Platform audit event                | `platform.tenant_created` for Tenant A                           |
| `00000000-0000-7000-8000-0000000000f1` | Leave type (S10, IMP-066)           | `CL` Casual leave, paid, 12 days a year (illustrative)           |
| `00000000-0000-7000-8000-0000000000f2` | Asha's leave request                | 2026-12-21 to 2026-12-22 (second day half), 1.5 days, pending    |
| `00000000-0000-7000-8000-0000000000f3` | Approval request for `…f2`          | type `leave.request`                                             |
| `00000000-0000-7000-8000-0000000000f4` | Leave balance adjustment            | +1 day, "Worked on a holiday"                                    |
| `00000000-0000-7000-8000-0000000000f5` | Attendance punch (S9, IMP-067)      | Asha checks in on the web, 2026-12-11 09:02 IST                  |
| `00000000-0000-7000-8000-0000000000f6` | Asha's attendance correction        | 2026-12-10, 09:00 to 18:00, pending                              |
| `00000000-0000-7000-8000-0000000000f7` | Approval request for `…f6`          | type `attendance.correction`                                     |
| `00000000-0000-7000-8000-0000000000f8` | Asha's timesheet entry (S12, IMP-068) | 2026-12-01, project P1, 3.5 h actual against 3 estimated       |
| `00000000-0000-7000-8000-0000000000f9` | Asha's timesheet week               | week of 2026-11-30                                               |
| `00000000-0000-7000-8000-0000000000fa` | Asset LAP-0042 (S13, IMP-069)       | Lenovo ThinkPad T14 Gen 4, held by Asha                          |
| `00000000-0000-7000-8000-0000000000fb` | Asha's handover of LAP-0042         | 2026-12-01, new                                                  |
| `00000000-0000-7000-8000-0000000000fc` | Asha's request to IT                | repair of LAP-0042                                               |
| `00000000-0000-7000-8000-0000000000fd` | A maintenance entry on LAP-0042  | 2026-11-02, keyboard replaced (Z-37c)                            |
| `00000000-0000-7000-8000-000000000e20` | Salary component BASIC (IMP-078) | earning, wages |
| `00000000-0000-7000-8000-000000000e21` | Salary component HRA | earning, excluded |
| `00000000-0000-7000-8000-000000000e22` | Salary component SPECIAL | earning, excluded |
| `00000000-0000-7000-8000-000000000e30` | Salary structure Standard | basic 40% of CTC, HRA 50% of basic, balance special |
| `00000000-0000-7000-8000-000000000e31` | Salary structure Template staff, from the template (IMP-162) | basic 50% of gross, HRA 50% of basic (metro), balance special |
| `00000000-0000-7000-8000-000000000e81` | A project manager's question on Asha's timesheet entry (Z-34a) | sent the submitted week back |
| `00000000-0000-7000-8000-000000000e40` | Asha's salary revision | from 2026-04-01, CTC 12,00,000 |
| `00000000-0000-7000-8000-000000000f50` | Tenant A's November 2026 payroll run (IMP-079) | pay date 2026-11-30 |
| `00000000-0000-7000-8000-00000000c001` | Asha A's salary advance LN-2026-001 (IMP-108) | ₹30,000 over 3 months, from December 2026 |
| `00000000-0000-7000-8000-000000000f60` | Asha's line in that run | gross 1,00,000 |
| `00000000-0000-7000-8000-000000000f70` | One-time pay for Asha in that run | spot award 5,000 |
| `00000000-0000-7000-8000-00000000d001` | Tenant A's claim type HOTEL, Hotel stay (IMP-111) | business expense, manager then payroll |
| `00000000-0000-7000-8000-00000000d101` | Asha A's claim RC-2026-001 (IMP-111) | hotel stay ₹8,900, waiting for her manager |
| `00000000-0000-7000-8000-00000000d201` | The approval request of that claim | type reimbursement.claim |
| `00000000-0000-7000-8000-00000000d301` | Its one step, for Asha's manager | pending |
| `00000000-0000-7000-8000-00000000e101` | Tenant A's announcement "2027 holiday calendar is out" (IMP-115) | to everyone, pinned, published |
| `00000000-0000-7000-8000-00000000f101` | Tenant A's new joiner Rahul Menon, ATS-000113 (IMP-121) | employee in status onboarding, Engineer at Head office A |
| `00000000-0000-7000-8000-00000000f201` | Rahul Menon's onboarding (IMP-121) | documents stage, joining in 6 days, 5 of 13 items done |
| `00000000-0000-7000-8000-00000000c101` | Asha A's help desk ticket HD-2026-0001 (IMP-117) | IT, high, "VPN disconnects every 20 minutes", in progress |
| `00000000-0000-7000-8000-00000000c201` | A handler's question on that ticket | "Which VPN client version do you have?" |
| `00000000-0000-7000-8000-00000000c301` | Tenant A's IT handler Suresh Babu (IMP-117) | a user with helpdesk.it.handle, no employee ID shown |
| `00000000-0000-7000-8000-00000000c401` | A screenshot attached to that ticket (Z-44b) | ticket_attachment file vpn-error.png |
| `00000000-0000-7000-8000-00000000f102` | Tenant A's leaver Kavya Iyer, ATS-000120 (IMP-124) | Engineer at Head office A, reports to Asha A, on notice |
| `00000000-0000-7000-8000-00000000f301` | Kavya Iyer's resignation (IMP-124) | career growth, accepted by Asha A, confirmed with LWD 2027-01-29 |
| `00000000-0000-7000-8000-00000000f302` | The approval request of that resignation | type exit.resignation, approved |
| `00000000-0000-7000-8000-00000000f303` | Its one step, for Kavya's manager | approved, proposing LWD 2027-01-29 |
| `00000000-0000-7000-8000-00000000f350` | Kavya Iyer's settlement run (IMP-125) | kind settlement, January 2027, pay date 2027-02-02 |
| `00000000-0000-7000-8000-00000000d0c2` | Tenant A's HR reviewer Hema H (IMP-119) | a user with employees.documents.view and .manage |
| `00000000-0000-7000-8000-00000000f901` | Asha A's tax proof file PPF passbook.pdf (IMP-137) | purpose tax_proof, ready |
| `00000000-0000-7000-8000-00000000f902` | The company logo for the letterhead logo.png (Z-27e, IMP-274) | purpose letterhead_image, ready |
| `00000000-0000-7000-8000-00000000f911` | Asha A's 80C tax proof for 2026-27 (IMP-137) | claimed ₹1,25,000, verified |
| `00000000-0000-7000-8000-00000000a801` | Tenant A's accessory Logitech M185 wireless mouse (IMP-168) | category Mouse, counted stock |
| `00000000-0000-7000-8000-00000000a811` | Tenant A's accessory category Mouse (IMP-168) | shown |
| `00000000-0000-7000-8000-00000000a812` | Tenant A's accessory category Headset (IMP-168) | shown |
| `00000000-0000-7000-8000-00000000a813` | Tenant A's accessory category Charger (IMP-168) | shown |
| `00000000-0000-7000-8000-00000000a821` | The issue of that mouse to Asha A (IMP-168) | quantity 1, still held |
| `00000000-0000-7000-8000-00000000c901` | Asha A's bank account change request (IMP-142) | a new salary account ending 9054, pending, fictional |
| `00000000-0000-7000-8000-00000000c902` | The approval request of that change | type employee.bank_change, pending |
| `00000000-0000-7000-8000-00000000e901` | Tenant A's bank value Canara Bank (IMP-144) | a master value of the banks list, active |
| `00000000-0000-7000-8000-00000000e911` | Tenant A's grade G2 Engineer I (IMP-144) | level 2, active, no CTC band |
| `00000000-0000-7000-8000-00000000e921` | Tenant A's General shift (IMP-146) | 09:00-18:00, 60-minute break, Monday to Friday, provisional default |
| `00000000-0000-7000-8000-00000000e922` | A shift assignment of tenant A (IMP-146) | the General shift from a date, open-ended |
| `00000000-0000-7000-8000-00000000e923` | A night-work consent of tenant A (IMP-146) | given, not revoked |
| `00000000-0000-7000-8000-00000000e941` | A weekly roster of tenant A (Z-32h) | one week, Monday to Friday General |
| `00000000-0000-7000-8000-00000000e951` | A branch of tenant A with its geofence on (Z-33a) | Chennai head office, 200 m |
| `00000000-0000-7000-8000-00000000e961` | A biometric device of tenant A (Z-33b) | Front door, serial CQZ7231260001 |
| `00000000-0000-7000-8000-00000000e971` | An employee mapped to a device user ID (Z-33b) | Asha A, user ID 7 |
| `00000000-0000-7000-8000-00000000e931` | An overtime eligibility mark of tenant A (Z-32g2) | in force, consent given before |
| `00000000-0000-7000-8000-00000000d7a1` | Tenant A's policy document Employee handbook (IMP-176) | category handbook, acknowledgement required |
| `00000000-0000-7000-8000-00000000d7a2` | Version 2 of that document (IMP-176) | effective 2027-01-01, published by HR |
| `00000000-0000-7000-8000-00000000d7a3` | That version's PDF Employee-handbook-v2.pdf (IMP-176) | purpose policy_document, ready |
| `00000000-0000-7000-8000-00000000d7a4` | Version 3 (label 4.2) of that document, published as chapters only (D-66) | effective 2027-02-01, no PDF, 9 chapters |
| `00000000-0000-7000-8000-00000000d7c1` | Chapter 1, Welcome, of that version (D-66) | not changed |
| `00000000-0000-7000-8000-00000000d7c2` | Chapter 2, Leave, of that version (D-66) | changed: annual leave is now 20 days |
| `00000000-0000-7000-8000-00000000e180` | Tenant A's saved report Monthly headcount (IMP-180) | headcount, last month, head office, shared with one role, scheduled monthly |
| `00000000-0000-7000-8000-00000000e181` | The role it is shared with, HR (IMP-180) | a role of tenant A |
| `00000000-0000-7000-8000-00000000a7c1` | Tenant A's 2026 appraisal cycle (IMP-182) | 2026-01-01 to 2026-12-31, self-reviews due 2027-01-15, ratings due 2027-01-31, open |
| `00000000-0000-7000-8000-00000000a7c2` | Asha A's appraisal in that cycle (IMP-182) | appraised by Mohan M, waiting for the rating |
| `00000000-0000-7000-8000-00000000a7c3` | Tenant A's employee Mohan M, ATS-000042 (IMP-182) | Asha A's manager and appraiser |
| `00000000-0000-7000-8000-0000000113f2` | Tenant A's former employee Lata L, ATS-000302 (IMP-185) | exited two months ago; the erasure examples' subject |
| `00000000-0000-7000-8000-0000000185a1` | An erasure request for Lata L's personal data (IMP-185) | asked by Hema HR, waiting for another HR person's approval |
| `00000000-0000-7000-8000-0000000216a1` | Karthik Raman's live session (IMP-216) | signed in this morning, last active a minute ago |
| `00000000-0000-7000-8000-0000000217a1` | A request to re-enable Karthik Raman's sign-in (IMP-217) | asked by Asha A, waiting for a second administrator |
| `00000000-0000-7000-8000-0000000258a1` | A request to turn the IP allow-list on (IMP-393) | filed by an org admin with two ranges, waiting for a second org admin |
| `00000000-0000-7000-8000-0000000257a1` | A company suspension request (IMP-391) | filed by an administrator restricted for a hostile account, waiting for the platform team |
| `00000000-0000-7000-8000-0000000256a1` | A single-administrator company's request for a second administrator (IMP-389) | asked by Divya Natarajan for Arun Prakash; fulfilled by the platform team, waiting for Arun to accept |
| `00000000-0000-7000-8000-0000000217a2` | A request to change Meera Iyer's sign-in email (D-03, Z-05) | asked by Asha A, waiting for a second administrator |
| `00000000-0000-7000-8000-0000000217b1` | An entry in a person's sign-in status history: disabled for long leave (D-06, Z-06) | recorded by Asha A, with a note |
| `00000000-0000-7000-8000-0000000218a1` | A request to give the Project manager role records viewing (IMP-218) | asked by Asha A, waiting for a second administrator |
| `00000000-0000-7000-8000-0000000154f1` | Asha A's family member Arun Kumar, spouse (Z-22c) | nominated for EPF (60%) and gratuity (100%) |
| `00000000-0000-7000-8000-0000000154f2` | Asha A's family member Meena Kumar, child under 18 (Z-22c) | nominated for EPF (40%), guardian Arun Kumar |
| `00000000-0000-7000-8000-0000000411c1` | Asha A's skill Kubernetes, advanced (Z-41c1) | endorsed by her manager Mohan M |
| `00000000-0000-7000-8000-0000000413a1` | Asha A's United States B1/B2 business visa (Z-41d) | valid to 13 Aug 2035, multiple entry |
| `00000000-0000-7000-8000-0000000411d1` | Asha A's certification Certified Kubernetes Application Developer (Z-41c1) | verified by Hema HR |
| `00000000-0000-7000-8000-000000038301` | Asha A's qualification B.E. Computer Science, 2015 (HR-016) | kept by HR |
| `00000000-0000-7000-8000-000000038311` | Asha A's previous employment at Zentrix Systems, 2015 to 2021 (HR-016) | kept by HR |
| `00000000-0000-7000-8000-0000000052a1` | A change of the reimbursement settings dated ahead (Z-52a) | bill threshold 5000 from 1 Jan 2027, pending |
| `00000000-0000-7000-8000-0000000000e9` | Asha A's request to encash earned leave (Z-92c, D-43) | 5 days of 2026, pending |
| `00000000-0000-7000-8000-000000000f01` | A job opening for two Senior Engineers at Head office A (UX-B-026, D-80 (5)) | open, target 1 Feb 2027 |
| `00000000-0000-7000-8000-0000000002f1` | Asha A's issued Form 16 Part A for 2025-26 (UX-D-014, D-81 (4)) | issued 10 Jun 2026 |
| `00000000-0000-7000-8000-0000000002f2` | The signed PDF of that Part A, purpose tax_certificate | ready |
| `00000000-0000-7000-8000-0000000002f3` | Asha A's voluntary PF request for 10% of basic plus DA (UX-D-021) | pending, then approved from 2026-12 |
| `00000000-0000-7000-8000-00000000f501` | Kavya Iyer's custody of laptop LAP-0042, not returned (UX-E-110) | open |
| `00000000-0000-7000-8000-00000000f502` | Laptop LAP-0042, Dell Latitude 5440 | held |
| `00000000-0000-7000-8000-00000000f503` | HR's recovery of 30,000 for that laptop on Kavya Iyer's exit (UX-E-110, D-78 (5)) | active, then withdrawn |
| `00000000-0000-7000-8000-00000000f601` | An afternoon on duty at a client's office (UX-A-034, D-82) | pending, approved, then cancelled |
| `00000000-0000-7000-8000-00000000f602` | The approval request behind that on-duty request | approved |
| `00000000-0000-7000-8000-00000000f611` | The attendance policy document HR links on the attendance pages (UX-C-032, D-82) | published |
| `00000000-0000-7000-8000-00000000f612` | That document's version in force | published |

Values such as passwords, tokens and recovery codes in examples (for example `example-password`, `rc-example-0001`) are placeholders, never real secrets.
