# Prompt 02 Supplemental Instruction

- **Status:** Approved by the project owner, 2026-12-05
- **Applies to:** `prompts/02_REQUIREMENTS_AND_TRACEABILITY.md`, which is not edited
- **Precedence:** the owner's direct instructions, then this supplement, then Prompt 02

Prompt 02 remains a requirements and traceability exercise. Apply everything below in addition to it.

## 1. Do

- Write testable acceptance criteria for every requirement.
- Identify the UI workflows and the interaction states each one needs: loading, empty, error, success and disabled.
- Record responsive requirements (mobile, tablet, desktop) and accessibility requirements (WCAG 2.2 AA, keyboard, screen readers).
- Map each requirement to its test layers: Go unit, PostgreSQL integration, API contract, component, accessibility and Playwright end-to-end.
- Mark requirements that need strict test-first development, as listed in the [engineering quality and TDD policy](../../docs/engineering/ENGINEERING_QUALITY_AND_TDD_POLICY.md).
- Mark unresolved rules that block testing, with a link to the decision register entry.
- Keep the approved design-system constraints in the [frontend UI engineering standard](../../docs/engineering/FRONTEND_UI_ENGINEERING_STANDARD.md).
- For each module, note where Emil Kowalski skills, Modern Web Guidance and Impeccable will be used during implementation.
- Classify every requirement as exactly one of: approved business decision; verified legacy behaviour; design-derived requirement; confirmed statutory requirement; proposed recommendation; unverified assumption; unresolved business decision.

## 2. Include the approved decisions

- **Company identity:** Acubetech Solutions (`https://acubetechnologies.in`) is the first customer company. It is separate from the SaaS product name.
- **Google sign-in:** OIDC, including Workspace accounts, with verified email. A company email domain never grants privileged access by itself. Access follows invitation or admin provisioning.
- **Password sign-in:** with either the registered email or the employee ID (for example `ATS-00001`). The prefix is configurable per company, IDs are generated without duplicates under concurrency, and both identifiers resolve to the same account. Secure hashing, rate limiting, lockout and recovery are required. The employee ID is an identifier, not a password.
- **Tenancy:** each customer company is a separate tenant. A user belongs to exactly one company, with no company switcher. Platform admin and organization admin roles are separate. The backend enforces tenant isolation.

These answer ORG-001, AUTH-001 and AUTH-002 in `.project/BUSINESS_RULE_DECISIONS.md`. Update those entries and keep their history.

> **Note, 2026-12-05:** At the architecture gate the owner set the employee ID format to `ATS-000001` (six digits), replacing the five-digit example below.
>
> **Note, 2026-12-05:** Prompt 02 renamed decision register entries with a `BR-` prefix. These are now `BR-ORG-001`, `BR-AUTH-001` and `BR-AUTH-002`, recorded as approved.

## 3. Correct Prompt 18 for the tenancy decision

Prompt 18's end-to-end journey 2 mentions organization switching. That conflicts with the one-company-per-user decision. Record the conflict and replace it with a test that a user cannot reach a second company.

## 4. Do not

- Implement UI components or backend features.
- Install application dependencies.
- Start module implementation.
- Invent business, payroll, tax or statutory rules. Payroll stays blocked until rules are approved by a qualified specialist.
- Edit the original prompt files.

## 5. Gate

Stop at the end of Prompt 02 for the owner's review. Do not start Prompt 03 without explicit approval.
