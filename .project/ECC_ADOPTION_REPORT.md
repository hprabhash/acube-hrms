# ECC Adoption Report

- **Date:** 2026-12-05
- **Approved by:** the project owner, 2026-12-05
- **Follows:** `prompts/ECC_SKILL_ADOPTION.md`
- **Usage guide:** [Agent skills and tooling](../docs/development/AGENT_SKILLS.md)

## 1. Before installation

| Item                                         | Finding                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Global package                               | `ecc-universal` 2.2.3 at `C:\Program Files\nodejs\node_modules\ecc-universal`, MIT license |
| Package contents                             | 68 agents, 293 skills, 94 commands, hooks configuration, 23 rule sets                      |
| Claude Code plugin                           | Not installed at any scope                                                                 |
| Manual ECC files in `~/.claude` or `.claude` | None                                                                                       |
| Duplicate installs                           | None                                                                                       |

## 2. What was installed

| Item                                     | Value                                                                                                           |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Method                                   | Guided installer, native Claude plugin channel                                                                  |
| Dry run                                  | `npx ecc-universal@2.2.3 install --guided --harness claude --claude-scope project --claude-hooks off --dry-run` |
| Install                                  | Same command, with `--yes` instead of `--dry-run`                                                               |
| Plugin                                   | `ecc@ecc` 2.2.3, enabled                                                                                        |
| Scope                                    | Project: `.claude/settings.json`                                                                                |
| Marketplace                              | `ecc`, from `https://github.com/affaan-m/ECC.git`                                                               |
| Hooks                                    | Off                                                                                                             |
| Rules                                    | Not installed                                                                                                   |
| Plugin inventory reported by Claude Code | 72 agents, over 400 skills, 8 hook events (inactive)                                                            |

Files changed:

- `.claude/settings.json` (new, committed): adds the marketplace and enables the plugin.
- `~/.claude/settings.json` (user level, not in the repository): the installer added `pluginConfigs.ecc@ecc.options` with `hooks_enabled: false`. An `includeCoAuthoredBy: false` entry appeared in the same file during this session. It may not have come from ECC.

## 3. Why hooks are off

Before installing, the installer warned that even the `minimal` hook profile can:

1. Automatically format or modify project source files.
2. Rewrite commands, and start, replace or terminate processes.
3. Send conversation text to an external LLM.
4. Probe, launch or terminate MCP processes.
5. Automatically deny or alter edit, write, shell and configuration operations.
6. Persist session, cost and notification records.

Items 1, 2 and 5 could change work outside an approved gate. Item 3 could send project information to a third party. Hooks stay off until each one is reviewed and approved.

## 4. Capabilities to use

The mapping by area is in [Agent skills and tooling, section 4](../docs/development/AGENT_SKILLS.md). It covers: architecture, Go, PostgreSQL, Next.js, accessibility, performance, testing and TDD, security, and code review. UI design decisions stay with the ACUBE frontend standard, the Emil Kowalski skills and Impeccable.

## 5. Checks

| Check                                              | Result                                                                                                                        |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `claude plugin list`                               | `ecc@ecc` 2.2.3, project scope, enabled                                                                                       |
| No stacked install                                 | Confirmed: only the plugin, with no manual ECC files                                                                          |
| `ecc-universal doctor --target claude`             | Reported "No ECC install-state files found". The guided plugin channel may not write those files. Not treated as a failure.   |
| AgentShield scan (`ecc-agentshield scan --path .`) | **Not run.** Claude Code's permission check blocked the command. Run it manually, or allow it, then record the findings here. |

## 6. Open items

- Run and review an AgentShield scan.
- Review ECC hooks one by one if any automation is wanted later.
- Each team member trusts the project marketplace and plugin when first opening the repository in Claude Code.
