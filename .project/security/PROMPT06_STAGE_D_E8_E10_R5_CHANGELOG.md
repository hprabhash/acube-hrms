# Stage D and E8–E10 proposal — r5 changelog

- **Date:** 2026-12-09.
- **New file:** `.project/security/PROMPT06_STAGE_D_E8_E10_CONSOLIDATED_PROPOSAL_R5.md` (r5).
- **Parent:** r4, `.project/security/PROMPT06_STAGE_D_E8_E10_CONSOLIDATED_PROPOSAL_R4.md`, kept unchanged.
- **Trigger:** a read-only OpenAI Codex review of r4 (round 1), run on the owner's instruction of 2026-12-09. Rounds and dispositions are in `.project/security/PROMPT06_STAGE_D_E8_E10_CODEX_REVIEW_LOG.md`.
- **Status:** proposal only. No owner decision is made; the §G.8 checklist stays empty; implementation authorized stays NO for all 29 decisions; migration 00009 is not started. Codex's verdict is not owner approval.

## 1. Changes

| # | Section | Finding | Change |
| --- | --- | --- | --- |
| 1 | Title and header | — | r5 revision bullet; r4 history bullet; `[r5]` marker defined |
| 2 | §E.2b, hostile-target scenario | CX-2 (Low) | The digest-change examples are stated as conditional and unverified against any handler, and tied to the existing evidence-limit list |
| 3 | §E.2b, recommendation, legitimate target | CX-1 (Medium) | Withdraws the claim that clearance notifications #7–#10 are the warning channel. States that Options B and C give a legitimate target no warning of the pending request, why #7–#10 do not substitute, and that the delay is part of U-18 |
| 4 | §G.8, Codex-review item | — | Adds a record (not a tick) that Codex reviews were run; the box stays for the owner |

## 2. Unchanged

- Every other section is r4 byte-for-byte, including §G.1, §G.1a, the 29 decision rows, the §G.8 decision rows, and §G.9 U-1 to U-18.
- No option, recommendation letter, permission, notification type, audit name or v16 text changed. U-18 stays open.

## 3. Integrity

- r1, r2, r3, r4 and the r2, r3 and r4 changelogs match their earlier SHA-256 values (verified by `sha256sum -c` before and after r5).
- Line endings: LF.
