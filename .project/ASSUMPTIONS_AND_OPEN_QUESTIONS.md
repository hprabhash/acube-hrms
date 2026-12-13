# Assumptions and Open Questions

- **Date:** 2026-12-05
- **Status:** Approved by the project owner as the requirements baseline, 2026-12-05 (Gate 2). Individual items keep their own status.
- **Labels:** as defined in [BUSINESS_RULE_GOVERNANCE.md](BUSINESS_RULE_GOVERNANCE.md)

Business-rule questions live in the [decision register](BUSINESS_RULE_DECISIONS.md). This file lists the assumptions requirements rest on, the questions in priority order, and every statutory or legal uncertainty found in the sources.

## 1. Assumptions

Each is `ASSUMPTION`. Each needs the owner's confirmation or correction before the work that depends on it.

| ID   | Assumption                                                                                                                                                  | Depends on it                   |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| A-01 | The design handoff is approved for layout and behaviour, but not for business values. (Stated in DESIGN_INVENTORY.md; reconfirm.)                           | Every DDR requirement           |
| A-02 | The module specs and handoff documents win over the prototype pages where they differ (`KNOWN-GAPS.md` section B).                                          | Conflict handling               |
| A-03 | Acubetech Solutions is the only tenant at launch; other customers follow later.                                                                             | Seed data, onboarding, licences |
| A-04 | All employees of a tenant are in India and paid under Indian law. Branches may be in different states (Tamil Nadu and Karnataka appear in the design).      | Payroll, PT, LWF, time zones    |
| A-05 | One time zone (India Standard Time) covers every branch at launch.                                                                                          | Attendance, timesheets          |
| A-06 | Every employee has a user account, and every user except platform administrators is an employee.                                                            | Provisioning, sign-in           |
| A-07 | Each employee has one reporting manager at a time.                                                                                                          | Approvals, team scope           |
| A-08 | Contractors and interns are employees with a different status or template, not a separate kind of person. (The design has an "Interns · stipend" template.) | Employee records, payroll       |
| A-09 | Email is the only outbound channel at launch. SMS, WhatsApp and push need separate approval.                                                                | Notifications                   |
| A-10 | The help desk, appraisals and learning modules are wanted eventually because they are in the design, even though Prompt 02's domain list omits them.        | Roadmap                         |
| A-11 | Legacy data will be needed at some point, even if not at launch.                                                                                            | Migration planning              |
| A-12 | The web app is the only client at launch. A mobile app may follow and the API should not prevent it.                                                        | API design                      |

## 2. Open questions, in priority order

### Needed before the foundation slice finishes

| ID   | Question                                                                                                                                           | Entry        |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Q-01 | **Answered 2026-12-05: yes.** Employee ID prefixes and emails are unique across the platform.                                                      | BR-AUTH-004  |
| Q-02 | **Answered 2026-12-05:** a Google identity is linked only from an invitation or a signed-in session.                                               | BR-AUTH-003  |
| Q-03 | **Answered 2026-12-05:** all security values approved as configurable per-organization defaults (ADR-007).                                         | BR-SEC-001   |
| Q-04 | **Partly answered 2026-12-05:** format `ATS-000001` (six digits from 000001). Still open: prefix changes after go-live, legacy codes.              | BR-HR-001    |
| Q-05 | **Answered 2026-12-05:** the split into platform and organization administrator is approved.                                                       | X-14         |
| Q-06 | **Answered 2026-12-05:** the MVP and post-MVP split is approved; the project manager dashboard and resource planner stay post-MVP, limited (X-22). | BR-SCOPE-001 |
| Q-07 | Trial and licence rules for organizations.                                                                                                         | BR-PLAT-001  |
| Q-08 | May platform staff ever access tenant data for support?                                                                                            | BR-PLAT-002  |
| Q-09 | Is the "ISO 27001:2022 Certified" claim on the sign-in design true and current?                                                                    | BR-ORG-003   |
| Q-10 | What is the full registered legal name, and what registration identifiers should documents carry?                                                  | BR-ORG-002   |

### Needed before the first business modules

| ID   | Question                                                                                       | Entry                  |
| ---- | ---------------------------------------------------------------------------------------------- | ---------------------- |
| Q-11 | Is the prototype handbook copied from a real, approved handbook? Can the original be supplied? | BR-REF-002             |
| Q-12 | The approval matrix, including X-16 to X-18                                                    | BR-APR-001             |
| Q-13 | The attendance policy, including X-06 to X-08                                                  | BR-ATT-001             |
| Q-14 | The leave policy, including X-01 to X-05 and X-17                                              | BR-LVE-001, BR-LVE-002 |
| Q-15 | The timesheet policy, including X-09                                                           | BR-TIM-001             |
| Q-16 | The asset policy, including loss and damage                                                    | BR-AST-001             |
| Q-17 | Data retention, location consent and data residency                                            | BR-DATA-001            |
| Q-18 | May Aadhaar numbers be stored?                                                                 | BR-DATA-002            |
| Q-19 | Which integrations are needed in the first release?                                            | BR-INT-001             |

### Needed before payroll and migration

| ID   | Question                                                                                                                                                       | Entry                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Q-20 | Who is the qualified CA or payroll specialist who will sign off payroll and statutory rules, and by when?                                                      | BR-PAY-001 to BR-PAY-003, BR-TAX-001, BR-TAX-002, BR-GRT-001 |
| Q-21 | Can the business supply verified sample payslips for testing?                                                                                                  | BR-PAY-003                                                   |
| Q-22 | Exit, loan and reimbursement policies                                                                                                                          | BR-EXT-001, BR-LOAN-001, BR-CLM-001                          |
| Q-23 | Do legacy API documents or source code exist, and does anything depend on the legacy API?                                                                      | BR-REF-001                                                   |
| Q-24 | Will legacy data be migrated, how much, and who can profile it safely?                                                                                         | BR-REF-003                                                   |
| Q-25 | How do legacy roles map to the new roles?                                                                                                                      | BR-MIG-001                                                   |
| Q-26 | Was the legacy database's collation Unicode-capable? If not, Tamil names may already be lost.                                                                  | BR-REF-003 (profiling)                                       |
| Q-27 | Which hosting provider, region and monthly budget should be used? Proposed: AWS Mumbai (ADR-012). **Owner, 2026-12-05: will provide later; email mostly SES.** | BR-INFRA-001                                                 |
| Q-28 | May a payroll export carry full bank account numbers? The bank advice (PAY-011) needs them, but the approved API rule makes account numbers write-only (docs/api/README.md §2), and revealing masked identifiers waits on BR-DATA-001. Recommended: allow it for this one export, to holders of both `payroll.runs.manage` and `employees.bank.view` covering everyone paid, audited per export, with a fixed batch on retry. Also: should the default `payroll` role hold `employees.bank.view` (a sensitive permission under the second-approver rule)? Recommended: no; grant it per person. A tested implementation is parked on the local branch `parked/pay-011-bank-advice` (IMP-088). **Answered 2026-12-13 (owner, "go with defaults"): both recommendations accepted; see BUSINESS_RULE_DECISIONS.md.** | BR-DATA-001, BR-INT-001 |

[LEGACY_MIGRATION_ASSESSMENT.md](LEGACY_MIGRATION_ASSESSMENT.md) section 11 has the detailed migration questions.

## 3. Statutory and legal uncertainties

**None of these is confirmed.** Each comes from the design or prototype and needs an official source and sign-off by a qualified adviser before any requirement can be classified as a confirmed statutory requirement. Nothing here was checked against current law in this phase.

| ID   | Statement in the sources                                                                                                                                                      | Where                                  | Adviser         | Entry                  |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------- | ---------------------- |
| S-01 | The Income-tax Act, 2025 is in force from tax year 2026–27, and UI labels say "Tax Year"                                                                                      | `payroll.md`                           | CA              | BR-TAX-002             |
| S-02 | The salary TDS certificate is Form 130 (Form 16 for 2025–26 and earlier); the quarterly TDS return is Form 138 (was 24Q); the declaration is Form 124 (was 12BB)              | `payroll.md`, `tax-declarations.md`    | CA              | BR-TAX-002             |
| S-03 | Deduction section numbers (80C, 80D, 24(b) and others) are shown with the old names pending the new references                                                                | `payroll.md`, `KNOWN-GAPS.md` C3       | CA              | BR-TAX-002             |
| S-04 | New regime slabs, ₹75,000 standard deduction, rebate up to ₹12 lakh; cess 4%; old regime limits (80C ₹1.5 lakh, home loan interest ₹2 lakh)                                   | `payroll.md`, `tax-declarations.md`    | CA              | BR-TAX-001             |
| S-05 | HRA metro list now includes Bengaluru, Hyderabad, Pune and Ahmedabad                                                                                                          | `payroll.md`, `tax-declarations.md`    | CA              | BR-TAX-001             |
| S-06 | The labour codes are in force from 21 November 2025, and "wages" must be at least 50% of total pay                                                                            | `payroll.md`                           | CA / labour law | BR-PAY-002             |
| S-07 | EPF 12% + 12% with an 8.33% EPS split, PF wage cap ₹15,000, admin and EDLI charges                                                                                            | `payroll.md`                           | Payroll / CA    | BR-PAY-001             |
| S-08 | ESI 0.75% and 3.25%, ₹21,000 limit (₹25,000 for employees with disability)                                                                                                    | `payroll.md`                           | Payroll / CA    | BR-PAY-001             |
| S-09 | Maternity leave 26 weeks for the first two children, 12 weeks for a third child, adoption or surrogacy (Code on Social Security)                                              | `attendance.md`, `employee-portal.md`  | Legal adviser   | BR-LVE-002             |
| S-10 | Professional Tax slabs for Tamil Nadu (half-yearly) and Karnataka (monthly, ₹300 in February)                                                                                 | `payroll.md`                           | Payroll / CA    | BR-PAY-001             |
| S-11 | Labour Welfare Fund in Tamil Nadu and Karnataka, ₹20 employee and ₹40 employer a year, deducted in December                                                                   | `payroll.md`                           | Payroll / CA    | BR-PAY-001             |
| S-12 | Statutory bonus 8.33% to 20% on ₹7,000 or minimum wage                                                                                                                        | `payroll.md`                           | Payroll / CA    | BR-PAY-001             |
| S-13 | Gratuity: 15/26 × last basic × years; ceiling ₹20 lakh; 5 years for permanent staff (over 6 months in the final year counts as a year); 1 year for fixed-term staff, pro rata | `hr.md`, `loans.md`                    | CA / labour law | BR-GRT-001             |
| S-14 | Concessional loans above an exempt limit are a taxable perquisite valued at SBI's rate                                                                                        | `loans.md`                             | CA              | BR-TAX-002             |
| S-15 | Obligations under Indian data protection law (consent, notices, retention, access and correction, breach notification)                                                        | No source                              | Legal adviser   | BR-DATA-001            |
| S-16 | Whether, and how, Aadhaar numbers may be collected and stored by an employer                                                                                                  | Design and legacy schema store Aadhaar | Legal adviser   | BR-DATA-002            |
| S-17 | Statutory filing formats (PF ECR, ESIC, LWF forms, TDS return) and due dates                                                                                                  | `payroll.md` (statutory filings)       | Payroll / CA    | BR-PAY-001, BR-TAX-002 |
| S-18 | Tax-free reimbursement limits (fuel ₹1,600 a month, phone ₹1,000 a month, LTA ₹30,000 a year, books ₹6,000 a year) and their tax treatment                                    | `payroll.md`                           | CA              | BR-CLM-001             |
