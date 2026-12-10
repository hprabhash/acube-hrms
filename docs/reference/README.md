# ACUBE Reference Documentation

This folder holds the source materials used to design and implement ACUBE HRMS. They are inputs to the work, not documentation of the implemented system.

## Contents

- **[Design, 2026-12-08 candidate r1](design-2026-12-08-candidate/): the current approved design reference.**
  - Approved by the owner on 2026-12-08, with limitations ([approval record](../../.project/design-handoff-2026-12-08/CANDIDATE_R1_APPROVAL.md)).
  - It is an overlay on the 2026-12-08 import: a file here replaces the same path in the import, and every other file is inherited from it.
  - It corrects X-23 to X-33, resolves X-28 (`/me/payroll`, `/me/projects`), and adds the security workflow designs of design v16 (21 screens, 126 screenshots).
  - Start with its `README.md`, `CORRECTIONS.md` and `ACCESSIBILITY-REPORT.md`.
  - Screens without an approved API operation or permission decision are design references only (see the [traceability matrix](../../.project/design-handoff-2026-12-08/TRACEABILITY.md)).
- [Design, 2026-12-08](design-2026-12-08/): the refreshed handoff imported on 2026-12-08, **kept unchanged**.
  - It is the overlay's base: files the candidate does not replace are read from here.
  - Where it conflicts with the candidate (X-23 to X-33), the candidate wins.
  - Reports: [comparison](../../.project/design-handoff-2026-12-08/COMPARISON_REPORT.md), [change impact](../../.project/design-handoff-2026-12-08/CHANGE_IMPACT_MATRIX.md), [conflicts and gaps](../../.project/design-handoff-2026-12-08/CONFLICTS_AND_GAPS.md).
- [Design, 2026-12-02](design/): the original approved handoff (67 screens, 386 screenshots), **kept unchanged as history**. It is no longer the current reference.
  - Superseded route references in both historical handoffs: `/payroll?tab=…` for employee views and `/projects/mine`. They are replaced by `/me/payroll?tab=…` and `/me/projects` (X-28).
  - Older documents that cite paths under `docs/reference/design/` record where a rule or screen came from at the time.
- [Legacy database](legacy/database/): original legacy SQL schema. Reference only; do not modify.
- [Legacy API](legacy/api/): legacy API reference materials. None have been added yet.
- [Business](business/README.md): business rules and reference materials.

## Design precedence

Approved business and security decisions (`.project/BUSINESS_RULE_DECISIONS.md`) and the tenant-context design v16 (`docs/security/TENANT_CONTEXT_DESIGN.md`) override any design handoff where they disagree. Within a handoff, the documents win over the prototype (`KNOWN-GAPS.md` section B). Sample values in a handoff are not business rules.
