# Project Status (master)

Updated on 2026-12-15. Living record: rewritten at the end of each unit. **No production deployment, legal sign-off or statutory compliance is claimed.**

## Where things stand

| Item | Status |
| --- | --- |
| Mode | Autonomous product completion under the owner's directives of 2026-12-11 and 2026-12-14. No phase gates; defaults are recorded, never silent |
| Branch | `security/threat-model`, local commits only. Push, merge, deploy, real data and real payroll need separate explicit permission |
| Last unit | IMP-119, uploads and employee documents API (download only when attached); before it IMP-124, exits and the end of sign-in (HR-010, AUTH-013), the help desk (IMP-117, IMP-118), the settlement calculation (IMP-125a) and the onboarding scope fix (IMP-128) |
| Next unit | IMP-121 onboarding API and database, then the announcement screens, help desk, exits (HR-011 on researched provisional defaults) and the rest (see `implementation/SESSION_HANDOFF.md`, section 4) |
| Built modules | Identity, organisation, users and roles, employees (no documents), audit and notifications, clients and projects, leave, attendance (no shifts), timesheets, assets, reports, dashboards, payroll setup, salary revisions, monthly and off-cycle runs, holds and releases, variance, arrears, mid-month revisions, loss of pay from unpaid leave, PAN with TDS at the higher rate without one, professional tax for women, unlocking an approved run, salary register, journal, bank advice, payslips, payroll reports, gratuity liability and the employee gratuity estimate, tax declarations, loans and advances, reimbursement claims |
| Not built | Exits and final settlement, onboarding, announcements, help desk, the PM dashboard, the client directory, platform admin, Google sign-in, email delivery, document uploads, shifts, tax proofs; see `implementation/PRODUCT_COMPLETION_PLAN.md` |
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

- Never push, merge or deploy, touch production, send real communications or process real payroll without separate explicit permission.
- Never invent HR, payroll, tax or statutory rules: each is a configurable, versioned, sourced default until the owner approves it.
- Every data path enforces tenant isolation in the backend and the database.
