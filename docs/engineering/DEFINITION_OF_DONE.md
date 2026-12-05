# Definition of Done

- **Status:** Proposed, awaiting the project owner's approval
- **Related:** [Engineering quality and TDD policy](ENGINEERING_QUALITY_AND_TDD_POLICY.md)

A piece of work is done only when every applicable item below is true and recorded. If an item does not apply, say why.

## Every change

- [ ] Scope matches the approved request, with no unrelated changes.
- [ ] Type checks, lint and build pass.
- [ ] All relevant tests ran and passed. Exact commands and results are recorded.
- [ ] No test was weakened, skipped or deleted to get a pass.
- [ ] No secrets, credentials or personal data are committed.
- [ ] Documentation is updated where behaviour, API or setup changed.
- [ ] Independent review was requested if Codex is available, or its absence is recorded.
- [ ] Remaining risks and open decisions are listed.

## Business logic

- [ ] Requirements and acceptance criteria exist and are approved.
- [ ] TDD evidence (RED, GREEN, REFACTOR) is recorded for critical logic.
- [ ] Tenant-isolation tests cover every new query, job, report, export and file path.
- [ ] No unapproved business, payroll or statutory rule is implemented or tested as fact.
- [ ] Database changes have migration, constraint and concurrency tests.

## API

- [ ] The OpenAPI contract is updated and validated.
- [ ] Contract, authentication, authorization and error-handling tests pass.

## User interface

- [ ] Built with the approved design system: shadcn/ui, ReUI, Tailwind and ACUBE semantic tokens.
- [ ] Loading, empty, error, success and disabled states are implemented.
- [ ] Keyboard navigation, focus and screen reader labels work.
- [ ] Responsive behaviour is checked at mobile, tablet and desktop widths, in light and dark themes.
- [ ] Motion has a purpose and respects reduced-motion preferences.
- [ ] Component tests and critical Playwright workflows pass.
- [ ] Design review is complete, and screenshots and a manual testing checklist are attached.

## Gate

- [ ] The owner has reviewed the result. Work does not move to the next module or gate without explicit approval.
