# ACUBE HRMS — Reference Materials README

This file is the authoritative guide to placing and using the existing ACUBE reference materials. It is not a design-generation prompt. The Claude Design handoff has already been run; place its exported files in the design reference location below.

## Put these files in the existing monorepo

```text
<existing-monorepo-root>/
  docs/
    reference/
      README.md                         # copy this guide here (or merge it)
      design/                           # completed Claude Design handoff; do not regenerate
        README.md
        01-brand/
        02-design-system/
        03-screenshots/
        04-components/
        05-interactions/
        06-modules/
        07-developer-handoff/
      legacy/
        database/
          legacy-schema.sql              # original schema dump, unchanged
        api/                             # old API docs/OpenAPI/Postman collection, if any
        requirements/                    # prior requirements/SRS, if any
        user-guides/                     # existing business/user docs, if any
      business/
        workflows/                       # approved workflow references
        hr/                              # HR policy references
        payroll/                         # authoritative payroll/statutory source material
        leave/                           # approved leave policy
        attendance/                      # attendance rules
  openapi/                               # canonical new API contract (not legacy reference)
  db/
    migrations/
    queries/
  .project/                              # tracked project decisions, status, test evidence
  prompts/                               # this pack; add to .gitignore
```

## 1. Completed Claude Design handoff
Extract the ZIP produced by Claude Design into `docs/reference/design/`. Preserve its directory structure and original exports. Include the handoff README, brand assets, tokens, CSS variables, screen exports, component catalog, interaction specifications, module mapping and accessibility notes. Keep screenshots organized by device size and theme. If a Figma source exists, preserve its source link and export snapshot. Do not ask Claude Code to redesign or regenerate these assets. Claude Code must audit completeness and implement the approved design faithfully.

## 2. Existing database schema
Place the original schema dump at `docs/reference/legacy/database/legacy-schema.sql`. Keep it unchanged and label its source/database engine/date. For PostgreSQL, a schema-only dump can be created with `pg_dump --schema-only --no-owner --no-privileges`. If the source DB is MySQL or another engine, preserve its native schema dump; do not silently convert it. Do not include production records or personal data. The agent must analyze tables, constraints, indexes, relationships, naming, data types and migration implications; produce a mapping to the target schema and safe migration plan. Preserve existing table structures where practical to ease migration, but do not perpetuate unsafe or unsuitable designs without an ADR.

## 3. Existing API material
Place old API specs, Postman collections, endpoint lists and examples under `docs/reference/legacy/api/`. Mark them as legacy reference, not automatically authoritative. The new `openapi/` contract is canonical after requirements and compatibility review. Document endpoint changes and compatibility/deprecation strategy.

## 4. Business rules and policies
Place only approved policies and source documents in `docs/reference/business/`. Payroll and statutory rules must be based on current authoritative sources and explicit business approval; do not infer legal rules from generic examples. Record source, jurisdiction, effective date and approval status. If information is missing, identify it as a decision/blocker rather than inventing policy.

## 5. Authority and conflict handling
- Approved design handoff: visual/UI behavior source of truth unless a defect or explicit change is approved.
- Approved business policies: business-rule source of truth.
- Legacy SQL/API: compatibility and migration references, not unquestionable design constraints.
- Requirements baseline and ADRs: record resolved decisions and conflicts.
- `openapi/`: canonical new HTTP contract.
- Migrations: canonical schema evolution history.
- `.project/`: canonical implementation status, traceability, decisions, risks and verification evidence.

Never edit original reference files. If two references conflict, record the conflict and recommend a resolution; do not silently choose. Do not place secrets, production exports, customer PII or live credentials in the repo.
