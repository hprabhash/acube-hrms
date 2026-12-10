# Candidate r1 approval and promotion record

- **Date:** 2026-12-08.
- **Decision:** the owner approved design handoff candidate r1 as the **current design reference**, with the limitations below.
- **Recorded by:** the agent, from the owner's written instruction.

## 1. What is now the reference

| Location | Status |
| --- | --- |
| `docs/reference/design-2026-12-08-candidate/` | **Current approved design reference** (candidate r1). It is an overlay: a file there replaces the file at the same path in the 2026-12-08 import, and every other file is inherited from the import |
| `docs/reference/design-2026-12-08/` | Historical import, kept unchanged. Still needed as the overlay's base for inherited files. Where it conflicts with the candidate (X-23 to X-33), the candidate wins |
| `docs/reference/design/` | Historical 2026-12-02 handoff, kept unchanged. It is no longer the current reference |

Promotion was done by reference, not by copying, so neither original handoff was overwritten or deleted.

**Precedence is unchanged:** approved business and security decisions (`.project/BUSINESS_RULE_DECISIONS.md`) and design v16 override any handoff.

## 2. Approved refinements

| Item | Decision |
| --- | --- |
| Dark-theme destructive button (`--ac-card` text on `--ac-error`, 7.65:1) | Approved |
| Input and control borders: `--ac-input` aliases `--ac-muted` (5.90:1 light, 7.30:1 dark) | Approved, including the heavier dark-theme look |
| E13: heavier dark-theme input borders | Documented as an **accepted visual trade-off** |
| Tooltip on popover tokens (`--ac-popover`, `--ac-fg`, `--ac-border`, `--ac-shadow-pop`) | Approved |
| Avatar initials: text token per palette slot (lowest 4.63:1) | Approved |
| X-28 | Resolved: `/me/payroll` and `/me/projects` (`docs/reference/design-2026-12-08-candidate/X28-ROUTE-COMPARISON.md`) |

## 3. Limitations attached to the approval

1. **Accessibility results are recorded as measured** (`ACCESSIBILITY-REPORT.md`):
   - automated checks only: 3,150 contrast checks, 944 tab stops and 88 responsive runs, with 0 findings;
   - **untested:** screen readers, physical devices, 200% zoom and Windows High Contrast.
2. **Frontend requirements, not built in the prototypes:**
   - focus trapping in dialogs and drawers;
   - focus return to the trigger;
   - focus moving to the first error on submit.
3. **Design reference only.** Screens without an approved API operation or permission decision may not be built from the design alone. This applies to:
   - 04-08 role editor;
   - 04-09 invitation revocation;
   - 16-05 first platform enrolment;
   - every Stage D screen until Stage D is implemented and verified.
4. **Settings 15-01 remains partly ready.** Allowed ranges (platform minimums) are pending, and only the security section is designed.
5. **No deferred feature is authorised:** tenant billing, tenant branding, "View as", Aadhaar storage, IP allow-list, IT approval chains and payroll, which stays blocked until its rules are approved.

## 4. Blocked pending explicit owner approval (E8–E10)

| # | Item | Needs | Status |
| --- | --- | --- | --- |
| E8 | Role editing (04-08); role creation is a later decision (ADR-008) | A permission code and contract operations for role-change request, decision and cancel (v16 11.12 B) | **Blocked.** No code is invented and nothing is implemented |
| E9 | Invitation revocation without re-sending (04-09) | A permission code and contract operation (`admin_revoke_invitation` is named in v16) | **Blocked.** No code is invented and nothing is implemented. Sending and re-sending through `inviteEmployee` are unaffected |
| E10 | First platform authenticator enrolment (16-05) | An enrolment-code parameter on `startPlatformTotpEnrolment` (v16 11.6) | **Blocked** for first enrolment. Sign-in and two-step verification use existing operations |

The distinction between `use` and `may_assign` is preserved in every design and document.

## 5. Not changed by this record

- No application source code changed.
- No database file, migration or API implementation changed.
- Prompt 07 is not started.
- The Stage D proposal still awaits approval.
- No commit, push, merge, fetch or branch switch was made.
