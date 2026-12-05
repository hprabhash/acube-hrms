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

## Backend and tooling versions, checked 2026-12-05 (Prompt 03)

`FACT` Read directly from the sources below on 2026-12-05. These are the proposals in [ARCHITECTURE_BASELINE.md](ARCHITECTURE_BASELINE.md); none is installed in the repository yet.

| Item                                            | Current stable                                            | Source                                                                          |
| ----------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Go                                              | 1.27.4 (1.26.11 also supported); 1.27.4 installed locally | [go.dev/dl JSON](https://go.dev/dl/?mode=json)                                  |
| PostgreSQL                                      | 19.0 (released 2026-11-19); 18.7; 15 to 19 supported      | [versioning policy](https://www.postgresql.org/support/versioning/)             |
| pgx                                             | v5.11.0 (2026-09-07)                                      | [GitHub releases](https://github.com/jackc/pgx/releases)                        |
| sqlc                                            | v1.31.1 (2026-04-22)                                      | [GitHub releases](https://github.com/sqlc-dev/sqlc/releases)                    |
| Chi                                             | v5.5.0 (2026-10-14)                                       | [GitHub releases](https://github.com/go-chi/chi/releases)                       |
| goose                                           | v3.30.2 (2026-11-25)                                      | [GitHub releases](https://github.com/pressly/goose/releases)                    |
| River                                           | v0.51.2 (2026-11-09), MPL-2.0                             | [GitHub releases](https://github.com/riverqueue/river/releases)                 |
| oapi-codegen                                    | v2.9.0 (2026-11-21)                                       | [GitHub releases](https://github.com/oapi-codegen/oapi-codegen/releases)        |
| OpenTelemetry Go                                | v1.48.0 (2026-12-03)                                      | [GitHub releases](https://github.com/open-telemetry/opentelemetry-go/releases)  |
| coreos/go-oidc                                  | v3.22.0 (2026-12-03)                                      | [GitHub releases](https://github.com/coreos/go-oidc/releases)                   |
| AWS SDK for Go v2                               | release-2026-12-04                                        | [GitHub releases](https://github.com/aws/aws-sdk-go-v2/releases)                |
| golangci-lint                                   | v2.15.0 (2026-10-16)                                      | [GitHub releases](https://github.com/golangci/golangci-lint/releases)           |
| oasdiff                                         | v1.42.0 (2026-12-04)                                      | [GitHub releases](https://github.com/oasdiff/oasdiff/releases)                  |
| testcontainers-go                               | v0.45.0 (2026-11-05)                                      | [GitHub releases](https://github.com/testcontainers/testcontainers-go/releases) |
| openapi-typescript, openapi-fetch, @redocly/cli | 7.13.0, 0.17.0, 2.87.0                                    | `npm view`, npm registry                                                        |
| @playwright/test, vitest                        | 1.65.2, 5.1.2                                             | `npm view`, npm registry                                                        |
| Docker (local)                                  | 29.9.3                                                    | `docker --version`                                                              |

`FACT` The local `psql` client is 13.23, which is unsupported; use the containerised PostgreSQL 18 client for development.

## Sources

- [Next.js support policy](https://nextjs.org/support-policy)
- [Node.js release schedule](https://github.com/nodejs/release) and [releases](https://github.com/nodejs/node/releases)
- [PostgreSQL versioning policy](https://www.postgresql.org/support/versioning/)
- [Go release history](https://go.dev/doc/devel/release)

These were read through web search summaries, not the full pages. Recheck them when versions are pinned.
