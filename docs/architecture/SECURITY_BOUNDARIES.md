# Security Boundaries

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03), for the project owner's review. The threat model is Prompt 06.

## 1. Trust zones

```mermaid
flowchart LR
  subgraph Internet
    B[Browser]
    G[Google]
  end
  subgraph Public edge
    L[Load balancer, TLS]
    W[Next.js web]
  end
  subgraph Private network
    A[Go API]
    K[Worker]
  end
  subgraph Data
    P[(PostgreSQL)]
    S[(Object storage)]
  end
  B --> L --> W --> A
  A --> P
  K --> P
  A --> S
  K --> S
  B -. presigned URL only .-> S
  A <--> G
```

| Boundary           | Rule                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Internet to edge   | TLS only, HSTS, security headers and content security policy set by Next.js                                                     |
| Web to API         | Private network. The API trusts no header from the web app except the forwarded cookie and request metadata from known proxies. |
| API to database    | TLS. Application role with no DDL and no `BYPASSRLS`.                                                                           |
| Browser to storage | Only through presigned URLs issued after an authorization check                                                                 |
| API to vendors     | Outbound only, through provider adapters with timeouts                                                                          |

## 2. Authorization zones in the API

| Zone     | Routes                                                                     | Who                    | Checks                                                                                   |
| -------- | -------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------- |
| Public   | Sign-in, Google callback, invitation acceptance, password recovery, health | Anyone                 | Rate limits, generic errors                                                              |
| Tenant   | Everything under `/api/v1` except the above                                | Signed-in tenant users | Session, two-step verification where required, tenant scope, permission and record scope |
| Platform | `/api/v1/platform/*`                                                       | Platform admins only   | Separate account table, mandatory two-step verification, platform audit                  |

A tenant user can never reach a platform route, and a platform admin has no tenant session. Platform access to tenant data uses an audited path (ADR-008).

## 3. Controls by layer

| Concern                          | Control                                                                              | Decision         |
| -------------------------------- | ------------------------------------------------------------------------------------ | ---------------- |
| Identity                         | Server-side sessions, rotation, Argon2id, TOTP, OIDC with PKCE, state and nonce      | ADR-007          |
| Tenant isolation                 | Tenant from session, `tenant_id` filters, composite foreign keys, row-level security | ADR-008          |
| Object-level access (BOLA, IDOR) | Policy check on every record; cross-tenant and cross-scope denial tests              | ADR-008          |
| Input                            | OpenAPI schema validation, typed parameters, no SQL string building                  | ADR-004, ADR-006 |
| CSRF                             | `SameSite=Lax`, origin check, CSRF token                                             | ADR-007          |
| Files                            | Private bucket, presigned URLs, content checks, scanning hook                        | ADR-010          |
| Secrets                          | Secrets manager, never in the repository or the database in plaintext                | ADR-012          |
| Logs                             | No personal data, no tokens                                                          | ADR-011          |
| Audit                            | Append-only audit records written in the business transaction                        | ADR-008          |
| Dependencies                     | Pinned versions, audit and secret scanning in CI                                     | Prompt 12        |

## 4. Sensitive data

Bank account numbers, PAN, Aadhaar (if ever approved, `BR-DATA-002`), salary and tax data are **Sensitive**. Proposed extra controls for Prompt 04 and 06: column-level encryption for bank and identity numbers, masked display by default, reveal audited, and exclusion from search indexes and exports unless the permission allows.
