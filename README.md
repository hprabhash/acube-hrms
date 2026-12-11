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

Try the finished screens against the real API, with synthetic data that is dropped on exit ([docs/development/LOCAL_DEMO.md](docs/development/LOCAL_DEMO.md)):

```sh
pnpm demo
```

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
