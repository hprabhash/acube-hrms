# Project Status (master)

Updated on 2026-12-29. Living record: rewritten at the end of each unit. **No production deployment, legal sign-off or statutory compliance is claimed.**

## Where things stand

| Item | Status |
| --- | --- |
| Mode | Release preparation, under the owner's request of 2026-12-29. Defaults are recorded, never silent |
| Branch | `security/threat-model`, pushed; pull request 1 to `develop` is open and not merged. Merge, deploy, real data and real payroll need separate explicit permission |
| Last unit | IMP-429, every screen checked with fixes; before it the design session of 2026-12-29 (IMP-418 to IMP-428) |
| Next unit | The release checklist, `docs/operations/RELEASE_CHECKLIST.md` |
| Built modules | Every module of the design, with the limits in `implementation/KNOWN_LIMITATIONS.md`; per requirement in `implementation/REQUIREMENTS_IMPLEMENTATION_MATRIX.csv` |
| Not built | No deployment exists. Terraform, the images, SES, the real virus scanner and a real biometric device have never been run; see the checklist |
| Business rules | HR, attendance, leave, payroll and statutory rules are **provisional defaults** under the owner's directive, each a row in `BUSINESS_RULE_DECISIONS.md`, awaiting confirmation by the owner or a CA |

## Map of records

The 2026-12-14 directive names records under `docs/project-status/`. Their equivalents already existed here, so they are kept rather than duplicated:

| Directive's record | Kept in |
| --- | --- |
| MASTER-PROJECT-STATUS | this file |
| IMPLEMENTATION-TRACKER | `implementation/PRODUCT_COMPLETION_PLAN.md` (units) and `implementation/REQUIREMENTS_IMPLEMENTATION_MATRIX.csv` (per requirement: status, code, tests) |
| NEXT-ACTIONS, SESSION-HANDOFF | `implementation/SESSION_HANDOFF.md` |
| COMPLETED-WORK | `implementation/IMPLEMENTATION_PROGRESS.md` and `implementation/IMPLEMENTATION_CHANGELOG.md` |
| BLOCKERS-AND-RISKS | `implementation/KNOWN_LIMITATIONS.md`, `RISK_REGISTER.md`, `ASSUMPTIONS_AND_OPEN_QUESTIONS.md` |
| DECISION-REGISTER | `implementation/IMPLEMENTATION_DECISIONS.md` (IMP-nnn) and `BUSINESS_RULE_DECISIONS.md` (business rules and defaults) |
| TEST-AND-QUALITY-STATUS | `implementation/IMPLEMENTATION_TEST_EVIDENCE.md`, `implementation/CODE_REVIEW_LOG.md`, `QUALITY_DASHBOARD.md` |
| DESIGN-IMPLEMENTATION-STATUS | `implementation/DESIGN_2026-12-12_INVENTORY.md` |
| INDIAN-HR-PAYROLL-RESEARCH | `implementation/PAYROLL_STATUTORY_SOURCES.md` and `implementation/STATUTORY_RESEARCH_2026-12-12.md` |

## Standing limits

- Never merge or deploy, touch production, send real communications or process real payroll without separate explicit permission.
- Never invent HR, payroll, tax or statutory rules: each is a configurable, versioned, sourced default until the owner approves it.
- Every data path enforces tenant isolation in the backend and the database.
