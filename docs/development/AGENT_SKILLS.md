# Agent Skills and Tooling

- **Status:** Approved by the project owner, 2026-12-05. ECC and Impeccable installed the same day.
- **Covers:** the UI skills and tooling integration guide, and the ECC and Codex integration plan
- **Related:** [Frontend UI engineering standard](../engineering/FRONTEND_UI_ENGINEERING_STANDARD.md), [Engineering quality and TDD policy](../engineering/ENGINEERING_QUALITY_AND_TDD_POLICY.md)

## 1. What is installed

All of these are developer tools. None is an application dependency, and none runs in CI.

| Tool                      | Scope                                  | Location                                        | Source                                                                             | License    |
| ------------------------- | -------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------- | ---------- |
| Emil Kowalski skills (13) | This project, Claude Code only, copied | `.claude/skills/`                               | `emilkowalski/skills` at commit `f2a50de`                                          | MIT        |
| Modern Web Guidance skill | This project, Claude Code only, copied | `.claude/skills/modern-web-guidance/`           | `GoogleChrome/modern-web-guidance`, CLI 1.0.3, skill version `2026_11_26-0b45137d` | Apache-2.0 |
| Codex plugin              | User level, installed earlier          | Claude Code plugin `codex@openai-codex` 1.0.6   | `openai/codex-plugin-cc`                                                           | Apache-2.0 |
| Impeccable skill          | This project, Claude Code only, copied | `.claude/skills/impeccable/`                    | `pbakaus/impeccable` at commit `fd00b34`, version 4.8.2                            | Apache-2.0 |
| ECC plugin                | This project, hooks off                | `.claude/settings.json` enables `ecc@ecc` 2.2.3 | `affaan-m/ECC`, through `ecc-universal` 2.2.3 guided install                       | MIT        |

`skills-lock.json` at the repository root records the source, commit and content hash of every project skill. Both it and `.claude/skills/` are excluded from Prettier, so the hashes stay valid.

### Emil Kowalski skills

Installed: `emil-design-eng`, `animate`, `animation-performance`, `animation-vocabulary`, `choreograph`, `review-animations`, `improve-animations`, `find-animation-opportunities`, `remove-animations`, `fix-layout-shift`, `break-ui`, `ask-sonner`, `mobile-native`.

Not installed, and why:

| Skill                          | Reason                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| `animate-expo`, `write-swift`  | React Native and Swift are not in the stack                                          |
| `apple-design`                 | Brings its own visual style, which could compete with the ACUBE design system        |
| `pick-ui-library`, `prototype` | Suggest alternative libraries or designs; the stack and designs are already approved |
| `learn-taste`                  | Writes design rules into project files by itself                                     |
| `gestures`                     | No drag or swipe interactions are planned yet                                        |
| `ask-emil`                     | A router over the whole set, including skills not installed                          |

### Security notes

- The skills installer showed security assessments. For Modern Web Guidance, Socket raised one "gptAnomaly" alert (critical) and Snyk rated it medium risk. The installed files are guide text only. Its code runs through `npx` when searched, and downloads the latest published version each time.
- The Modern Web Guidance skill asks agents to request permission to run its `npx` command, and calls itself mandatory for every HTML, CSS and client-side task. In this project it is used selectively, as set in the frontend standard, and no permission rules were changed for it.
- `fix-layout-shift` includes `scripts/shifts.cjs`, which drives a local browser against `localhost` and can call `ffmpeg`. Read it before running it.
- Skills run with the agent's full permissions. Review the diff of any update before committing it.

### Telemetry

Modern Web Guidance sends anonymous usage data to Google unless `DISABLE_TELEMETRY=1` is set. Setting it is recommended for this project.

## 2. Verify and update

### Verify

```sh
npx -y skills@latest list
npx -y modern-web-guidance@latest search "light dismiss dialog"
npx -y modern-web-guidance@latest legacy-scan apps/web/app --json
```

Expected: 15 project skills listed for Claude Code, search results returned, and a scan report. Start a new Claude Code session after installing or updating, so that it picks up the skills.

On 2026-12-05 all three checks passed. The scan of `apps/web/app` found no legacy patterns in 4 files.

### Restore on another machine

The skill files are committed, so a fresh clone already has them. `npx -y skills@latest install` restores them from `skills-lock.json` if needed.

### Update

1. Create a branch.
2. Run `npx -y skills@latest update --project`, or `npx -y modern-web-guidance@latest update`.
3. Read the diff of `.claude/skills/` and `skills-lock.json`.
4. Commit only after review.

Never install these globally or with `--all`. Never add the install commands to CI.

## 3. Impeccable

Installed on 2026-12-05 for this project only, as a copied skill. How to use it is set in the [frontend UI engineering standard](../engineering/FRONTEND_UI_ENGINEERING_STANDARD.md): review commands only, and no `init`, `document`, `extract` or `live` without approval.

Security notes:

- The installer's assessments: Socket raised one "gptAnomaly" alert (critical), and Snyk rated it **critical risk** with 3 issues.
- Its launcher, `scripts/impeccable`, runs a native engine binary. On first use it downloads the binary from the project's GitHub releases into a user-level cache, and checks it against `engine-checksums.txt`. The skill tells the agent to run `impeccable context` once per session.
- `live` starts a local browser server on `localhost`, and `init` can install an edit hook. Neither has been run.
- The copy in the CSI Payanam project is separate and was not reused.

## 4. ECC (Everything Claude Code)

### Current state

- Installed on 2026-12-05 through the guided installer: `npx ecc-universal@2.2.3 install --guided --harness claude --claude-scope project --claude-hooks off`. A dry run came first.
- The native `ecc@ecc` plugin 2.2.3 is enabled at **project** scope in `.claude/settings.json`, with the `ecc` marketplace pointing at `https://github.com/affaan-m/ECC.git`. Its skills, agents and commands are available as `ecc:*`.
- **Hooks are off.** The installer warned that even the `minimal` hook profile can modify source files automatically, rewrite commands and terminate processes, send conversation text to an external LLM, manage MCP processes, and deny or alter tool calls. Those conflict with gate control and data rules, so hooks stay off until each one is reviewed and approved. The installer stored `hooks_enabled: false` under `pluginConfigs` in the user-level `~/.claude/settings.json`.
- Not installed: ECC rule packs, or a manual copy of ECC files.
- Each team member's Claude Code asks to trust the project's marketplace and plugin the first time they open the repository.
- The plugin is large: 72 agents and over 400 skills. Use it selectively, as mapped below. The record is in `.project/ECC_ADOPTION_REPORT.md`.

### Mapping to use

| Area          | ECC agents                                                       | ECC skills                                                              |
| ------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Architecture  | `architect`, `code-architect`, `planner`                         | `architecture-decision-records`, `hexagonal-architecture`, `api-design` |
| Go backend    | `go-reviewer`, `go-build-resolver`                               | `golang-patterns`, `golang-testing`                                     |
| PostgreSQL    | `database-reviewer`                                              | `postgres-patterns`, `database-migrations`                              |
| Next.js       | `react-reviewer`, `typescript-reviewer`, `react-build-resolver`  | `nextjs-turbopack`, `react-patterns`, `frontend-patterns`               |
| UI design     | None; use Emil skills and Impeccable                             | `design-system`, `frontend-design-direction`                            |
| Accessibility | `a11y-architect`                                                 | `accessibility`, `frontend-a11y`                                        |
| Performance   | `performance-optimizer`                                          | `react-performance`                                                     |
| Testing       | `tdd-guide`, `e2e-runner`, `pr-test-analyzer`                    | `tdd-workflow`, `react-testing`, `e2e-testing`                          |
| Security      | `security-reviewer`                                              | `security-review`, `security-scan`                                      |
| Code review   | `code-reviewer`, `silent-failure-hunter`, `type-design-analyzer` | None                                                                    |

Where an ECC skill overlaps an installed Emil or Modern Web Guidance skill, the ACUBE frontend standard decides. ECC's `design-system` and `frontend-design-direction` skills must not override the approved ACUBE designs.

## 5. Codex

- The `codex@openai-codex` plugin 1.0.6 is installed at user level and signed in with ChatGPT.
- The automatic review gate is **off** and stays off.
- Use `/codex:review --base <branch>` for a standard read-only review, and `/codex:adversarial-review --base <branch> <focus>` for a focused one.
- Claude remains the lead engineer and assesses every Codex finding.
- If Codex is unavailable or out of credits, Claude continues and records that independent review was unavailable.
- Reviews send the reviewed code to OpenAI and count against the signed-in account's limits.

## 6. Future autonomous controller

Prompt `00_AUTONOMOUS_CONTROLLER.md` is not active. Before it is used:

1. Done: the owner approved this tooling, the quality policy and the Definition of Done, and ECC and Impeccable are installed.
2. Any ECC hook is reviewed and approved before it is turned on.
3. The controller works one vertical slice at a time and stops at every gate.
4. It runs the quality gates and records evidence, and requests Codex review when available.
5. It never merges, pushes, deploys, provisions paid services or approves a gate.
