# Technology Baseline

> **Update, 2026-12-05:** Gate 1 upgraded `next` from 16.3.8 to 16.4.6, approved on 2026-12-02 with documented security exceptions. The details, remaining advisories and accepted exceptions are in [security/2026-12-02-nextjs-remediation.md](security/2026-12-02-nextjs-remediation.md). The tables below are the discovery snapshot and are kept for history. Installed versions on 2026-12-05: `next` 16.4.6, `react` and `react-dom` 19.2.8, `typescript` 7.0.2, `eslint` 10.9.1, `prettier` 3.9.6, `turbo` 2.11.13. A private GitHub remote now exists, so the "No remote is configured" note below is out of date.

Checked on 2026-12-02. "Latest" for npm packages comes from `pnpm outdated`. Nothing was installed or upgraded.

## Runtime and tools

| Tool       | On this machine            | Official status                                                      | Note                                            |
| ---------- | -------------------------- | -------------------------------------------------------------------- | ----------------------------------------------- |
| Node.js    | 26.13.1                    | 26 is Active LTS since 28 October 2026; 26.14.0 released 30 November | Root `engines` allows 24 or later               |
| pnpm       | 11.25.0                    | Not checked                                                          | Pinned in `packageManager`                      |
| Go         | 1.27.4                     | 1.27.4 released 10 November 2026                                     | Not used yet                                    |
| PostgreSQL | Client (`psql`) 13.23 only | 19 released 19 November 2026; 15 to 19 supported                     | 13 is unsupported. Server version needs an ADR. |
| Docker     | 29.9.3 client              | Not checked                                                          | The Docker engine was not running               |
| GitHub CLI | 2.102.0                    | Not checked                                                          | No remote is configured                         |

## Main packages

| Package              | Installed | Latest                   |
| -------------------- | --------- | ------------------------ |
| `next`               | 16.3.8    | 16.4.6                   |
| `react`, `react-dom` | 19.2.8    | 19.3.1                   |
| `typescript`         | 7.0.2     | Not reported as outdated |
| `turbo`              | 2.11.13   | Not reported as outdated |
| `eslint`             | 10.9.1    | 10.16.0                  |
| `prettier`           | 3.9.6     | 3.10.1                   |

Next.js 16 is the Active LTS line.

## Security advisories

`FACT` `pnpm audit` reports 21 advisories: 3 critical, 8 high and 10 moderate. Production dependencies account for 12: 2 critical, 4 high and 6 moderate.

| Severity | Package                                                      | Installed | Fixed in | Advisory                                                                  |
| -------- | ------------------------------------------------------------ | --------- | -------- | ------------------------------------------------------------------------- |
| Critical | `next`                                                       | 16.3.8    | 16.4.1   | GHSA-2464-fhr4-w9xw: remote code execution through SVG image optimization |
| Critical | `next`                                                       | 16.3.8    | 16.4.1   | GHSA-673q-mjm6-r5xr: remote code execution in some `use cache` functions  |
| Critical | `cross-spawn`                                                | 7.0.6     | 7.1.0    | GHSA-ghv9-86vm-4v8m: command injection on Windows. Comes from ESLint.     |
| High     | `next`                                                       | 16.3.8    | 16.4.1   | GHSA-p3m5-59mp-jv5r: denial of service with Server Actions                |
| High     | `sharp`                                                      | 0.35.4    | 0.35.5   | GHSA-wq5f-xc86-pv6w                                                       |
| High     | `nanoid`, `source-map-js`, `zod`, `picomatch`, `flatted` (2) | Various   | Various  | Indirect dependencies                                                     |

Six of the moderate advisories are also in `next`, and are fixed in 16.4.5.

The starter app does not use `use cache`, Server Actions or user-supplied images, and nothing is deployed. Whether the app is exploitable today was not tested.

`RECOMMENDATION` Upgrade `next` to 16.4.6 as a separate approved change, then rerun the audit and all checks. Do this before feature work.

## Decisions left for architecture

PostgreSQL version and hosting, Go libraries, migration tool, queue, file storage, sign-in, test tools and deployment are all undecided. They belong to prompt 03 and need decision records.

## Sources

- [Next.js support policy](https://nextjs.org/support-policy)
- [Node.js release schedule](https://github.com/nodejs/release) and [releases](https://github.com/nodejs/node/releases)
- [PostgreSQL versioning policy](https://www.postgresql.org/support/versioning/)
- [Go release history](https://go.dev/doc/devel/release)

These were read through web search summaries, not the full pages. Recheck them when versions are pinned.
