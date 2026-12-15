# Object storage

ADR-010 chose AWS S3 behind an ACUBE contract, with a local filesystem adapter for development and tests that shares the contract tests.

## Contract

`storage.Storage` (`apps/api/internal/providers/storage`): `PresignPut`, `PresignGet`, `Head`, `Open`, `Copy` and `Delete`.

| Rule              | How                                                                                                                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Private objects   | Reached only through short pre-signed URLs issued after the API's authorization check against the file's database row. Bucket credentials never reach the browser; public access is blocked.                                                                                                           |
| Keys              | `tenants/{company}/{purpose}/{file}`, from ADR-010, built only by `FileKey` from a company UUID, a purpose (`[a-z][a-z0-9_]*`) and a random file UUID. File names are metadata, never keys, so there is no path traversal. `ParseKey` accepts only that exact form when a key comes back from outside. |
| Quarantine        | Uploads land under `quarantine/tenants/{company}/{purpose}/{file}` and are copied to the final key only after the scan and content checks pass.                                                                                                                                                        |
| Signed uploads    | `PutRequest` binds the content type, the exact size, the SHA-256 checksum and the expiry. A body that differs is refused by the store.                                                                                                                                                                 |
| Downloads         | `PresignGet` sets an attachment `Content-Disposition` from `ContentDisposition`, which removes control characters, quotes and path separators and keeps non-ASCII names such as Tamil in the RFC 2231 form.                                                                                            |
| Same company      | `Copy` refuses keys from different companies (`CheckCopy`).                                                                                                                                                                                                                                            |
| Idempotent delete | Deleting a missing object succeeds.                                                                                                                                                                                                                                                                    |

Size and type limits per purpose, the real-content-type check (signature sniffing) and URL lifetimes are policy, not storage. The limits (10 MiB; PDF, PNG, JPEG; 15-minute upload and 5-minute download URLs) are SECURITY_CONTROLS §10 (D8), approved by the owner as A20 on 2026-12-10, and enforced since IMP-119 by `files.Policies`, with the signature check (`%PDF-`, the PNG signature, the JPEG SOI marker; an image carrying a PDF header in its first 1024 bytes is rejected as a polyglot). Multipart upload is not needed under the proposed limits. Lifecycle and retention rules wait for BR-DATA-001 (D12).

## Malware scanning

`scan.Scanner.Scan(ctx, reader, size)` returns `Clean` or `Infected`. An error, a timeout, a cancellation or a size mismatch is never a verdict: the file stays in quarantine and the scan is retried. `scan.ReadExactly` makes sure a truncated or oversized stream gets no verdict. The production scanner is not chosen yet (D8); `scanfake` detects only the EICAR test file and is never used in production.

## Local adapter

`storagelocal` stores files under an absolute root directory, with a metadata file holding the content type, size and checksum. Writes are atomic: temporary files are renamed into place only when the body matches. Its pre-signed URLs are HMAC-SHA256 signatures, under a key of at least 32 bytes, over the operation, key, expiry and (for uploads) content type, size and checksum. Its HTTP handler verifies them in constant time, checks the expiry, requires the signed `Content-Type`, and serves downloads with `nosniff` and `no-store`. It has no encryption at rest, replication or lifecycle rules, and is for development and tests only. The API mounts its handler at `/api/storage/local` (outside `/api/v1` and the contract; the signature is the authorization), under `/api` so the web app's proxy forwards it.

## Testing

`storagetest.Run` runs in CI against `storagelocal` over real HTTP (`httptest`). Further tests cover expired and tampered URLs (another company's key, size, type, expiry, a missing signature, a traversal key), a wrong upload `Content-Type`, download headers and a Tamil file name, a tampered download name, a method mismatch, an expired download, and no temporary files left behind.

The S3 adapter is not built yet (KL-28). The bucket and region follow the hosting decision (BR-INFRA-001). It will run the same suite against a test bucket, with SSE encryption, TLS-only bucket policy and blocked public access.
