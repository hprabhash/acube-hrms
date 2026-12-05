# ADR-010: File storage

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03, awaiting the project owner's approval at the architecture gate)
- **Deciders:** Project owner

## Context

Files include employee documents, tax proofs, asset photos, payslips and exports. They hold sensitive personal data. `prompts/17` asks for an `ObjectStorage` contract, an S3-compatible adapter with AWS S3 first, private objects, presigned URLs and tenant-scoped keys.

## Options

1. **AWS S3** through `aws-sdk-go-v2` (release 2026-12-04), behind an `ObjectStorage` interface.
2. **Files in PostgreSQL** (`bytea`).
3. **Local disk on the API server.**

## Decision

Option 1. A local filesystem adapter is used for development and tests, with shared contract tests for both adapters. The bucket and region follow the hosting decision (ADR-003, ADR-012) and need the owner's approval.

## Rationale

Object storage keeps large files out of the database and backups, supports lifecycle rules for retention, and lets browsers upload and download directly with short-lived presigned URLs.

## Consequences

- Object keys are random and include the tenant: `tenants/{tenant_id}/{purpose}/{uuid}`. File names are stored as metadata, never used as keys.
- A database row records every object (owner, purpose, size, checksum, content type, retention class), so access is checked against the database before a URL is issued.
- Retention periods depend on `BR-DATA-001` and are not set yet.

## Security

Public access blocked on the bucket. Encryption at rest and TLS. Presigned URLs expire within minutes and are issued only after an authorization check. Server-side checks of size and real content type; a malware-scanning hook is planned for uploads (Prompt 06). The browser never sees bucket credentials.

## Performance

Direct browser transfer keeps file traffic off the API.

## Revisit when

Hosting moves away from AWS (any S3-compatible service fits the same adapter).
