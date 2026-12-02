# Next.js Security Remediation

- **Date:** 2026-12-02
- **Branch:** `fix/nextjs-security-upgrade`, from `develop` at `ff0c5e8`
- **Status:** Complete, awaiting the project owner's review (Gate 1)

## Result

| Audit                   | Before                              | After                             |
| ----------------------- | ----------------------------------- | --------------------------------- |
| Production dependencies | 12: 2 critical, 4 high, 6 moderate  | 0                                 |
| All dependencies        | 21: 3 critical, 8 high, 10 moderate | 9: 1 critical, 4 high, 4 moderate |

## Changes

| Package         | Before | After  | How                                          |
| --------------- | ------ | ------ | -------------------------------------------- |
| `next`          | 16.3.8 | 16.4.6 | `apps/web/package.json`, exact version       |
| `sharp`         | 0.35.4 | 0.35.6 | Lockfile, required by the new `next` version |
| `nanoid`        | 3.3.17 | 3.3.20 | Lockfile only, within the existing range     |
| `source-map-js` | 1.2.1  | 1.3.0  | Lockfile only, within the existing range     |

Platform packages for `next` and `sharp` moved with them, and `semver` moved from 7.8.5 to 7.8.6 as a dependency of `sharp`. React stays at 19.2.8, which `next` 16.4.6 accepts (`^19.0.0`). No application code changed.

## Why 16.4.6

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

## Verification

| Check                            | Result                                                  |
| -------------------------------- | ------------------------------------------------------- |
| `pnpm install --frozen-lockfile` | Passed                                                  |
| `pnpm build --force`             | Passed, with Next.js 16.4.6                             |
| `pnpm check-types --force`       | Passed, 2 tasks                                         |
| `pnpm lint --force`              | Passed, 2 tasks                                         |
| `pnpm audit --prod`              | No known vulnerabilities                                |
| Production server, home page     | 200, expected content                                   |
| Production server, unknown page  | 404                                                     |
| SVG sent to the image optimizer  | Rejected with 400, because `dangerouslyAllowSVG` is off |

There are no automated tests in the repository. The server was run on Windows only.

## Remaining advisories

All nine are in linting tools, not in the production dependencies. They were left alone to keep this change minimal.

| Package         | Installed | Severity       | Fixed in | Note                                                                                     |
| --------------- | --------- | -------------- | -------- | ---------------------------------------------------------------------------------------- |
| `cross-spawn`   | 7.0.6     | Critical       | 7.1.0    | Command injection on Windows. ESLint uses it for special commands, not ordinary linting. |
| `flatted`       | 3.3.3     | High (2)       | 3.4.2    | ESLint cache                                                                             |
| `picomatch`     | 2.3.1     | High, moderate | 2.3.2    | Next.js ESLint plugin                                                                    |
| `zod`           | 4.4.3     | High           | 4.6.6    | React hooks ESLint plugin                                                                |
| `minimatch`     | 10.2.6    | Moderate (2)   | 11.0.8   | ESLint. The fix is outside the range ESLint 10.9.1 allows.                               |
| `@humanfs/node` | 0.16.7    | Moderate       | 0.16.8   | ESLint                                                                                   |

The fixed `cross-spawn` 7.1 releases were published on 28 and 29 November 2026. Recommendation: update the linting tools in a separate change, once approved.

## Follow-up

Next.js has announced a scheduled security release for 15 December 2026. Check it then, and expect another upgrade.

## Sources

- [Next.js security advisories](https://github.com/vercel/next.js/security/advisories)
- [Next.js support policy](https://nextjs.org/support-policy)
- [Next.js December security release notice](https://nextjs.org/blog/upcoming-nextjs-security-release-december-2026)
- npm registry metadata and `pnpm audit`, read on 2026-12-02
