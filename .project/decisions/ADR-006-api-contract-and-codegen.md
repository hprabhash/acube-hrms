# ADR-006: API contract and code generation

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03, awaiting the project owner's approval at the architecture gate)
- **Deciders:** Project owner

## Context

`prompts/00` makes OpenAPI 3.1 the canonical HTTP contract and asks for a generated, typed client and CI checks for drift and breaking changes. A mobile app may use the same API later (NFI-01 to NFI-04).

## Options

1. **Contract first:** write `openapi/openapi.yaml` by hand, generate the Go server interface and the TypeScript client from it.
2. **Code first:** generate the specification from Go annotations.
3. **No specification**, hand-written client.

## Decision

Option 1, with these tools (versions checked 2026-12-05):

| Purpose                         | Tool                                | Version                                                    |
| ------------------------------- | ----------------------------------- | ---------------------------------------------------------- |
| Go server interfaces and models | `oapi-codegen` (strict server, Chi) | v2.9.0. OpenAPI 3.1 support is marked initial since v2.8.0 |
| TypeScript types                | `openapi-typescript`                | 7.13.0                                                     |
| TypeScript client               | `openapi-fetch`                     | 0.17.0                                                     |
| Linting and bundling            | `@redocly/cli`                      | 2.87.0                                                     |
| Breaking-change detection       | `oasdiff`                           | v1.42.0                                                    |

The specification lives in `openapi/`, split into files per module and bundled for generation. The generated client is the package `packages/api-client`.

## Rationale

The contract is reviewed before code, both sides are generated from it, and CI can prove they match.

## Consequences

- oapi-codegen's OpenAPI 3.1 support is new. Prompt 05 must prove it on the foundation endpoints before relying on it. If a needed 3.1 feature fails, restrict the specification to the subset that works and record it, rather than switching tools mid-slice.
- CI fails when generated code is stale, when Redocly lint fails, or when oasdiff finds an unapproved breaking change.
- API conventions (errors, pagination, idempotency keys, versioning under `/api/v1`) are set in Prompt 05.

## Security

Every operation declares its security requirement and required permission. A test fails if an operation has neither a security requirement nor an entry on the public allowlist. Request bodies are validated against the schema before reaching handlers.

## Performance

Generated code adds no runtime reflection beyond JSON encoding.

## Revisit when

oapi-codegen cannot express a needed OpenAPI 3.1 feature, or the experimental v3 generator becomes stable.
