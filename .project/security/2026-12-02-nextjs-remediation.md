# Next.js Security Remediation

- **Date:** 2026-12-02
- **Branch:** `fix/nextjs-security-upgrade`, from `develop` at `ff0c5e8`
- **Commits:** `487b4ed` (Next.js upgrade), `6c4c44f` (`cross-spawn` and corrections to this report), then a documentation-only commit (final review and approval)
- **Status:** Gate 1 is **APPROVED WITH DOCUMENTED SECURITY EXCEPTIONS** by the project owner, 2026-12-02

## Result

Counts are from `pnpm audit`.

| Dependencies     | Before (`ff0c5e8`)                  | After `487b4ed`                   | After the follow-up   |
| ---------------- | ----------------------------------- | --------------------------------- | --------------------- |
| Production       | 12: 2 critical, 4 high, 6 moderate  | 0                                 | 0                     |
| Development only | 9: 1 critical, 4 high, 4 moderate   | 9: 1 critical, 4 high, 4 moderate | 8: 4 high, 4 moderate |
| Total            | 21: 3 critical, 8 high, 10 moderate | 9: 1 critical, 4 high, 4 moderate | 8: 4 high, 4 moderate |

`pnpm audit` cannot see code bundled inside other packages. Next.js bundles a vulnerable copy of `cross-spawn`, which these counts leave out. See "The copy bundled in Next.js" below.

## Accepted security exceptions

The project owner approved Gate 1 with these three exceptions. They remain open.

1. **Bundled `cross-spawn` 7.0.3:** the vulnerable copy inside Next.js 16.4.6 stays until a fixed Next.js release is available.
2. **Linting tools:** 8 development advisories remain, 4 high and 4 moderate.
3. **Test coverage:** there are no automated tests, and no Linux testing has been performed.

## Changes

| Package         | Before | After  | How                                                        |
| --------------- | ------ | ------ | ---------------------------------------------------------- |
| `next`          | 16.3.8 | 16.4.6 | `apps/web/package.json`, exact version                     |
| `sharp`         | 0.35.4 | 0.35.6 | Lockfile, required by the new `next` version               |
| `nanoid`        | 3.3.17 | 3.3.20 | Lockfile only, within the existing range                   |
| `source-map-js` | 1.2.1  | 1.3.0  | Lockfile only, within the existing range                   |
| `cross-spawn`   | 7.0.6  | 7.1.2  | Follow-up commit. Lockfile only, within the existing range |

Platform packages for `next` and `sharp` moved with them. React stays at 19.2.8, which `next` 16.4.6 accepts (`^19.0.0`). No application code changed.

### `semver` and Babel

**Correction:** the first version of this report said `semver` moved from 7.8.5 to 7.8.6 as a dependency of `sharp`. That was incomplete. Version 7.8.6 was added, 7.8.5 is still installed, and two Babel packages also use the new version.

| Package that uses `semver`                         | `semver` before | `semver` after |
| -------------------------------------------------- | --------------- | -------------- |
| `sharp` (0.35.4, now 0.35.6)                       | 7.8.5           | 7.8.6          |
| `@babel/core` 8.0.1                                | 7.8.5           | 7.8.6          |
| `@babel/helper-compilation-targets` 8.0.0          | 7.8.5           | 7.8.6          |
| `@babel/eslint-parser` 8.0.1                       | 7.8.5           | 7.8.5          |
| `@babel/helper-create-class-features-plugin` 8.0.1 | 7.8.5           | 7.8.5          |
| `@babel/core` 7.29.7                               | 6.3.1           | 6.3.1          |
| `@babel/helper-compilation-targets` 7.29.7         | 6.3.1           | 6.3.1          |

The Babel packages themselves did not change version.

## Why Next.js 16.4.6

- Next.js 16 is the Active LTS line.
- The published Next.js advisories that affect 16.3.8 are fixed by 16.4.5 or earlier.
- 16.4.6 was published on 9 November 2026 and is the newest 16.4 release.
- 16.5.0 was published on the day of this work. It is a new minor release with no time in use, and no published advisory requires it.

## Next.js advisories resolved

| Advisory            | Severity | Fixed in | Subject                                                    |
| ------------------- | -------- | -------- | ---------------------------------------------------------- |
| GHSA-2464-fhr4-w9xw | Critical | 16.4.1   | Remote code execution through SVG image optimization       |
| GHSA-673q-mjm6-r5xr | Critical | 16.4.1   | Remote code execution in some `use cache` functions        |
| GHSA-p3m5-59mp-jv5r | High     | 16.4.1   | Denial of service with Server Actions                      |
| GHSA-pc58-hwjq-p385 | Moderate | 16.4.5   | Response disclosure between clients on self-hosted servers |
| GHSA-rhh4-g77r-r9qj | Moderate | 16.4.5   | Cache disclosure between users with binary arguments       |
| GHSA-7qx7-33qx-rqx2 | Moderate | 16.4.5   | SVG rejection bypass in image optimization                 |
| GHSA-mfr8-8qww-v76h | Moderate | 16.4.5   | Information disclosure through `unstable_cache()`          |
| GHSA-vc7v-qv4w-wrv8 | Moderate | 16.4.5   | Cache leak in nested `use cache` functions                 |
| GHSA-f3mh-rxg3-f5g2 | Moderate | 16.4.5   | HttpOnly cookie exposure on Edge runtime routes            |

The update also resolves GHSA-wq5f-xc86-pv6w (`sharp`), GHSA-2v37-7h3g-55p8 (`nanoid`) and GHSA-68fv-2mgg-jv7q (`source-map-js`), all high.

## `cross-spawn`

### The vulnerability

On Windows, `cross-spawn` runs batch files such as `npx.cmd` through `cmd.exe`. In affected versions, a crafted argument or command can break out of its quotes and run other commands. These three advisories affect Windows only.

| Advisory            | Severity                                      | Fixed in | Subject                                              |
| ------------------- | --------------------------------------------- | -------- | ---------------------------------------------------- |
| GHSA-ghv9-86vm-4v8m | Critical (GitHub database), high (maintainer) | 7.1.0    | Command injection through batch file arguments       |
| GHSA-w3gc-668g-rf8f | High (maintainer)                             | 7.1.1    | Command injection through the command name           |
| GHSA-m6qr-m48x-3xhh | Medium (maintainer)                           | 7.1.0    | Argument injection through backslashes before quotes |

**Correction:** the first version of this report gave 7.1.0 as the fix. Version 7.1.0 is still affected by GHSA-w3gc-668g-rf8f. On 2026-12-02 that advisory was in the maintainer's repository but not in the results from the GitHub advisory database, so an audit based on that database would not flag 7.1.0.

### Why 7.1.2

- It is past every fix above. On 2026-12-02, no advisory in the GitHub database or the maintainer's repository affected it.
- It also fixes a fault, introduced in 7.1.0, that stopped some batch files from finding their own folder.
- ESLint accepts it (`^7.0.6`), so no override or direct dependency was needed.
- 8.0.0 is outside ESLint's range and has breaking changes.

### Affected path in ESLint

ESLint 10.9.1 was the only package that depended on 7.0.6. These ESLint commands start programs through it:

| ESLint command                      | What it runs                          | Caller-supplied input     |
| ----------------------------------- | ------------------------------------- | ------------------------- |
| `eslint --inspect-config -c <path>` | `npx @eslint/config-inspector@latest` | Yes, the config file path |
| `eslint --init`                     | `npm init @eslint/config@latest`      | No, fixed arguments       |
| `eslint --mcp`                      | `npx @eslint/mcp@latest`              | No, fixed arguments       |
| `eslint --env-info`                 | `npm` version and package checks      | No, fixed arguments       |

No script in this repository uses these options, and ordinary linting does not start programs this way. An attacker would have to influence the ESLint command that a developer runs.

### The copy bundled in Next.js

Next.js 16.4.6 ships its own compiled copy in `next/dist/compiled/cross-spawn`. Its source declares version 7.0.3. This copy is **not patched**, and the test below shows it is still open to injection. Next.js 16.5.0 and the canary branch also declare 7.0.3, so there was no fixed Next.js release on 2026-12-02. Version 7.0.3 is also in the range of GHSA-3xgq-45jj-v275, a high-severity denial of service fixed in 7.0.5.

Its use in this project was traced on Windows:

| Command      | Programs started through the bundled copy                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| `next build` | `node.exe`, twice, for the TypeScript check. It is not a batch file, so it does not reach the injection flaw |
| `next start` | None                                                                                                         |
| `next dev`   | None                                                                                                         |

These runs were not interactive. The server runs covered the home page, an unknown page and the image optimizer.

**Correction:** earlier versions of this report left out the first and last routes below. These routes were read in the Next.js source and were not run.

| Route                                                | What it can start on Windows                                         |
| ---------------------------------------------------- | -------------------------------------------------------------------- |
| Security upgrade menu in `next dev` and `next build` | `next upgrade --agent`, and from there the programs in the next row  |
| `next upgrade`                                       | Package runners such as `npx`, and coding agents such as `codex.cmd` |
| Automatic install of missing TypeScript packages     | The package manager, with package names chosen by Next.js            |
| `next experimental-test`                             | Playwright                                                           |
| `next info`                                          | `dumpbin.exe` only, which is not a batch file                        |

#### The security upgrade menu

- **When it appears:** `experimental.agentUpgrade` is `security` by default. In an interactive terminal, `next dev` and `next build` check for advisories and can offer **Upgrade now** if one affects the installed version. `next start` does not check.
- **What it does:** **Upgrade now** can start `codex.cmd`, which is installed on the development computer, through the vulnerable copy. The upgrade prompt is passed as an argument.
- **Exposure:** low. A person has to choose the upgrade. The prompt is built from local paths and Next.js release information. No way for a web request to influence it was found.
- **What to do:** choose **Skip**, and upgrade through a reviewed change instead. The menu skips by itself after ten seconds.

An override cannot replace bundled code. Patching the Next.js package by hand was not justified for this exposure.

## Verification

The follow-up checks ran on Windows, after removing `node_modules` and reinstalling from the lockfile.

**Correction:** an earlier version of this report gave Node.js 26.14.0 for every check. Two versions were used, because on this computer `pnpm` uses a different Node.js from the one that `node` starts directly.

| Node.js | Checks                                                                                                |
| ------- | ----------------------------------------------------------------------------------------------------- |
| 26.14.0 | Checks run through `pnpm`: install, build, type checks, lint, audit and `eslint --env-info`           |
| 26.13.1 | Checks run with `node` directly: injection tests, production and development servers, traced commands |

| Check                                  | Result                                                         |
| -------------------------------------- | -------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`       | Passed, 199 packages, lockfile unchanged                       |
| `cross-spawn` in the dependency tree   | One version, 7.1.2. Its hash matches the npm registry          |
| `cross-spawn` folders on disk          | 7.1.2, and the copy bundled in Next.js                         |
| `pnpm build --force`                   | Passed, with Next.js 16.4.6                                    |
| `pnpm check-types --force`             | Passed, 2 tasks                                                |
| `pnpm lint --force`                    | Passed, 2 tasks                                                |
| `pnpm audit --prod`                    | Passed, no known vulnerabilities                               |
| `pnpm audit`                           | **Exit code 1.** 8 advisories remain, all in development tools |
| `eslint --env-info`                    | Passed. It runs the real `npm` through 7.1.2                   |
| Production server and development mode | Home page 200, unknown page 404, SVG sent to the optimizer 400 |

### Windows injection test

A harmless `echo` command was passed as an argument to a stand-in `npx.cmd`. Nothing was downloaded.

| Route                                         | 7.0.6                | 7.1.2   | Bundled in Next.js   |
| --------------------------------------------- | -------------------- | ------- | -------------------- |
| Calling `cross-spawn` directly                | Injected command ran | Blocked | Injected command ran |
| `eslint --inspect-config` with a crafted path | Injected command ran | Blocked | Not applicable       |

A normal config path still worked with 7.1.2. This tests GHSA-ghv9-86vm-4v8m only. The fixes for the other two advisories are confirmed from the published version ranges, not by a test.

### Not tested

- **There are no automated tests in this repository.** The checks above are builds, static checks and manual runs.
- **No Linux testing has been performed.** Everything ran on Windows. The critical SVG advisory GHSA-2464-fhr4-w9xw concerns Linux servers, so its fix is confirmed by version only.

## Independent review

Codex reviewed both commits on 2026-12-02, read-only, through OpenAI's `codex` plugin 1.0.6. It has not reviewed the documentation-only commit that added this section.

### First review: `487b4ed` against `develop`

| Review                    | Codex verdict                                     |
| ------------------------- | ------------------------------------------------- |
| Standard                  | No actionable defect                              |
| Focused, with a checklist | Needs attention: one critical and one low finding |

#### Finding 1: `cross-spawn` 7.0.6

- **Codex, critical:** it is reachable through `eslint --inspect-config` and should block approval until upgraded or constrained.
- **Claude, low exposure in this project:** the route is real, and the first version of this report did not name it. No script uses it, but the fix was small enough to make now.
- **Outcome:** fixed with 7.1.2.

#### Finding 2: `semver` wording

- **Codex, low:** the report overstated the change as a single move.
- **Claude:** agreed.
- **Outcome:** corrected above.

#### Other results

- Codex found React 19.2.8 compatible, and no unexpected registries or missing hashes in the lockfile.
- Codex could not confirm the Next.js advisories, and did not rerun the checks or compare every hash with the registry.
- Claude compared all 40 packages added in `487b4ed` with the npm registry, and every hash matched.
- Claude found the second `cross-spawn` command injection advisory and the copy bundled in Next.js during the follow-up. Neither Codex review of `487b4ed` reported them.

### Final review: `6c4c44f` against `487b4ed`

| Review                    | Codex verdict                                   |
| ------------------------- | ----------------------------------------------- |
| Standard                  | No actionable defect                            |
| Focused, with a checklist | Needs attention: one medium and one low finding |

| Codex finding                                                          | Codex  | Claude's assessment                                                              | Outcome         |
| ---------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------- | --------------- |
| The list of bundled `cross-spawn` callers leaves out `next info`       | Medium | Correct, but low. On Windows it starts only `dumpbin.exe`, with no outside input | Corrected above |
| 7.1.2 is not in `node_modules`, so the test claims cannot be confirmed | Low    | Incorrect. ESLint resolves to 7.1.2, the only separately installed copy on disk  | No change       |

- Claude found the security upgrade menu route. Codex did not report it.
- Codex did not independently check the audit counts, the `semver` table or the remaining advisories. Claude checked them.
- Neither reviewer found a critical or high-severity actionable defect in `6c4c44f`.

## Remaining advisories

**Production dependencies:** `pnpm audit` reports none. The `cross-spawn` copy bundled in Next.js is a known exception that the audit does not detect.

**Development dependencies:** 8 advisories in 5 packages, 4 high and 4 moderate. All are in linting tools. They were left alone to keep this change minimal.

| Package         | Installed | Severity           | Fixed in | Used by                                                   |
| --------------- | --------- | ------------------ | -------- | --------------------------------------------------------- |
| `flatted`       | 3.3.3     | 2 high             | 3.4.2    | ESLint cache                                              |
| `picomatch`     | 2.3.1     | 1 high, 1 moderate | 2.3.2    | Next.js ESLint plugin                                     |
| `zod`           | 4.4.3     | 1 high             | 4.6.6    | React hooks ESLint plugin                                 |
| `minimatch`     | 10.2.6    | 2 moderate         | 11.0.8   | ESLint. The fix is outside the range ESLint 10.9.1 allows |
| `@humanfs/node` | 0.16.7    | 1 moderate         | 0.16.8   | ESLint                                                    |

No realistic way for outsiders to reach these in this repository was found. The patterns come from the project's own lint settings, the lint scripts do not use ESLint's cache, `zod` runs inside a lint plugin and not on user data, and no use of the affected `@humanfs/node` copy function was found in ESLint.

Six of the 8 have fixes within the version ranges already allowed. The two `minimatch` fixes do not.

Recommendation: update these in a separate change, once approved.

## Follow-up

- Next.js has announced a scheduled security release for 15 December 2026. Check it then, and expect another upgrade.
- At the same time, check whether Next.js has updated its bundled `cross-spawn`. Until it has, do not pass untrusted text to Next.js command-line tools on Windows, and choose **Skip** in the security upgrade menu.

## Sources

- [Next.js security advisories](https://github.com/vercel/next.js/security/advisories)
- [Next.js support policy](https://nextjs.org/support-policy)
- [Next.js December security release notice](https://nextjs.org/blog/upcoming-nextjs-security-release-december-2026)
- [`cross-spawn` maintainer advisories](https://github.com/moxystudio/node-cross-spawn/security/advisories)
- [`cross-spawn` releases](https://github.com/moxystudio/node-cross-spawn/releases)
- [GHSA-ghv9-86vm-4v8m in the GitHub advisory database](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)
- npm registry metadata and `pnpm audit`, read on 2026-12-02
