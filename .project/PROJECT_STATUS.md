# Project Status

Updated on 2026-12-05.

| Item                    | Status                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Current phase           | 03 Architecture and ADRs                                                                                                                   |
| Phase status            | Complete, at the architecture gate, awaiting the project owner's review                                                                    |
| Next phase              | 04 Database and migrations (with 05, 06, 17 to follow). **Not started and not approved.**                                                  |
| Earlier gates           | 01 discovery; Gate 1 (Next.js 16.4.6, with documented exceptions); engineering foundation and UI tooling; Gate 2 requirements (2026-12-05) |
| Product modules         | None started                                                                                                                               |
| Approved decisions      | BR-ORG-001, BR-AUTH-001 to BR-AUTH-004, BR-SCOPE-001, X-14, and parts of BR-HR-001 and BR-SEC-001                                          |
| Approved business rules | None for HR, attendance, leave, payroll, tax or statutory matters                                                                          |
| Repository              | Private GitHub remote `hprabhash/acube-hrms`; `master` and `develop` pushed                                                                |

## Prompt 03 deliverables

- `docs/architecture/`: system overview, module boundaries, data flows, security boundaries, deployment topology
- [ARCHITECTURE_BASELINE.md](ARCHITECTURE_BASELINE.md) and 13 decision records in [decisions/](decisions/README.md), all Proposed
- Gate 2 requirements documents are in `docs/product/` and the `.project/` registers

## Waiting on the project owner

1. Approval of the 13 ADRs, or the ones to change
2. The remaining foundation answers: Q-03 (lockout and session lifetimes), Q-04 (employee ID width and start), Q-07 to Q-10 and Q-27 (hosting) in [ASSUMPTIONS_AND_OPEN_QUESTIONS.md](ASSUMPTIONS_AND_OPEN_QUESTIONS.md)
3. The original employee handbook, any legacy API documents and a named CA or payroll specialist
4. HR, delivery and IT policies for approvals, attendance, leave, timesheets and assets

## Standing limits

- Work on feature branches. At the end of each approved phase, merge into `develop` and `master` and push, as the owner directed on 2026-12-05.
- Do not start the next phase without the project owner's approval.
- Do not invent business, payroll, tax or statutory rules. Payroll stays blocked.
