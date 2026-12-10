# Authentication and authorization

- **Status:** Approved by the project owner, 2026-12-06
- **Decisions:** ADR-007, ADR-008, BR-AUTH-001 to BR-AUTH-004, BR-SEC-001, X-13, X-14

## 1. Sessions

The web app and the API share one origin; the browser never calls the Go API directly (ADR-007).

| Cookie                          | Use                                                                                                           | Attributes                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `__Host-acube_session`          | Tenant user session (opaque token; the session row is in PostgreSQL)                                          | `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/` |
| `__Host-acube_two_step`         | Short-lived challenge between password sign-in and two-step verification                                      | same                                           |
| `__Host-acube_platform_session` | Platform admin session; never valid on tenant routes, and the tenant cookie is never valid on platform routes | same                                           |

Session lifetimes come from the organization's settings (BR-SEC-001, approved defaults): idle timeout 30 minutes for privileged roles and 480 minutes otherwise, absolute lifetime 12 hours, "keep me signed in" 30 days, trusted browser 30 days. Sessions can be revoked immediately (sign-out, password change, disable sign-in, suspend tenant).

**CSRF.** Every request that changes data needs the `X-CSRF-Token` header with the `csrfToken` from `GET /auth/session`, plus the server's `Origin` check and `SameSite=Lax` (ADR-007). `@acube/api-client` adds the header when given `getCsrfToken`. Public sign-in endpoints rely on the `Origin` check.

## 2. Company context

A user belongs to exactly one company (BR-AUTH-002). The company is read from the session on every request and set for the database transaction by the server. No URL, header, query parameter or body selects or switches a company, and there is no organization switching (X-13). This is a contract rule checked in CI. Since migration 00008 (Prompt 06, owner decision D1), the database no longer trusts the application role to choose the company: each transaction is bound to the company of a session that the database itself verifies (`app.bind_session`), and row-level security reads only that binding ([TENANT_CONTEXT_DESIGN.md](../security/TENANT_CONTEXT_DESIGN.md) sections 3 to 5; tests `db/tests/07_binding.sql`). The Go connection handling that uses it is Prompt 07 work.

## 3. Sign-in flows

| Flow           | Operations                                         | Rules                                                                                                                                                                                                                                                                                                 |
| -------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Password       | `POST /auth/sign-in`                               | Email or employee ID (`ATS-000001`), both unique across the platform (BR-AUTH-004). Wrong credentials return a generic `401 invalid_credentials`. Failures count per identifier, existing or not, so lockout never reveals which accounts exist: 5 failures in 15 minutes lock for 15 minutes (`429`) |
| Two-step       | `POST /auth/sign-in/two-step`                      | Authenticator code (6 digits) or a recovery code. 3 wrong codes lock for 15 minutes. "Trust this browser" skips the step for the trusted-device period                                                                                                                                                |
| Google         | `GET /auth/oidc/google/authorize` then `/callback` | Authorization code with PKCE, state and nonce; verified email required. Google never grants access by email domain (BR-AUTH-001). An unknown Google account is never provisioned; it links only through an invitation (`accept_invitation`) or a signed-in session (`link_account`) (BR-AUTH-003)     |
| Invitation     | `POST /auth/invitations/inspect`, `/accept`        | Token in the body, never the URL. Accept with a password or with Google                                                                                                                                                                                                                               |
| Password reset | `POST /auth/password-reset`, `/confirm`            | Always `202`, whether or not an account exists. A reset is sent only for an active account in an active company (owner correction, 2026-12-07). Single-use token, delivered only through the encrypted mailer outbox. Completing revokes all sessions and trusted browsers (D10) |
| Platform       | `POST /platform/auth/sign-in`                      | Separate accounts (X-14). Two-step verification is mandatory for platform admins, with enrolment and single-use recovery codes under `/platform/auth/two-step` (owner decision D3; added to the contract in Prompt 06). Sign-in and session values: D22 |

Passwords: at least the organization's minimum length (12 or more, BR-SEC-001), at most 128 characters, stored with Argon2id (ADR-007).

## 4. Authorization

Every operation declares `x-acube-authorization` with a permission code, the allowed scopes and the record-level check (see [README.md](README.md) section 3).

| Scope     | Records                               |
| --------- | ------------------------------------- |
| `own`     | The caller's own records              |
| `team`    | The caller's direct reports           |
| `project` | Projects the caller manages           |
| `branch`  | Branches granted to the caller's role |
| `all`     | The whole organization                |

Rules: menus come from `session.permissions`, but every call is checked again on the server (RBAC-004). Handlers check permissions, never role names (ADR-008). Nobody approves their own request (APR-006). Out-of-scope and other-company records return `404`. Platform and tenant permissions never mix (X-14).

## 5. Public operations

Only these accept requests without a session, and the contract check fails if any other operation is public: password sign-in, Google authorize and callback, password reset request and confirm, invitation inspect and accept, platform sign-in. Two-step verification needs the challenge cookie.
