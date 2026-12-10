# Non-Functional Requirements

- **Status:** Approved by the project owner as the requirements baseline, 2026-12-05 (Gate 2). Individual items keep their own status.
- **Date:** 2026-12-05
- **Register:** NFR-001 to NFR-010 in [`.project/REQUIREMENTS_TRACEABILITY.csv`](../../.project/REQUIREMENTS_TRACEABILITY.csv). Functional security requirements are SEC-001 to SEC-007 in the [PRD](PRD.md).

Numbers in this document are `RECOMMENDATION` unless a source is cited. They become targets only after the owner approves them. Architecture (Prompt 03), security (Prompt 06) and performance (Prompt 11) refine them.

## 1. Data classification

Every field, file, log and export is classified. The CSV gives each requirement's highest class.

| Class     | Examples                                                                                                                                                                                                        | Handling                                                                                                                                  |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Public    | Marketing text, system error pages                                                                                                                                                                              | No restriction                                                                                                                            |
| Internal  | Organization settings, branch names, project codes, policies, holidays                                                                                                                                          | Authenticated, tenant-scoped                                                                                                              |
| Personal  | Names, work and personal email, phone, address, photo, date of birth, attendance punches, leave dates, sign-in IP and device                                                                                    | Tenant-scoped, role and scope checks, PII-safe logs, retention per `BR-DATA-001`                                                          |
| Sensitive | PAN, Aadhaar, UAN, ESI, passport, visa, voter ID, driving licence, bank accounts, salary and payslips, tax proofs, health-related leave certificates, family and nominee details, precise location, credentials | Everything for Personal, plus field-level encryption, masking by default, audited reveal, export restrictions, never in logs or test data |

`QUESTION` Whether Aadhaar numbers may be stored at all, and in what form, needs legal advice (`BR-DATA-002`). Until then, design for masked display and encrypted storage, and do not migrate Aadhaar numbers.

## 2. Security

| ID     | Requirement                                                                                                                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFS-01 | Follow OWASP ASVS level 2 as the baseline, and map the API to the OWASP API Security Top 10. Prompt 06 produces the threat model.                                   |
| NFS-02 | HTTPS everywhere, HSTS, secure cookies, CSRF protection for cookie sessions, strict CORS, a Content Security Policy and standard security headers.                  |
| NFS-03 | Passwords hashed with a memory-hard algorithm. Rate limits and lockout on sign-in, recovery and one-time codes. Values in `BR-SEC-001`.                             |
| NFS-04 | Two-step verification required for privileged roles (`RECOMMENDATION`, `BR-SEC-001`).                                                                               |
| NFS-05 | Secrets only in a secret manager or environment configuration. Never in the database in plaintext, the repository, logs or tickets.                                 |
| NFS-06 | Field-level encryption for Sensitive identifiers. Encryption at rest for databases, backups and object storage.                                                     |
| NFS-07 | Uploaded files are private, type- and size-checked, stored under tenant-scoped keys and served through short-lived signed URLs. A malware scanning hook is planned. |
| NFS-08 | Dependency, secret and static scanning in CI. No release with an unresolved Critical or High finding without the owner's written risk acceptance.                   |
| NFS-09 | Audit entries are append-only through the application and protected from tampering (Prompt 06 decides the mechanism).                                               |

## 3. Tenant isolation

| ID     | Requirement                                                                                                                           |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| NFT-01 | Every tenant-owned row carries the tenant key. Every query, job, report, export, file key, cache key and audit entry is scoped to it. |
| NFT-02 | The tenant comes from the authenticated session, never from a client-supplied parameter.                                              |
| NFT-03 | Automated cross-tenant tests exist for every repository, endpoint, job, export and file path, and run in CI.                          |
| NFT-04 | Background jobs carry the tenant explicitly and fail closed if it is missing.                                                         |
| NFT-05 | Defence in depth, such as database row-level security, is evaluated in Prompt 03 or 04 (`RECOMMENDATION`).                            |

## 4. Privacy

| ID     | Requirement                                                                                                                                                      |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFP-01 | Collect only what a feature needs. Location is captured only at punch time, with consent (`BR-DATA-001`).                                                        |
| NFP-02 | Retention periods per data type are set by HR with a legal adviser (`BR-DATA-001`). Deletion and anonymisation follow them.                                      |
| NFP-03 | Support access and correction requests for a person's own data, as required by Indian data protection law (SEC-007). Obligations need legal confirmation (S-15). |
| NFP-04 | Breach detection and notification procedures are part of incident response (Prompt 06).                                                                          |
| NFP-05 | Data residency: whether data must stay in India is a question for the owner (`BR-DATA-001`).                                                                     |
| NFP-06 | The design protects payslip PDFs with the PAN as password. That makes the PAN a shared secret; an alternative needs review (PAY-008).                            |

## 5. Performance and capacity

`RECOMMENDATION`, measured at the 75th percentile on a production-like environment with realistic seeded data. Final targets come from Prompt 11.

| ID      | Target                                                                                                                                                |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-04a | Largest Contentful Paint ≤ 2.5 s, Interaction to Next Paint ≤ 200 ms, Cumulative Layout Shift ≤ 0.1 on key pages                                      |
| NFR-04b | Read API responses ≤ 300 ms at the 95th percentile, writes ≤ 500 ms, excluding exports and reports                                                    |
| NFR-04c | Lists are paginated on the server. No endpoint returns an unbounded list.                                                                             |
| NFR-04d | Exports and heavy reports run as background jobs with progress and a download link                                                                    |
| NFR-04e | Capacity planning assumption: up to a few thousand employees per tenant and hundreds of tenants. `QUESTION`: the owner should confirm expected scale. |

## 6. Availability, backup and recovery

`QUESTION` These need the owner's approval (NFR-005). Proposed starting points:

| Item                 | Proposal                                                                               |
| -------------------- | -------------------------------------------------------------------------------------- |
| Availability         | 99.5% monthly during the first year, excluding announced maintenance                   |
| Backups              | Daily full and continuous write-ahead log archiving, encrypted, in a separate location |
| Recovery point (RPO) | ≤ 15 minutes                                                                           |
| Recovery time (RTO)  | ≤ 4 hours                                                                              |
| Restore drills       | Quarterly, with results recorded                                                       |
| Maintenance page     | The designed 503 page (ADM-003)                                                        |

## 7. Usability, accessibility and devices

| ID      | Requirement                                                                                                                                                                  |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-001 | WCAG 2.2 AA on every screen in both themes (`docs/reference/design-2026-12-08-candidate/07-developer-handoff/accessibility.md`). The input border contrast fix is approved (2026-12-08: `--ac-input` aliases `--ac-muted`). Screen-reader, device, 200% zoom and High Contrast testing are still to be done. |
| NFR-002 | Responsive layouts per `responsive-behavior.md`: navigation sheet below 900px, cards instead of tables, full-screen drawers on phones.                                       |
| NFR-003 | Light and dark themes using the approved tokens.                                                                                                                             |
| NFU-01  | Browser support: the current and previous major versions of Chrome, Edge, Firefox and Safari, including mobile Safari and Chrome on Android (`RECOMMENDATION`).              |
| NFU-02  | Every list, tab, filter and open sheet is reflected in the URL (`navigation-flows.md` §7).                                                                                   |
| NFU-03  | Every screen implements loading, empty, error, success and permission-denied states.                                                                                         |

## 8. Language, dates and money

| ID      | Requirement                                                                                                                                                                     |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-008 | English UI, translation-ready. Tamil text renders correctly with Noto Sans Tamil. Full Tamil localisation is not an approved requirement yet. Names are stored as Unicode.      |
| NFR-006 | Timestamps stored in UTC and shown in the branch time zone. Business dates (joining date, leave dates) are stored as dates, not timestamps. Display format per `typography.md`. |
| NFR-007 | Money stored as exact decimals, never floating point. Indian digit grouping on display. Rounding rules approved per calculation (`BR-PAY-003`).                                 |
| NFL-01  | Financial year and policy year boundaries are configuration, not code.                                                                                                          |

## 9. API and integration

| ID      | Requirement                                                                                                                                                                                                                                                                                                            |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-010 | OpenAPI 3.1 is the canonical contract. The web client is generated from it. Breaking changes are detected in CI.                                                                                                                                                                                                       |
| NFI-01  | Mobile readiness: a future mobile app needs token-based authentication with short-lived access and rotating refresh tokens, push notification hooks, offline-tolerant check-in with server-side validation, and pagination with stable cursors. Not built for the MVP; the API must not prevent it (`RECOMMENDATION`). |
| NFI-02  | Integrations go through small provider contracts (identity, email, storage, queue) with fake adapters for tests, as `prompts/00` requires.                                                                                                                                                                             |
| NFI-03  | Every write endpoint accepts an idempotency key or is naturally idempotent.                                                                                                                                                                                                                                            |
| NFI-04  | Errors follow one documented format with stable codes.                                                                                                                                                                                                                                                                 |

## 10. Operations and observability

| ID      | Requirement                                                                                                              |
| ------- | ------------------------------------------------------------------------------------------------------------------------ |
| NFR-009 | Structured logs with correlation IDs and tenant context, without personal data. Metrics and traces for the API and jobs. |
| NFO-01  | Health and readiness endpoints. Alerts for error rate, latency, job failures and failed email deliveries.                |
| NFO-02  | Database migrations are versioned, tested and reversible or recoverable.                                                 |
| NFO-03  | Environments: local, test (CI), staging and production, with production data never copied down.                          |

## 11. Maintainability

Follow the approved [engineering quality and TDD policy](../engineering/ENGINEERING_QUALITY_AND_TDD_POLICY.md), [Definition of Done](../engineering/DEFINITION_OF_DONE.md), [test strategy](../testing/TEST_STRATEGY.md) and [frontend UI standard](../engineering/FRONTEND_UI_ENGINEERING_STANDARD.md).
