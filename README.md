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

The backend and infrastructure components will be established progressively.

## Repository Structure

```text
apps/
  web/                    # Main Next.js application

packages/
  ui/                     # Shared UI components
  eslint-config/          # Shared ESLint configuration
  typescript-config/      # Shared TypeScript configuration

services/
  api/                    # Go backend (to be established)

db/                       # Database migrations and seed data
openapi/                  # API contracts
docs/                     # Technical and business documentation
.project/                 # Project execution and quality tracking
```

## Development Branches

- `master`: Production branch
- `develop`: Integration and active development branch

Feature work should be based on `develop` and integrated through reviewed pull requests.

## Getting Started

Install dependencies:

```sh
pnpm install
```

Start development:

```sh
pnpm dev
```

To try the finished screens in a browser, see [Test it by hand](#test-it-by-hand) below.

Build:

```sh
pnpm build
```

Run available quality checks:

```sh
pnpm lint
pnpm check-types
```

Run tests using the scripts provided by each application and package.

## Test it by hand

The local demo runs the real Go API and the web app on your machine, with synthetic data only. It is for manual testing, not for production or real employee data.

On Windows, run these in **Git Bash**, from the repository root. In PowerShell, `bash` is the WSL shell and the database scripts fail.

1. Start the local PostgreSQL (first-time setup is in [docs/development/LOCAL_DATABASE.md](docs/development/LOCAL_DATABASE.md)):

   ```sh
   db/scripts/local-db.sh start
   ```

2. Build the database template the demo copies. Repeat this after any migration change:

   ```sh
   db/scripts/go-test-template.sh
   ```

3. Install dependencies, once:

   ```sh
   pnpm install
   ```

4. Start the demo. The first start takes about a minute to build:

   ```sh
   pnpm demo
   ```

5. When the banner appears, open <http://localhost:3000> in **Chrome or Edge**.
6. Sign in as `asha@tenant-a.example` with the password `Correct-Horse-Battery-9`. The other demo accounts are listed in the demo guide.
7. Press **Ctrl+C** in the terminal to stop. The demo then drops its database, so the next run starts fresh.

What to do next:

- [docs/development/LOCAL_DEMO.md](docs/development/LOCAL_DEMO.md): the demo accounts, what you can try in each module, and what to do if something goes wrong.
- [docs/testing/MANUAL_TEST_CHECKLIST.md](docs/testing/MANUAL_TEST_CHECKLIST.md): the steps to test, each with its expected result.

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
