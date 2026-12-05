# Engineering Quality and TDD Policy

- **Status:** Proposed, awaiting the project owner's approval
- **Applies to:** all ACUBE HRMS code, tests and agent work
- **Related:** [Definition of Done](DEFINITION_OF_DONE.md), [Test strategy](../testing/TEST_STRATEGY.md), [Frontend UI engineering standard](FRONTEND_UI_ENGINEERING_STANDARD.md)

## 1. Principles

- Correctness, security and tenant isolation come before speed.
- Tests describe approved behaviour. A test never invents a business rule.
- Prefer the simplest design that meets a real requirement. Apply SOLID, DRY and clear separation of concerns, but add an abstraction only when a second real use or a documented requirement needs it.
- Never weaken, skip or delete a test to make a pipeline pass. Fix the code, or record why the test is wrong and get it approved.
- Agents never merge, push, deploy or approve a gate on their own.

## 2. Test-driven development

### The cycle

| Step     | What happens                                                                 | Evidence                                                  |
| -------- | ---------------------------------------------------------------------------- | --------------------------------------------------------- |
| RED      | Write the test first. Run it and watch it fail.                              | The failing run, showing it fails for the intended reason |
| GREEN    | Write the minimum code that makes the test pass. Keep meaningful assertions. | The passing run of the relevant tests                     |
| REFACTOR | Improve structure and naming without changing behaviour.                     | The full relevant suite passing again                     |

A RED failure must come from the missing or incorrect behaviour, not from a typo, a missing import or broken test setup.

### Where strict test-first is mandatory

- Business rules
- Authentication and session handling
- Authorization and role-based permissions
- Tenant isolation, including the one-company-per-user rule
- Employee ID generation, including concurrency and uniqueness
- Attendance and leave calculations
- Approval workflows
- Payroll and statutory calculations, **only after the rules are approved**
- Tax and other financial calculations
- Loans and repayments
- Asset custody
- Database integrity, constraints and concurrency
- Security-sensitive operations, such as recovery, lockout, tokens and file access

### Where strict test-first is not required

CSS, layout and visual adjustments do not need RED first. They are covered by component tests, accessibility checks, real-browser checks and design review instead. Behaviour inside a UI, such as a form's validation or a permission-dependent button, is still tested.

### Unresolved rules

If a rule is unapproved, such as a leave carry-forward limit or a statutory rate, do not write a test that assumes a value. Record it as **Blocked** with a link to the decision register entry. Payroll and statutory work stays blocked until a qualified CA or payroll specialist has approved the rules.

### Recording TDD evidence

For critical logic, the pull request or work record includes the test name, the failing output from RED and the passing output from GREEN. An agent never claims a test passed unless it actually ran.

## 3. Quality gates

A change is ready for review only when every applicable gate passes. "Applicable" is decided per change and stated in the review notes.

| Gate                                                  | Applies to                        |
| ----------------------------------------------------- | --------------------------------- |
| Requirements and acceptance criteria reviewed         | All feature work                  |
| TDD evidence recorded                                 | Critical logic listed above       |
| Unit and integration tests pass                       | All code                          |
| Tenant-isolation tests pass                           | Any data access, job or export    |
| API contract tests pass                               | Any API change                    |
| Type checks and lint pass                             | All TypeScript and Go             |
| Critical Playwright workflows pass                    | User-facing workflows             |
| Accessibility reviewed                                | All UI                            |
| Responsive layouts verified                           | All UI                            |
| Build succeeds                                        | All changes                       |
| Security review completed                             | Auth, data access, files, secrets |
| Documentation updated                                 | Behaviour, API or setup changes   |
| Independent review requested, when Codex is available | All changes                       |
| Manual testing checklist prepared                     | User-facing changes               |

If a gate cannot run, for example because a tool is not set up yet, the report says so plainly. It never counts as passed.

## 4. Review

- **Lead engineer:** Claude implements and self-reviews.
- **Independent review:** Codex reviews read-only when it is available, using the standard review and, for risky changes, a focused review with a checklist. If Codex is unavailable or out of credits, Claude continues and records that independent review was unavailable.
- **Claude's assessment:** Claude assesses every finding and records whether it was fixed, rejected with a reason, or deferred.
- **Owner approval:** the project owner approves each gate. Silence is never approval.

## 5. Flaky tests

Fix the root cause. A test may be quarantined only with an owner, a linked issue and an expiry date, and the quarantine is reported in the next gate review.
