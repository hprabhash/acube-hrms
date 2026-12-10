# Incident response

- **Status:** Draft, Prompt 06 (owner decision D15), 2026-12-09. **It has not been tested.** R-DB10-1 cannot be accepted for production until this plan exists and has been tested in an exercise (owner condition, 2026-12-07).
- **Scope:** security incidents affecting ACUBE HRMS: the web app, the Go API, PostgreSQL, the mailer and background workers, the repository and CI, and the people who operate them.
- **Not invented here:** names, phone numbers, email addresses, contracts, legal obligations and notification deadlines. Every person is a role placeholder in angle brackets. The owner assigns real people (F-10), and legal advice settles the obligations (section 9).
- **Related:** [THREAT_MODEL.md](THREAT_MODEL.md), [SECURITY_CONTROLS.md](SECURITY_CONTROLS.md), `.project/security/SECURITY_FINDINGS.md`, [TENANT_CONTEXT_DESIGN.md](TENANT_CONTEXT_DESIGN.md) section 9.4 (key leaks).

## 1. Roles

One person may hold several roles in a small team. The incident commander and the communications role should not be the same person in a High or Critical incident.

| Role                   | Placeholder             | Responsibilities                                                                                                                 |
| ---------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Incident commander     | `<INCIDENT_COMMANDER>`  | Declares the incident and its severity, coordinates, decides on containment, keeps the timeline, closes the incident             |
| Security lead          | `<SECURITY_LEAD>`       | Technical investigation, evidence preservation, scope of exposure, eradication                                                   |
| Engineering lead       | `<ENGINEERING_LEAD>`    | Code and database changes, deployments of fixes, restoring service                                                               |
| Platform operator      | `<PLATFORM_OPERATOR>`   | Platform-admin actions (suspending and reactivating companies), key installation and retirement as `acube_owner`, hosting access |
| Communications lead    | `<COMMUNICATIONS_LEAD>` | Messages to affected companies and users, and to staff, using wording approved by the product owner and legal adviser            |
| Legal adviser          | `<LEGAL_ADVISER>`       | Whether and when notification is required, to whom, and the content. Required for any incident involving personal data           |
| Product owner          | `<PRODUCT_OWNER>`       | Business decisions, risk acceptance, approval of external communications                                                         |
| Security report intake | `<SECURITY_CONTACT>`    | Receives vulnerability reports and suspected incidents from staff, customers and researchers (F-10)                              |

Until the owner assigns these roles, the product owner holds all of them.

## 2. Severity

These levels are a proposal for the owner's review. They set urgency and who is involved. They do not set any legal deadline.

| Level        | Meaning (examples)                                                                                                                                                                                                                           | Who is involved                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Critical** | Confirmed or likely access to another company's data; compromise of the API process, a database role, the assertion key, the field-encryption key or the mailer key; a compromised platform admin; personal data exposed outside the company | All roles, including the legal adviser, at once                                                     |
| **High**     | A compromised tenant admin or privileged account; a secret committed to the repository; a vulnerable dependency known to be exploitable in our code; tampering with the audit log suspected                                                  | Incident commander, security lead, engineering lead; legal adviser if personal data may be involved |
| **Medium**   | A compromised ordinary account; repeated authorization failures or lockouts that suggest an attack; a vulnerability with no known exploitation                                                                                               | Security lead and engineering lead                                                                  |
| **Low**      | Suspicious activity with no evidence of access; findings from scanners and reviews                                                                                                                                                           | Handled through the findings register                                                               |

When in doubt, choose the higher level. The level can be lowered later, with the reason recorded.

## 3. Phases

1. **Detect and report.** Sources: security events (SECURITY_CONTROLS.md section 9), the audit log, CI scanners, user and customer reports to `<SECURITY_CONTACT>`, provider notices.
2. **Triage.** The incident commander opens an incident record (section 7), sets the severity and assigns roles.
3. **Preserve evidence before changing anything** that would destroy it (section 6).
4. **Contain** (section 4 playbooks). Prefer actions that are reversible and audited.
5. **Eradicate.** Remove the cause: the vulnerable code, the leaked credential, or the attacker's access.
6. **Recover.** Restore service, verify the controls, and monitor closely for recurrence.
7. **Notify** as the legal adviser directs (section 9), with messages approved by the product owner.
8. **Review** within a time the owner sets, without blame: the cause, the timeline, what worked, and the actions. Update the threat model, the findings register and this plan.

## 4. Playbooks

Each step names the control it uses. The tenant and platform functions write audit events. The operator functions run as `acube_owner` (installing and retiring keys, platform admin status) do not, so the incident record must log each use: who ran it, when, and why.

### 4.1 Suspected leak of the assertion key (design 9.4)

1. `<PLATFORM_OPERATOR>`, as `acube_owner`, retires the key at once (`app.retire_assertion_key`). Any assertion signed with it then fails verification.
2. Install a new key (`app.install_assertion_key`, the secret as a bound parameter) and deploy the API with the new key ID.
3. Revoke every session created since the suspected leak.
4. Treat it as a compromise of the API process (4.3) until the cause is known.

### 4.2 Suspected leak of the mailer key

1. Retire the mailer public key (`app.retire_mailer_key`). Token writers then fail closed (`ACB02`) until a new key is installed, so invitations and resets stop.
2. Generate a new key pair, install the public key (`app.install_mailer_key`), and put the private key in the mailer's secrets.
3. Revoke any open invitation, reset or verification token that was in the outbox while the old key was valid. Re-issue them through the normal flows.

### 4.3 Compromise of the API process or a database role credential (R-DB10-1)

1. Isolate the affected hosts. Rotate every database role password and every application secret (section 7 of SECURITY_CONTROLS.md).
2. Retire the assertion key (4.1).
3. Revoke all sessions. Suspend affected companies if continued access is a risk (`app.platform_suspend_tenant`, which also invalidates pending clearance attempts and revokes sessions).
4. Use the audit log to find which companies had signed-in users during the exposure window. They are the companies exposed under R-DB10-1.

### 4.4 Compromised tenant user or admin

1. Revoke the user's sessions (`app.admin_revoke_user_sessions`) and disable the account (`app.admin_set_user_status`). Where the only admins are restricted recoverers, use the containment path. It needs a second approval, and a company suspension request goes to the platform if no approver is eligible (SC-DEL-22 to SC-DEL-24).
2. Review the account's role changes, approvals, exports and data access in the audit log. Revoke any grant it made that is not legitimate (`app.admin_revoke_user_role`).
3. Recovery of the account follows the approval and clearance rules (design 11.13 to 11.17). Restoring access is never immediate.

### 4.5 Compromised platform admin

1. The platform operator, as `acube_owner`, disables the account (`app.set_platform_admin_status`, which also revokes its platform sessions).
2. Review the platform audit log: company creation, suspension and reactivation, invitation re-issues, second-admin fulfilment.
3. Reverse any action that is not legitimate, through the audited platform functions.

### 4.6 Data exposed to another company

1. Treat it as Critical. Preserve the audit and database evidence.
2. Check the bound tenant context (`db/tests/07_binding.sql` guarantees). Look for the security event "tenant-binding mismatch" in the logs.
3. Disable the affected path. Engage the legal adviser at once.

### 4.7 Secret committed to the repository

1. Rotate the secret first, because Git history is permanent once pushed.
2. Remove the secret from the working tree. Rewriting shared history needs the owner's explicit approval, and it does not make the secret safe again.
3. Check whether CI logs or forks hold it.

### 4.8 Vulnerable or malicious dependency

1. Check whether the vulnerable code is reachable (govulncheck once Go exists; the OSV advisory details).
2. Upgrade, patch or remove it. If none of these is possible, record a time-limited exception in `osv-scanner.toml` with the owner's approval.

### 4.9 Backup exposure

1. Revoke the exposed copy and rotate the keys that protect it (D13; hosting decision BR-INFRA-001).
2. Treat it as exposure of all the data the backup holds.

## 5. Containment tools available today

These are implemented in the database (migrations 00008 and 00009) and tested. The Go API and the admin screens that call them are Prompt 07 and Prompt 08 work. Until then they can be run only by operators through the database.

- Session revocation:
  - your own session: `app_revoke_my_session`;
  - a user's sessions: `admin_revoke_user_sessions`;
  - containment of a user's account, sessions or devices: `admin_request_account_action` with `contain_disable`, `contain_revoke_sessions` or `contain_revoke_devices`. It acts at once, or needs a second approval when the actor is a restricted recoverer.
- Disabling a user: `admin_set_user_status`.
- Disabling a platform admin (operator only): `set_platform_admin_status`.
- Suspending and reactivating a company: `platform_suspend_tenant`, `platform_reactivate_tenant`.
- Retiring the assertion key and the mailer key: `retire_assertion_key`, `retire_mailer_key`.

## 6. Evidence

- **Tenant audit log (`audit_events`).** No runtime role can update or delete it. Export the relevant rows before any restore.
- **Platform audit log.**
- **Database server logs, API logs and proxy logs.** Copy them to a location the incident team controls.
- **Hosts.** Take snapshots or images before rebuilding them, when the hosting allows it.
- **Chain of custody.** Record who collected what, when, and where it is kept. Handle personal data in evidence with the same care as production data.

## 7. Incident record

Each incident record holds:

- an ID and the time it was opened;
- its severity, with every change and the reason;
- the roles assigned;
- a timeline of events and actions;
- the affected companies and data;
- the evidence collected;
- containment and eradication steps;
- the notification decisions and their basis;
- the post-incident actions.

The records are confidential. Where they are kept is decided with hosting.

## 8. Communication

- Only the communications lead speaks to customers or the public, with wording the product owner and the legal adviser have approved.
- Do not share secrets, attacker details or personal data in tickets, chat or email beyond what the incident needs.
- Tell affected companies what happened, what data was involved, what has been done, and what they should do. The timing and the content follow legal advice.

## 9. Legal and regulatory notification: legal advice required

**This plan does not state any legal obligation or deadline.** Before production, and before any incident involving personal data, the product owner must get legal advice on these questions:

- Which Indian privacy, data-protection and incident-notification requirements apply to ACUBE HRMS, as a processor of HR data for client companies, and to the client companies themselves.
- Who must be notified, in what form and within what time.
- What the contracts with client companies must say about notifying them.
- Whether any requirement applies to client companies or employees outside India.

The answers are recorded here, with their source, when the legal adviser provides them. Retention of incident records also waits for BR-DATA-001.

## 10. Testing this plan

- **Before production:** at least one tabletop exercise covering 4.1 and 4.4, in a non-production environment we own. Record the result here. This is a condition for accepting R-DB10-1.
- **After that:** exercises at a frequency the owner sets, and after any significant change to the architecture or the team.
- Restore drills for backups belong to D13 and Prompt 13.

| Date | Exercise     | Participants (roles) | Result | Actions |
| ---- | ------------ | -------------------- | ------ | ------- |
| —    | Not yet held | —                    | —      | —       |
