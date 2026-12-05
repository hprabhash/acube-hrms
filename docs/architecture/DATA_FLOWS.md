# Data Flows

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03), for the project owner's review

Each flow lists where personal data goes. Data classes (Public, Internal, Personal, Sensitive) are defined in [NON_FUNCTIONAL_REQUIREMENTS.md](../product/NON_FUNCTIONAL_REQUIREMENTS.md).

## 1. Password sign-in (WF-04)

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Next.js
  participant A as Go API
  participant D as PostgreSQL
  B->>W: POST /api/v1/auth/sign-in (identifier, password)
  W->>A: forward
  A->>A: rate limit by IP and identifier
  A->>D: find user by email or employee ID (platform-wide unique)
  A->>A: verify Argon2id hash; check lockout and account status
  A->>D: create session (token hash), audit sign-in
  A-->>W: Set-Cookie __Host- session
  W-->>B: response; client continues to two-step verification if required
```

Generic error for unknown identifier, wrong password or disabled account. The password never leaves the API or appears in logs.

## 2. Google sign-in (WF-03)

1. The browser starts sign-in. The API creates `state`, `nonce` and a PKCE verifier, stored server-side and tied to a short-lived cookie, and redirects to Google.
2. Google redirects back to the allowlisted callback. The API checks `state`, exchanges the code, and validates the ID token (signature, issuer, audience, expiry, nonce, verified email).
3. The API looks up the identity by issuer and subject. If none is linked, it links only when the flow started from a valid invitation or a signed-in session (`BR-AUTH-003`). Otherwise it refuses without creating anything.
4. Session creation is the same as in flow 1.

## 3. A business action with approval (for example a leave request)

```mermaid
sequenceDiagram
  participant A as API (leave use case)
  participant P as approvals
  participant D as PostgreSQL
  participant Q as River queue (in PostgreSQL)
  participant K as Worker
  A->>D: BEGIN, SET LOCAL app.tenant_id
  A->>A: check permission and scope
  A->>D: insert leave request
  A->>P: submit for approval (route from approved rules)
  P->>D: insert approval request and first step
  A->>D: audit record
  A->>D: notification intent for approver
  A->>Q: enqueue email job (same transaction)
  A->>D: COMMIT
  K->>Q: fetch job
  K->>D: set tenant, read intent, render email
  K->>K: send via EmailSender; record attempt
```

If the transaction rolls back, there is no request, audit record, notification or job.

## 4. File upload

1. The browser asks the API for an upload. The API checks permission, creates a pending file record and returns a presigned upload URL valid for a few minutes, with size and content-type conditions.
2. The browser uploads straight to storage.
3. The browser confirms. The API checks the object (size, checksum, real content type), runs the scanning hook when available, and marks the file ready.
4. Downloads work the same way: authorization check, then a short-lived presigned URL.

## 5. Reports and exports

Small reports return directly. Large exports run as a job, write a file under the tenant's storage prefix, notify the requester, and expire. Exports of Sensitive data are audited.

## 6. Personal data outside the database

| Destination     | What goes there                         | Control                                                              |
| --------------- | --------------------------------------- | -------------------------------------------------------------------- |
| Logs and traces | IDs only, no personal data              | Redaction and a test (ADR-011)                                       |
| Email provider  | Recipient address, notification content | Minimal content; no salary, bank or identity numbers in email bodies |
| Google          | Sign-in only                            | No data sent beyond the OIDC flow                                    |
| Object storage  | Documents and exports                   | Private, encrypted, tenant prefix                                    |
| Backups         | Everything                              | Encrypted, access-restricted, retention per `BR-DATA-001`            |
