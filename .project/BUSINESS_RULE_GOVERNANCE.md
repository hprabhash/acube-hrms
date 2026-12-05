# Reference Completeness and Business-Rule Governance

Set by the project owner on 2026-12-02. These rules apply to every phase and module. Where they are stricter than the implementation prompts, these rules win.

## Rules

1. Record missing API documentation and business policies in the discovery report and the requirements traceability register.
2. Do not invent legacy API behaviour, HR policies, attendance rules, leave entitlements, payroll calculations, tax rates, statutory deductions or compliance rules.
3. Distinguish verified facts, source-derived requirements, assumptions, recommendations and unresolved questions, using the labels below.
4. Treat the SQL Server schema as a legacy reference. Produce a documented SQL Server-to-PostgreSQL migration assessment before designing target migrations.
5. Treat prototype payroll and tax values as unapproved. Do not implement production payroll calculations until the applicable rules have been independently verified and explicitly approved.
6. Discovery and architecture work may proceed despite missing references. Mark affected implementation modules as `Blocked` when their required business rules are unresolved.
7. Maintain the [business-rule decision register](BUSINESS_RULE_DECISIONS.md) with the missing information, its owner, evidence required, proposed options and approval status.

## Statement labels

| Label            | Meaning                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------- |
| `FACT`           | Checked directly in the repository, a reference file or an official source.                                    |
| `SOURCE`         | A requirement stated by a reference. Cite the path. Being stated there does not make a business rule approved. |
| `ASSUMPTION`     | Not supported by a source. Needs approval before it is implemented.                                            |
| `RECOMMENDATION` | Proposed by the implementer. Needs a decision.                                                                 |
| `QUESTION`       | Unresolved. Must have an entry in the decision register if it concerns a business rule.                        |

## Approval

Only the project owner, or someone they name, can approve a rule. Record who approved it, the date and the evidence. Silence or continued work is not approval.
