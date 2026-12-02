# Repository Audit

Checked on 2026-12-02 at `ff0c5e8`. Everything here is `FACT` unless labelled otherwise.

## Git

| Item          | State                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------ |
| Branches      | `master` at the initial commit `9209974`; `develop` at `ff0c5e8`; `feature/repository-discovery` |
| Remote        | None configured. The only copy of the history is on this machine.                                |
| Tags, stashes | None                                                                                             |
| Line endings  | `core.autocrlf` is `true` and there is no `.gitattributes`                                       |
| CI            | No `.github/` directory                                                                          |

## Workspace

pnpm 11.25.0 workspaces with Turborepo 2.11.13. `pnpm-workspace.yaml` covers `apps/*` and `packages/*`.

| Package                    | Contents                                                                                           |
| -------------------------- | -------------------------------------------------------------------------------------------------- |
| `web` (`apps/web`)         | Next.js App Router starter: one page, one layout, Geist fonts, default metadata, empty Next config |
| `@acube/ui`                | Three starter components: `Button` (shows a browser alert), `Card` and `Code`                      |
| `@acube/eslint-config`     | `base`, `next-js` and `react-internal` configurations                                              |
| `@acube/typescript-config` | `base`, `nextjs` and `react-library` configurations, with `strict` enabled                         |

Root scripts are `build`, `dev`, `lint`, `format` and `check-types`. There is no `test` script or Turborepo `test` task.

## Baseline checks

Run with `--force`, so no cached results.

| Command            | Result                                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| `pnpm build`       | Passed, 1 task                                                                                        |
| `pnpm check-types` | Passed, 2 tasks                                                                                       |
| `pnpm lint`        | Passed, 2 tasks                                                                                       |
| Tests              | None exist                                                                                            |
| `pnpm audit`       | 21 advisories: 3 critical, 8 high, 10 moderate. See [technology-baseline.md](technology-baseline.md). |

## Not present

| Area                                      | State                                                         |
| ----------------------------------------- | ------------------------------------------------------------- |
| Go backend, `services/`                   | Absent                                                        |
| `db/`, migrations, seed data              | Absent                                                        |
| `openapi/`, API routes, API client        | Absent                                                        |
| Authentication, sessions, permissions     | Absent                                                        |
| Tailwind CSS, shadcn/ui, ReUI             | Not installed                                                 |
| Test tools                                | Not installed                                                 |
| Queue, file storage, email, observability | Absent                                                        |
| Environment templates, Docker files       | Absent. No environment variables are used by the application. |
| Deployment configuration                  | Absent                                                        |

The root `README.md` lists `services/`, `db/` and `openapi/`, which are planned directories.

## Observations

- The ESLint configuration parses TypeScript with Babel and has no TypeScript-specific rules. Type errors are caught only by `check-types`.
- `@next/eslint-plugin-next` (16.3.4) and `eslint-plugin-turbo` (2.10.12) are behind `next` (16.3.8) and `turbo` (2.11.13).
- `packages/typescript-config` declares an MIT licence and public publishing settings left over from the starter. The package is marked private.

## Claude Code and ECC

- There is no project `.claude/` directory.
- `ecc-universal` 2.2.3 is installed globally through npm. Its package folder has 293 skill entries and 68 agent entries.
- ECC is not in the list of installed Claude Code plugins. Nothing was imported, installed or run.
- `RECOMMENDATION` Keep it that way until there is a specific need, then approve skills one by one.
