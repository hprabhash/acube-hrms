# Project Status

Updated on 2026-12-06.

| Item                    | Status                                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Current phase           | 05 API-first OpenAPI                                                                                                                                                     |
| Phase status            | Approved 2026-12-06. Committed and pushed on `api/openapi-contract`; not merged                                                                                          |
| Next phase              | Not approved. Prompt 04 is merged into `develop` (`cdad490`); `master` unchanged                                                                                         |
| Earlier gates           | 01 discovery; Gate 1 (Next.js 16.4.6); engineering foundation; Gate 2 requirements; 03 architecture (all ADRs accepted 2026-12-05); 04 database (merged into `develop`)  |
| Product modules         | None started                                                                                                                                                             |
| Approved decisions      | BR-ORG-001, BR-AUTH-001 to BR-AUTH-004, BR-SEC-001, BR-SCOPE-001, X-14, part of BR-HR-001 (format ATS-000001), ADR-001 to ADR-013, BR-PRJ-001, Prompt 05 scope decisions |
| Approved business rules | None for HR, attendance, leave, payroll, tax or statutory matters                                                                                                        |
| Repository              | Private GitHub remote `hprabhash/acube-hrms`; `master` at the Prompt 03 merge, `develop` at the Prompt 04 merge                                                          |

## Prompt 05 deliverables (approved)

- `openapi/`: contract source, canonical `openapi.yaml` (95 operations), lint configuration and check scripts
- `packages/api-client`: generated types and `createApiClient()`
- `docs/api/`: README, AUTHENTICATION, ERRORS, VERSIONING, EXAMPLES, TOOLING

## Prompt 03 deliverables

- `docs/architecture/`: system overview, module boundaries, data flows, security boundaries, deployment topology
- [ARCHITECTURE_BASELINE.md](ARCHITECTURE_BASELINE.md) and 13 decision records in [decisions/](decisions/README.md), all Proposed
- Gate 2 requirements documents are in `docs/product/` and the `.project/` registers

## Waiting on the project owner

1. Hosting provider, region and budget (BR-INFRA-001) and the email account (mostly SES): owner will provide later
2. The remaining foundation answers: Q-04 (prefix changes and legacy codes), Q-07 to Q-10 and Q-27 (hosting) in [ASSUMPTIONS_AND_OPEN_QUESTIONS.md](ASSUMPTIONS_AND_OPEN_QUESTIONS.md)
3. The original employee handbook, any legacy API documents and a named CA or payroll specialist
4. HR, delivery and IT policies for approvals, attendance, leave, timesheets and assets

## Standing limits

- Work on feature branches. At the end of each approved phase, merge into `develop` and `master` and push, as the owner directed on 2026-12-05.
- Do not start the next phase without the project owner's approval.
- Do not invent business, payroll, tax or statutory rules. Payroll stays blocked.
