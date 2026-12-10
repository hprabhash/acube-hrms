# Local Database

The project owner decided on 2026-12-05 that development runs **without Docker**, on **PostgreSQL 19** installed on the local machine.

## What is installed

| Item                                                                                                                                | Location                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| PostgreSQL 19.0 binaries (EDB Windows zip `postgresql-19.0-3-windows-x64-binaries.zip`, SHA-256 checked against the published file) | `%LOCALAPPDATA%\Programs\PostgreSQL\19`                                                              |
| Data directory                                                                                                                      | `%LOCALAPPDATA%\acube-hrms\pgdata19`                                                                 |
| Log                                                                                                                                 | `%LOCALAPPDATA%\acube-hrms\pg19.log`                                                                 |
| Superuser password                                                                                                                  | Random, stored only in `%APPDATA%\postgresql\pgpass.conf`, which `psql` and libpq read automatically |

The server listens on `localhost` port **54329** only, uses `scram-sha-256` authentication, UTF-8 encoding and the built-in `C.UTF-8` locale. It is not a Windows service: start it after a reboot.

## Daily use (Git Bash)

```bash
db/scripts/local-db.sh start
db/scripts/local-db.sh status
db/scripts/local-db.sh stop
```

Override paths with `ACUBE_PG_BIN`, `ACUBE_PG_DATA` and `ACUBE_PG_LOG`. The test-database guard (`db/scripts/test-db-guard.sh`) ignores `ACUBE_PG_DATA` and accepts only the default data directory, so destructive tests refuse a cluster started from any other path.

## Set up on another machine

1. Download the PostgreSQL 19 Windows binaries zip from the [EDB binaries page](https://www.enterprisedb.com/download-postgresql-binaries) and check its SHA-256 against the `.sha256` file published next to it.
2. Extract the `pgsql` folder contents to `%LOCALAPPDATA%\Programs\PostgreSQL\19`.
3. Create a password file, then initialise:
   `initdb -D "%LOCALAPPDATA%\acube-hrms\pgdata19" -U postgres --pwfile=<file> --auth=scram-sha-256 --encoding=UTF8 --locale-provider=builtin --builtin-locale=C.UTF-8`, and delete the password file.
4. Add `listen_addresses = 'localhost'` and `port = 54329` to `postgresql.conf`.
5. Add `localhost:54329:*:postgres:<password>` to `%APPDATA%\postgresql\pgpass.conf`.
6. `db/scripts/local-db.sh start`.

## Database checks

```bash
db/scripts/test.sh                      # fresh acube_test database: migrations up, down, up; all db/tests; concurrency
db/scripts/check-sqlc.sh                # type-check every query in db/queries
node db/scripts/check-queries.mjs       # every tenant query filters by tenant_id
db/scripts/generate-data-dictionary.sh  # rebuild docs/database/DATA_DICTIONARY.md
```

The first two download goose and sqlc at pinned versions through `go run`; nothing is added to the repository's dependencies.

Use synthetic data only. Never load production data into a local database.

## Approved security parameters

The migrations ship `app.security_parameters` empty (G10). After migrating a database that the API will use, install the owner-approved values as `acube_owner`:

```sh
psql "<acube_owner connection>" -v ON_ERROR_STOP=1 -f db/security/install-approved-parameters.sql
```

The script is idempotent, and it refuses rather than overwrite a different stored value. Lifetimes that are still undecided are not installed, so the functions that need them keep refusing. The test suites insert their own synthetic values.

## Runtime roles

`db/bootstrap/roles.sql` creates the login roles with no password: `acube_app` (the API), `acube_auth` (unauthenticated sign-in and recovery), `acube_platform` (platform operators), `acube_worker` (the background worker, P09) and `acube_mailer` (the outbox mailer, P09). Set a local password for each role you connect as, and put it only in `.env.local`.
