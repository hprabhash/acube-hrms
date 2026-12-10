# Authentication and Google sign-in

This page covers the external sign-in provider contract. Sessions, passwords, two-step verification, reset and the database rules are in ADR-007 (with Amendment 1) and [`docs/api/AUTHENTICATION.md`](../api/AUTHENTICATION.md).

## Contract

`identity.Provider` (`apps/api/internal/providers/identity`):

- `Begin(ctx, redirectURI)` returns a `Start`: the authorization URL plus `State`, `Nonce` and `CodeVerifier`, each 256 random bits (`identity.NewSecret`). The redirect URI must match an allowlist entry byte for byte.
- `Complete(ctx, start, callback)` checks the state in constant time, refuses a provider error, exchanges the code with the PKCE verifier, and verifies the ID token. It returns an `Identity`: issuer, subject, email and whether the provider verified the email.

Errors: `ErrRedirectNotAllowed`, `ErrStateMismatch`, `ErrProviderDenied`, `ErrInvalidToken` (any code or token defect), `ErrUnavailable` (the only retryable one).

## Flow rules

| Rule                                     | How                                                                                                                                                                                                                                                                               |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization Code flow with PKCE (S256) | The verifier stays on the server; only the S256 challenge is in the URL (contract test).                                                                                                                                                                                          |
| State against CSRF                       | Checked in constant time before the code is used.                                                                                                                                                                                                                                 |
| Nonce against token replay               | The ID token's nonce must equal the start's nonce.                                                                                                                                                                                                                                |
| Strict redirect allowlist                | Exact match; entries must be absolute `https` URLs without user info, fragment or wildcard; `http` only for loopback development hosts.                                                                                                                                           |
| Token checks                             | Signature (against the provider's JWKS, refreshed on an unknown key ID), issuer, audience, expiry and nonce.                                                                                                                                                                      |
| Single-use codes                         | A code is consumed on first use, even when the exchange fails.                                                                                                                                                                                                                    |
| Stable identity                          | The account key is issuer plus subject. Email is never the key.                                                                                                                                                                                                                   |
| No silent linking                        | An identity is linked only through an invitation or a signed-in session. A matching email alone, verified or not, never links accounts (BR-AUTH-003).                                                                                                                             |
| No grants                                | Signing in never creates a company membership or a role.                                                                                                                                                                                                                          |
| Where the start is kept                  | `State`, `Nonce`, `CodeVerifier` and the redirect URI are kept server-side for the round trip: a short-lived `__Host-` cookie that is HttpOnly, Secure, SameSite=Lax and signed, or a database row. The session cookie is issued fresh after sign-in (session rotation, ADR-007). |
| Userinfo                                 | Not called. The ID token carries what ACUBE needs.                                                                                                                                                                                                                                |

## Testing

The contract suite (`identitytest.Run`) runs in CI against `identityfake`, a deterministic in-process provider that models PKCE binding, single-use codes, the redirect URI and the token claims. The suite includes valid sign-in, unverified email, state mismatch, provider error, a code replayed for another start, a stolen code without its verifier, a code moved to another redirect URI, a replayed code, and tokens with a wrong nonce, audience or issuer, an expired token and a bad signature.

The Google adapter (with OIDC discovery and JWKS caching) is not built yet (KL-28). It will run the same suite against a local deterministic OIDC test provider. Live Google credentials are optional and never needed by normal CI. Its configuration is in `.env.example` (`ACUBE_OIDC_GOOGLE_*`, placeholders only).
