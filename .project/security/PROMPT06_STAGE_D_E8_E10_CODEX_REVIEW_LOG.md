# Stage D and E8–E10 proposal — Codex review log

- **Purpose:** record of the independent review rounds required by AGENTS.md ("request a read-only Codex review when it is available, and assess every finding").
- **Reviewer:** OpenAI Codex, through the installed `codex@openai-codex` Claude Code plugin (`codex-companion.mjs task`, read-only sandbox). Lead engineer: Claude Code.
- **Authority:** a Codex verdict is a reviewer's opinion. It is not owner approval, does not tick §G.8, and does not change any decision or unresolved question.

## Round 1 — review of r4

- **Date:** 2026-12-09. Effort: high. Sandbox: read-only.
- **Scope sent:** r4 and its changelog, checked against v16, the decision status, the contract, migration 00008 and the business-rule decisions. Hard boundaries stated: proposal only, 29 × NO, empty checklist, U-1–U-18 open, no 00009, no invented rules.
- **Verdict (Codex):** "Fit for owner review with the two wording clarifications above."
- **Codex verified as correct:** NO authorization and 00009 not started; §G.8 empty; U-1–U-18 open and U-17 separate from U-18; the account of 00008 `platform_start_totp_enrolment`; `Idempotency-Key` silent on `If-Match` order; `listAuditEvents` uses `audit.view` with `all` scope; the `22023` split.
- **Could not verify (Codex):** future handler behaviour, future listing and detail authorization, practical availability of the hostile-target actions.

| ID | Severity | Location | Finding | Claude assessment | Disposition |
| --- | --- | --- | --- | --- | --- |
| CX-1 | Medium | r4 §E.2b, line 1435 | Clearance notifications are presented as the warning channel for a legitimate target, but they do not warn of a pending containment request | **Valid.** §E.2 #7–#10 fire only on clearance events. Codex's evidence was partly imprecise: #7 does reach the target on the first Step A (v16 §11.17 line 1127 concerns admin notification of repeats). The conclusion holds either way | Fixed in r5 |
| CX-2 | Low | r4 §E.2b, line 1399 | The digest-change examples read as available actions, but no implemented handler is verified | **Valid.** r4 already labels the scenario an inference and lists the dependency at line 1385, but the examples were phrased as facts | Fixed in r5 |

- **Claude self-correction while fixing CX-1:** a first draft said a legitimate target learns of the request through `security.access_removed`. Its recipients are active admin-equivalent users (§E.2 #3), so this was not supported; the sentence was corrected before round 2.

## Round 2 — verification of r5

- **Date:** 2026-12-09. Effort: medium. Sandbox: read-only. Same Codex thread, resumed; Codex was told not to rely on Claude's summary and to diff r4 against r5 itself.
- **Asked to check:** that the r5 edits resolve CX-1 and CX-2 without new overstatement (including the #7–#10 trigger claim and the `security.access_removed` sentence); that nothing beyond the changelog changed; that the §G.8 sub-bullet is not a tick; that this log is accurate; any new defect. Claude's correction of the CX-1 evidence was put to Codex to challenge.
- **Result (Codex):** "No new findings (CX-3+)." The r4→r5 diff contains only the listed changes; decision rows, unresolved questions and checklist choices are unchanged; the sub-bullet "explicitly says 'Record, not a tick'"; the log accurately records round 1, including the #7 correction.
- **Verdict (Codex):** "R5 accurately resolves the round-1 findings, with no new defect identified."

## Status

- **Review status:** `CODEX_REVIEWED` for r4 (round 1) and r5 (round 2). One correction cycle (round 1 → r5) and one verification round used, of three permitted; no disagreement remains. The round 2 and Status sections of this log were written after round 2 and were not themselves reviewed by Codex.
- **Open findings:** none from Codex.
- **Not covered by this review:** owner decisions (29 decisions, U-1–U-18, §G.8) remain the owner's. Nothing is approved and implementation authorized stays NO.
