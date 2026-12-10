# ADR-007: Authentication and sessions

- **Date:** 2026-12-05
- **Status:** Accepted by the project owner, 2026-12-05
- **Deciders:** Project owner

## Context

Approved decisions: Google OpenID Connect sign-in; password sign-in with email or employee ID; identifiers unique across the platform (`BR-AUTH-004`); Google linked only through an invitation or a signed-in session (`BR-AUTH-003`); password policy and mandatory two-step verification for privileged roles (`BR-SEC-001`, part). One company per user. Admins must be able to end sessions (design screen 15-03). A mobile client may follow.

## Options

1. **Server-side sessions:** an opaque random token in a cookie, the session row in PostgreSQL.
2. **JWT access and refresh tokens** in the browser.
3. **A hosted identity service** (Auth0, Clerk, Cognito, Keycloak).

## Decision

Option 1, owned by the Go API.

- **Web traffic is same-origin.** The browser talks only to the Next.js origin. Next.js forwards `/api/*` to the Go API on the private network, and Server Components call the Go API with the user's session cookie. The cookie is first-party, `__Host-` prefixed, `Secure`, `HttpOnly`, `SameSite=Lax`, and holds only a 256-bit random token. The database stores a hash of the token.
- **Session rotation:** a new token on sign-in, on two-step verification, on password change and on any role change. Sign-out, account deactivation and an admin's "sign out everyone" delete the session rows, so they take effect on the next request.
- **CSRF:** `SameSite=Lax` plus an `Origin` check on every unsafe method, plus a per-session CSRF token for forms.
- **Passwords:** Argon2id (`golang.org/x/crypto/argon2`), parameters tuned to about 100 ms on production hardware and stored with each hash so they can be raised later. Breached-password screening is proposed for Prompt 06.
- **Google:** Authorization Code flow with PKCE, `state` and `nonce`, using `coreos/go-oidc` v3 (v3.22.0) and `golang.org/x/oauth2` behind an `IdentityProvider` contract (Prompt 17). The account key is issuer plus subject, never email alone. Email must be verified. Signing in with Google never creates an account or grants a role.
- **Employee-ID sign-in:** the identifier is looked up across the platform. Because prefixes and emails are unique (`BR-AUTH-004`), it finds at most one account. Error messages do not reveal whether an account exists.
- **Two-step verification:** time-based one-time codes (TOTP) with recovery codes. Mandatory for platform admin, org admin, HR and payroll.
- **Mobile, later:** the same session table with a device-bound token sent in the `Authorization` header. That will need its own decision record when mobile is approved.

### Session and lockout defaults (BR-SEC-001)

Approved by the owner on 2026-12-05 as **defaults that each organization can configure** in its security settings (design screen 15-01). Every change is audited. Prompt 06 proposes platform minimums that an organization cannot go below, so configuration cannot switch protection off.

| Setting                                  | Default                                                                                                                 |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Sign-in lockout                          | 5 failed attempts for one account in 15 minutes locks password sign-in for 15 minutes, plus a rate limit per IP address |
| Idle timeout                             | 30 minutes for privileged roles, 8 hours for others                                                                     |
| Absolute session lifetime                | 12 hours; no "keep me signed in" for privileged roles                                                                   |
| "Keep me signed in"                      | 30 days, for non-privileged roles only                                                                                  |
| Trusted device for two-step verification | 30 days                                                                                                                 |

## Rationale

Server-side sessions can be revoked immediately, which the design requires and JWTs cannot do without a deny list. Same-origin cookies avoid CORS and keep tokens out of JavaScript. A hosted identity service would add a paid dependency and still need our own employee-ID sign-in and tenant rules.

## Consequences

Each request reads the session from PostgreSQL. Next.js must forward cookies correctly and never cache personalised responses.

## Security

The Go API is the only component that validates sessions and makes authorization decisions; Next.js forwards and renders. Threats and tests are detailed in Prompt 06.

## Performance

One indexed lookup per request. A short in-process cache can be added if measurements need it, with revocation still checked within seconds.

## Revisit when

The mobile app is approved; or enterprise single sign-on (SAML, Microsoft) enters scope.

## Amendment 1 (Prompt 06, recorded 2026-12-09): database-verified identity steps, revocation and screening

This amendment records the owner decisions D1, D3, D6, D9, D10 and D19 (2026-12-06), D7 (architecture only) and D22 (2026-12-07), and the password-reset correction (2026-12-07), as they affect this record. The detailed design is [docs/security/TENANT_CONTEXT_DESIGN.md](../../docs/security/TENANT_CONTEXT_DESIGN.md) sections 9 to 11, which stays frozen at v16. What is implemented, and the tests that prove it, is in [docs/security/SECURITY_CONTROLS.md](../../docs/security/SECURITY_CONTROLS.md). The Go and Next.js parts are Prompt 07 and Prompt 08 work, and nothing here is production-ready.

1. **The Go API still owns sessions, but the database verifies every identity step.** Go verifies the password (Argon2id) or the authenticator code. It then signs a short, single-use HMAC assertion, bound to its purpose, subject, credential version and context. Only the database functions run by `acube_auth`, `acube_app` and `acube_platform` create sessions, complete two-step verification, change credentials or bind a transaction to a company. They first verify and consume the assertion (design section 9).
   - The assertion key is held in `app.assertion_keys`. No runtime role can read it. An operator installs it as a bound parameter.
   - Development uses a documented development-only key, and tests use a synthetic key.
   - The key's lifetime parameter, `assertion_max_seconds`, is still pending (D21).
2. **Session tokens.** Session tokens are still 256-bit random values, and only their hashes are stored. The database generates new sessions inside these functions:
   - `auth_sign_in`;
   - `auth_complete_two_step`;
   - `app_rotate_session`;
   - `app_change_password`.

   Revocation sets `revoked_at` and does not delete the row, so the audit trail keeps it.
3. **Revocation (D10).** Password change and password reset revoke every session and trusted device of the user. Password change also issues a fresh session to the caller. Both paths are in migration 00008 and tested in `db/tests/09_credentials.sql`.
4. **Re-authentication.** Changing the password and removing the authenticator need a `reauth` assertion for the current session.
5. **Password reset.** A reset is sent only for an active account in an active company. Every other account gets the same generic response and nothing is sent (owner correction, 2026-12-07). The reset token is created in the database. It reaches the user only through the encrypted mailer outbox and is never returned to the API. The reset-request function and the mailer are Prompt 07 and Prompt 09 work. The token lifetime, `password_reset_seconds`, is pending (D21).
6. **Platform administrators.** They have separate accounts, sessions and cookies (X-14). Two-step verification is mandatory, with single-use recovery codes stored only as hashes (D3). The platform sign-in and session values are the D22 values in `.project/BUSINESS_RULE_DECISIONS.md`. The hardening of the first platform enrolment (Stage D E10) is blocked until the `two-step` rate limits are approved (KL-25).
7. **Security settings (D6).** Organizations may make the security settings stricter than the approved BR-SEC-001 defaults, but never weaker. No new numbers are introduced.
8. **Breached-password screening (D9).** Screening uses an offline, versioned list of common and breached passwords. No password, password hash or hash prefix is sent to any third-party service. This replaces the "proposed for Prompt 06" note above.
   - Screening runs in Go before hashing, in Prompt 07.
   - The update and test procedure is in SECURITY_CONTROLS.md section 6.
9. **Rate limits (D7).**
   - Counters are shared across all API servers.
   - Client addresses come only from a trusted-proxy configuration that Prompt 07 defines.
   - No numeric limit is approved yet (P3, P4), so no limit is enforced.
10. **Sign-in lookup (D19), accepted provisionally.** `find_sign_in_account` returns the Argon2id hash to `acube_auth` so that Go can verify it. The reasons, the restrictions, the anti-enumeration rules and the residual risk are in SECURITY_CONTROLS.md section 6. The lookup is revisited if the implementation needs wider database permissions.
