# ADR-008: Roles, permissions and tenant isolation

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03, awaiting the project owner's approval at the architecture gate)
- **Deciders:** Project owner

## Context

Tenant isolation must be enforced in the backend on every query, job, export, file and cache key, and tested. A user belongs to one company (`BR-AUTH-002`). Platform admins are separate from org admins (X-14). Permissions have scopes: own, team, project, branch, all ([ROLE_PERMISSION_MATRIX.md](../../docs/product/ROLE_PERMISSION_MATRIX.md)).

## Options for isolation

1. **Shared schema with a `tenant_id` column**, checked by the application only.
2. **Option 1 plus PostgreSQL row-level security** as a second barrier.
3. **Schema per tenant.**
4. **Database per tenant.**

## Decision

Option 2.

- **Tenant from the session only.** The tenant comes from the signed-in user's account, never from a URL, header or body. A tenant-scoped URL has no tenant segment.
- **Every tenant table has `tenant_id`.** Primary keys are UUIDs; foreign keys between tenant tables include `tenant_id` (`(tenant_id, id)` composite keys), so a row cannot reference another tenant's row.
- **Every query filters by `tenant_id`.** Store functions take the tenant as a required typed argument. A CI check flags queries without the filter (ADR-004).
- **Row-level security** is enabled on every tenant table. Each request runs in a transaction that sets `app.tenant_id` with `SET LOCAL`. The application role cannot bypass the policies. If the setting is missing, the policies return no rows.
- **Platform zone:** platform admins are a separate table and sign in to platform routes only. Platform operations that touch tenant data use a separate, audited code path and database role.
- **Background jobs** carry the tenant explicitly and set it the same way before touching data.
- **Files and caches** use the tenant in the object key and cache key (ADR-010).

## Decision for permissions

- Permissions are fixed codes defined in code (for example `leave.request.approve`). Roles map to permissions; the default role set is in the matrix. Whether tenants may define custom roles is a later decision.
- Each permission check passes the permission, the scope and the target record to one policy function per module. Handlers never check role names.
- The menu the web app shows comes from the API's permission list for the user, but every API call checks again.

## Rationale

Shared schema is the simplest to run and migrate at expected scale. Row-level security means a forgotten filter returns nothing instead of another company's data.

## Consequences

- Each request needs a transaction to scope `SET LOCAL`, which reduces pooling flexibility a little.
- Every endpoint gets a cross-tenant denial test: a user of tenant A asks for a record of tenant B and gets `404`, never the data.
- Reports and exports run through the same scoped store functions.

## Security

This ADR is the main control for the risk "data from one company is shown to another" (R-05). Prompt 06 adds the threat model and the BOLA/IDOR test plan.

## Performance

Indexes lead with `tenant_id`. Row-level security policies are simple equality checks, which the planner handles well. Prompt 11 measures it.

## Revisit when

A tenant needs physical separation by contract or law; or one tenant's size dominates the database.
