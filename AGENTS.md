<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": true` in the root `turbo.json` or `turbo.jsonc` to opt in; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->

# ACUBE HRMS engineering rules

These rules apply to every agent working in this repository. The linked documents hold the detail.

- **Gates:** work in approved gates and stop at each one. Never merge, push, deploy or approve a gate without the owner's explicit instruction. Silence is not approval.
- **Quality and TDD:** follow [the engineering quality and TDD policy](docs/engineering/ENGINEERING_QUALITY_AND_TDD_POLICY.md) and [the Definition of Done](docs/engineering/DEFINITION_OF_DONE.md). Critical logic is test-first. Never weaken a test to get a pass, and never claim a check passed unless it ran.
- **Business rules:** never invent HR, attendance, leave, payroll, tax or statutory rules. Payroll is built with every statutory rate, ceiling and threshold as a configurable, versioned provisional default with its source (owner decision, 2026-12-12); never claim compliance until the owner approves the values. Decisions live in `.project/BUSINESS_RULE_DECISIONS.md`.
- **Tenancy:** every data path enforces tenant isolation in the backend. A user belongs to one company only.
- **UI:** follow [the frontend UI engineering standard](docs/engineering/FRONTEND_UI_ENGINEERING_STANDARD.md). The owner's design export of 2026-12-12, `docs/reference/design-2026-12-12-project/`, is the visual source of truth for composition and look (owner directive, 2026-12-12; see `.project/implementation/DESIGN_2026-12-12_INVENTORY.md`). The approved decisions of `docs/reference/design-2026-12-08-candidate/` (candidate r1, approved 2026-12-08; an overlay on `docs/reference/design-2026-12-08/`) still win where they conflict: security (for example X-25), accessibility and permissions. Record each conflict (IMP-074). Both override any skill's suggestions. `docs/reference/design/` is kept as history.
- **Tools:** project skills and their use are described in [agent skills and tooling](docs/development/AGENT_SKILLS.md). Do not install, update or remove skills, plugins or hooks without approval.
- **Testing:** see [the test strategy](docs/testing/TEST_STRATEGY.md).
- **Review:** request a read-only Codex review when it is available, and assess every finding. If it is unavailable, record that.
