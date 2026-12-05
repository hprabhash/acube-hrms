# Project Status

Updated on 2026-12-05.

| Item                    | Status                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Current phase           | 02 Requirements and traceability                                                                                                            |
| Phase status            | Complete, at Gate 2, awaiting the project owner's review                                                                                    |
| Next phase              | 03 Architecture and ADRs. **Not started and not approved.**                                                                                 |
| Earlier gates           | 01 discovery approved; Gate 1 (Next.js 16.4.6) approved with documented security exceptions; engineering foundation and UI tooling approved |
| Product modules         | None started                                                                                                                                |
| Approved decisions      | BR-ORG-001, BR-AUTH-001, BR-AUTH-002 and part of BR-HR-001 (tenancy, sign-in methods, one company per user, employee ID basics)             |
| Approved business rules | None for HR, attendance, leave, payroll, tax or statutory matters                                                                           |
| Repository              | Private GitHub remote `hprabhash/acube-hrms`; `master` and `develop` pushed                                                                 |

## Gate 2 deliverables

- Product documents in `docs/product/`: PRD, domain glossary, workflows, role and permission matrix, non-functional requirements
- [REQUIREMENTS_TRACEABILITY.csv](REQUIREMENTS_TRACEABILITY.csv), [CONFLICT_REGISTER.md](CONFLICT_REGISTER.md), [BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md), [ASSUMPTIONS_AND_OPEN_QUESTIONS.md](ASSUMPTIONS_AND_OPEN_QUESTIONS.md), [ROADMAP.md](ROADMAP.md), [module-dependency-map.md](module-dependency-map.md), [LEGACY_MIGRATION_ASSESSMENT.md](LEGACY_MIGRATION_ASSESSMENT.md)

## Waiting on the project owner

1. Review and approval of Gate 2
2. Answers to Q-01 to Q-10 in [ASSUMPTIONS_AND_OPEN_QUESTIONS.md](ASSUMPTIONS_AND_OPEN_QUESTIONS.md), which the foundation needs
3. The original employee handbook, any legacy API documents and a named CA or payroll specialist
4. HR, delivery and IT policies for approvals, attendance, leave, timesheets and assets

## Standing limits

- Work on feature branches. At the end of each approved phase, merge into `develop` and `master` and push, as the owner directed on 2026-12-05.
- Do not start the next phase without the project owner's approval.
- Do not invent business, payroll, tax or statutory rules. Payroll stays blocked.
