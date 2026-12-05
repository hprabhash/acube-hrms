# ADR-002: HTTP router

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03, awaiting the project owner's approval at the architecture gate)
- **Deciders:** Project owner

## Context

The API needs route groups with different middleware (public, signed-in tenant routes, platform routes), path parameters and standard `net/http` handlers so the OpenAPI generator (ADR-006) and test tools work unchanged. Go 1.22 added method and wildcard matching to the standard `ServeMux`.

## Options

1. **Standard library `net/http.ServeMux`.** No dependency. Middleware groups must be composed by hand.
2. **Chi v5** (`github.com/go-chi/chi/v5`, v5.5.0, 2026-10-14). Small, built on `net/http` types, with route groups, sub-routers and middleware stacks.
3. **Gin, Echo or Fiber.** Own context types; Fiber is not `net/http`.

## Decision

Option 2, Chi v5. Handlers stay plain `http.Handler`, so moving to the standard mux later means rewriting only the routing file.

## Rationale

Route groups map directly to the security zones in [SECURITY_BOUNDARIES.md](../../docs/architecture/SECURITY_BOUNDARIES.md): public, tenant and platform routes each get their own middleware chain, which makes a missed authorization check less likely. oapi-codegen generates Chi servers.

## Consequences

One small, stable dependency. No framework-specific context leaks into application code.

## Security

Authentication, tenant resolution, CSRF and rate-limit middleware are attached per group, never per route. A test lists every registered route and fails if a route is outside a group with authentication, unless it is on the public allowlist.

## Performance

Chi's radix-tree routing is not a bottleneck at this scale.

## Revisit when

The standard `ServeMux` gains route groups, or Chi stops being maintained.
