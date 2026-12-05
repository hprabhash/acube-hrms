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
