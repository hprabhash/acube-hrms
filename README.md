# ACUBE HRMS

ACUBE HRMS is a multi-tenant SaaS Human Resource Management System designed for organizations with multiple branches, employees, roles and configurable business workflows.

## Technology Stack

- **Frontend:** Next.js, React and TypeScript
- **Monorepo:** pnpm workspaces and Turborepo
- **Backend:** Go
- **Database:** PostgreSQL
- **API:** REST with OpenAPI contracts
- **UI:** shadcn/ui and ReUI
- **Testing:** Go testing, Vitest, React Testing Library and Playwright
- **CI/CD:** GitHub Actions

## Repository Structure

```text
apps/
  api/                    # Go API and background worker (cmd/api; internal/<module>)
  web/                    # Next.js web app (app/ routes, features/<module> screens, e2e/ browser tests)

packages/
  api-client/             # TypeScript client generated from the OpenAPI contract
  ui/                     # Shared UI components
  eslint-config/          # Shared ESLint configuration
  typescript-config/      # Shared TypeScript configuration

db/
  bootstrap/              # Database roles and settings, run once per database
  migrations/             # goose migrations (schema, row-level security, SECURITY DEFINER functions)
  tests/                  # SQL tests for every migration
  scripts/                # Local PostgreSQL, test, template and check scripts

openapi/                  # API contract (src/ is edited; openapi.yaml is bundled from it)
scripts/demo.mjs          # `pnpm demo`: the API and web app together, with demo data
docs/                     # Technical, business, demo and testing documentation
.project/                 # Progress, decisions, test evidence, known limitations, handoffs
```

## Development Branches

- `master`: Production branch
- `develop`: Integration and active development branch

Feature work should be based on `develop` and integrated through reviewed pull requests.

## Getting Started

The steps below run the whole application on one machine, with the database, the Go API and the web app. The data is synthetic. This setup is for development and manual testing, never for production or real employee data.

### 1. Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| Git, with **Git Bash** on Windows | any recent | Run every command below in Git Bash from the repository root. In PowerShell, `bash` is the WSL shell and the database scripts fail. |
| Node.js | 24 or later | |
| pnpm | 11.25.0 | `corepack enable`, then pnpm uses the pinned version from `package.json` |
| Go | 1.27.4 | as in `apps/api/go.mod` |
| PostgreSQL | 19 | installed locally, with no Docker; see step 2 |
| Chrome or Edge | current | The session cookie is `Secure`, and these browsers accept it on `localhost`. |

### 2. Database (PostgreSQL 19), one-time setup

The local server listens on `localhost`, port **54329**, with `scram-sha-256` authentication. Full detail is in [docs/development/LOCAL_DATABASE.md](docs/development/LOCAL_DATABASE.md).

1. Download the PostgreSQL 19 Windows binaries zip from the [EDB binaries page](https://www.enterprisedb.com/download-postgresql-binaries). Check its SHA-256, then extract the `pgsql` folder contents to `%LOCALAPPDATA%\Programs\PostgreSQL\19`.
2. Write a superuser password into a temporary file, then initialise the data directory and delete the file:

   ```sh
   "$LOCALAPPDATA/Programs/PostgreSQL/19/bin/initdb" -D "$LOCALAPPDATA/acube-hrms/pgdata19" -U postgres \
     --pwfile=<password-file> --auth=scram-sha-256 --encoding=UTF8 --locale-provider=builtin --builtin-locale=C.UTF-8
   ```

3. Add `listen_addresses = 'localhost'` and `port = 54329` to `%LOCALAPPDATA%\acube-hrms\pgdata19\postgresql.conf`.
4. Add the line `localhost:54329:*:postgres:<password>` to `%APPDATA%\postgresql\pgpass.conf`, so the scripts connect without asking for it.

### 3. Every time you work: start the database

The server is not a Windows service, so start it after each reboot:

```sh
db/scripts/local-db.sh start      # also: status, stop
```

### 4. Build the database template

This builds the database: it runs the bootstrap roles, every migration and the test fixtures into a template that the demo and the Go tests copy. Run it once, and again after any migration change (pulling new commits included):

```sh
db/scripts/go-test-template.sh
```

### 5. Install the dependencies, once and after each pull

```sh
pnpm install            # web, packages and tools; the Go modules download on first build
```

### 6. Run the application (database, API and web app together)

```sh
pnpm demo               # production build of the web app; the first start takes about a minute
pnpm demo --dev         # the same, with next dev and hot reload for screen changes
```

The demo does the following:
- copies the template into a fresh database and loads the demo data (the fictional company Acubetech Solutions, with its people, leave, attendance, payroll and the other modules);
- starts the Go API;
- starts the web app on <http://localhost:3000>, on this machine only.

It needs no `.env` file: it creates its own keys and settings, and none of them is a production secret. Emails such as invitations and password resets are not sent. They are printed in the terminal, marked `>>> [demo email]`.

When the banner appears, open <http://localhost:3000> in Chrome or Edge and sign in with one of the accounts below.

### Sign-in accounts (demo data only)

The password for **every** account is `Correct-Horse-Battery-9`. You may sign in with the email or, where one is shown, the employee ID. These are fictional people in a temporary demo database, and none of them is a real credential.

**Company users** (sign in at <http://localhost:3000/sign-in>; company Acubetech Solutions Pvt Ltd unless stated):

| User type | Name | Username | What to test as them |
| --- | --- | --- | --- |
| Organisation administrator | Asha A | `asha@tenant-a.example` or `ATS-000001` | Organisation set-up, users and roles, HR, payroll (maker), appraisals, erasure; also an employee who reports to Priya |
| HR manager and approver | Priya Venkatesh | `priya.venkatesh@acubetech.example` | Approvals: leave, bank and PAN changes, exits, documents, announcements, onboarding, policies; line manager of Asha and Suresh |
| Accountant (payroll checker) | Lakshmi Sundaram | `lakshmi.sundaram@acubetech.example` | Approving payroll runs; the payroll help desk queue |
| IT support | Suresh Babu | `suresh.babu@acubetech.example` | IT and facilities help desk queues, onboarding IT items, exit IT clearance |
| Employee | Arjun Subramanian | `arjun.subramanian@acubetech.example` | Employee self-service (Engineering) |
| Employee with a pending resignation | Meena Krishnan | `meena.krishnan@acubetech.example` | Self-service (QA, Coimbatore); the target of the pending security request |
| Employee on probation, resignation accepted | Farhan Ahmed | `farhan.ahmed@acubetech.example` | Self-service during an exit |
| Company owner (full Organisation admin role) | Company Owner | `owner@tenant-a.example` | The real administrator role; needs two-step verification before it can be used |
| Second organisation administrator, with two-step | Kavitha Rao | `kavitha.rao@acubetech.example` | Approving or rejecting security requests. At the code step, use an authenticator app with the key `GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ` |
| User in another company | Bala B | `bala@tenant-b.example` | Tenant isolation: no Acubetech data may show |
| Invited person (no password yet) | Chitra C | the invitation link printed in the terminal at start-up | Accepting an invitation and setting a first password |

**Platform administrators** (a separate zone; sign in at <http://localhost:3000/platform/sign-in>):

| User type | Name | Username | Two-step |
| --- | --- | --- | --- |
| Platform administrator | Ravi Menon | `ravi@platform.example` | Add the key `KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU` to any authenticator app and type its 6-digit code |
| New platform administrator | Nila Iyer | `nila@platform.example` | Enrols an authenticator with the one-time code `e10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10ce10c` |

To add a key to an authenticator app (Google Authenticator, Microsoft Authenticator and others), choose "enter a setup key" and type the key as shown, time-based.

Each account allows 10 sign-ins in 15 minutes. A private window lets you stay signed in as two people at once. [docs/demo/DEMO_GUIDE.md](docs/demo/DEMO_GUIDE.md) says what to try in each module, as each person.

Press **Ctrl+C** in the terminal to stop. The demo drops its database, so the next run starts fresh.

### 7. Run the parts separately, for development

| Part | Command | Notes |
| --- | --- | --- |
| Web app only, against a mock API | `node apps/web/e2e/mock-api.mjs 4010`, then `ACUBE_API_INTERNAL_URL=http://127.0.0.1:4010 pnpm --filter web dev` | Screens with canned data and no database. The web app forwards `/api/v1/*` to `ACUBE_API_INTERNAL_URL`. |
| Web app with the real API | `pnpm demo --dev` | Hot reload over the real API and demo data. |
| API tests over a real database | `cd apps/api && go test -tags integration ./internal/<module>/` | Each test copies the template (step 4) into its own database. |
| API on its own | `cd apps/api && go run ./cmd/api` (add `worker` for the background worker) | For deployment-like runs only. It needs a migrated database with passwords on the runtime roles (`acube_app`, `acube_auth`, `acube_platform`, `acube_worker`, `acube_mailer`), the owner-approved security parameters (`db/security/install-approved-parameters.sql`), and its configuration in `ACUBE_*` environment variables: database URLs per role, keys, public origin, email and storage. See `apps/api/internal/platform/config`. It refuses to start while anything is missing. |

### 8. Checks and tests

Run these one at a time on a machine with little memory.

```sh
db/scripts/test.sh                         # database: migrations up, down, up and every SQL test (about 8 minutes)
bash openapi/scripts/check.sh              # API contract: rules, codegen and client drift, breaking changes
cd apps/api && gofmt -l . && go vet -tags integration ./... \
  && go test -tags integration -p 1 ./...  # Go API, unit and integration
cd apps/web && pnpm lint && pnpm check-types && pnpm test   # web: lint, types and unit tests (Vitest)
cd apps/web && pnpm test:e2e               # browser journeys against the mock API (Playwright)
cd apps/web && npx playwright test -c playwright.real-api.config.ts   # browser journeys against the real API (long)
```

Install the Playwright browsers once with `cd apps/web && npx playwright install chromium`.

### Troubleshooting

- **"too many attempts" just after start-up:** each account allows 10 sign-ins in 15 minutes, and the demo's own setup uses some. Wait 15 minutes, or sign in as another demo person.
- **The demo fails at start with a migration or template error:** rebuild the template (step 4). Pulled commits may have brought new migrations.
- **Database scripts fail in PowerShell:** use Git Bash.
- **Port 3000 is in use:** stop the other program; the demo uses port 3000.
- More in [docs/development/LOCAL_DEMO.md](docs/development/LOCAL_DEMO.md). The manual test steps with expected results are in [docs/testing/MANUAL_TEST_CHECKLIST.md](docs/testing/MANUAL_TEST_CHECKLIST.md).

## Architecture Principles

- Multi-tenant organization and branch isolation.
- API-first backend architecture.
- Provider-independent integrations for authentication, email, notifications, queues and object storage.
- Modular business architecture.
- Consistent documentation and OpenAPI contracts.
- Comprehensive automated testing and browser E2E testing.
- Progressive module delivery with manual verification and approval.

## Reference Materials

See `docs/reference/README.md` for guidance on design handoff, legacy database schemas, API references and business documentation.

## Development Workflow

ACUBE uses a progressive implementation workflow. Each business module must be implemented, documented, seeded, automatically tested and presented for manual verification before the next module is started.

See the project implementation prompts and `.project/` tracking documents for detailed execution instructions.
