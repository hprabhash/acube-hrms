"""Builds docs/database/DATA_DICTIONARY.md from catalog extracts.

Called by db/scripts/generate-data-dictionary.sh with the extract directory and
the output path. Each extract is one JSON document (psql's json_agg), so values
that span lines, such as CHECK expressions and comments, cannot break parsing.
Every table must appear in GROUPS and DATA_CLASS, so a new table cannot be left
out of the dictionary or unclassified silently. Tested by test_data_dictionary.py.
"""
import collections
import json
import sys

GROUPS = [
    ("Platform", "tenants platform_users platform_sessions platform_recovery_codes platform_audit_events "
     "organization_settings organization_legal_details legal_texts ip_allowlists ip_allowlist_requests employee_id_sequences company_suspension_requests policy_setting_versions policy_setting_locks policy_setting_schedules"),
    ("Organization", "branches job_openings departments designations holiday_calendars holidays optional_holidays master_values master_value_labels grades"),
    ("Identity and access", "users password_credentials external_identities sessions mfa_totp_factors mfa_recovery_codes "
     "trusted_devices two_step_challenges authentication_events invitations password_reset_tokens email_verification_tokens "
     "oidc_sign_in_flows roles role_permissions user_roles user_role_branches role_change_requests role_grant_requests "
     "second_admin_requests account_action_requests recovery_restrictions clearance_attempts user_status_changes idempotency_keys "
     "user_presence"),
    ("People", "employees employee_positions employee_bank_accounts employee_tax_ids employee_aadhaar aadhaar_settings employee_record_settings employee_pt_exemptions employee_statutory_numbers files file_object_purges employee_documents employee_document_requests employee_change_requests employee_family_members employee_verifications employee_nominations employee_skills employee_certifications employee_passports employee_visas employee_nomination_filings employee_qualifications employee_previous_employment"),
    ("Attendance and timesheets", "attendance_punches attendance_corrections on_duty_requests attendance_flags attendance_flag_reviews attendance_unlocks shifts attendance_settings branch_geofences attendance_devices attendance_device_users employee_shift_assignments night_consents overtime_eligibility overtime_approvals employee_rosters timesheet_weeks timesheet_entries timesheet_queries timesheet_settings timesheet_reminders"),
    ("Leave", "leave_types leave_settings leave_requests leave_request_files comp_off_requests leave_adjustments leave_policy_settings leave_refusals leave_year_closings "
     "leave_year_closing_lines work_from_home_requests leave_encashment_requests"),
    ("Assets", "assets asset_requests asset_custody asset_settings accessory_categories accessory_items accessory_assignments software_licences licence_seats asset_maintenance accessory_part_returns"),
    ("Payroll", "payroll_settings salary_components salary_structures salary_structure_lines grade_ctc_bands employee_salaries "
     "employee_salary_lines payroll_runs payroll_report_schedules payroll_run_lines payroll_run_line_items payroll_run_line_salaries payroll_run_lop "
     "payroll_run_variable payroll_run_arrears payroll_run_leave_adjustments payroll_run_leave_encashments payroll_run_holds payroll_hold_releases payroll_run_unlocks payroll_bank_advices payroll_ytd_openings "
     "payroll_bank_advice_payments statutory_output_settings statutory_filing_records statutory_rule_versions statutory_rule_confirmations payslip_settings "
     "statutory_format_confirmations"),
    ("Tax declarations", "tax_declaration_windows tax_declarations tax_declaration_submissions tax_declaration_changes tax_proofs tax_proof_files tax_proof_events tax_proof_reminders tax_certificates"),
    ("Loans and advances", "loan_settings employee_loans loan_perquisite_terms payroll_run_loan_recoveries employee_vpf_elections"),
    ("Reimbursements", "claim_settings claim_types reimbursement_claims reimbursement_claim_files payroll_run_claim_payments"),
    ("Approvals and projects", "approval_requests approval_steps approval_settings approval_delegations approval_step_events clients projects project_assignments staffing_requests project_assignment_rates project_settings"),
    ("Announcements and policies", "announcements announcement_reads announcement_recipients announcement_notices policy_settings policy_documents policy_document_versions policy_acknowledgements policy_reminders policy_reminder_runs policy_version_chapters policy_version_drafts policy_draft_chapters policy_chapter_reads"),
    ("Onboarding", "onboardings onboarding_offers onboarding_checklist_templates onboarding_items onboarding_settings"),
    ("Help desk", "helpdesk_tickets helpdesk_messages helpdesk_ticket_events helpdesk_ticket_sequences helpdesk_settings helpdesk_ticket_ratings helpdesk_ticket_files"),
    ("Exits", "exit_cases exit_clearance_items exit_interviews exit_settings settlements settlement_lines settlement_due_notices former_employee_access exit_asset_recoveries"),
    ("Reports", "saved_reports saved_report_shares report_schedules report_schedule_recipients report_deliveries report_favourites"),
    ("Appraisals", "appraisal_settings appraisal_cycles appraisals appraisal_ratings appraisal_reminder_runs appraisal_nudges appraisal_self_review_drafts"),
    ("Data retention and erasure", "retention_settings retention_terms retention_erasure_documents retention_terms_confirmations retention_runs erasure_requests"),
    ("Notifications and audit", "notifications notification_deliveries notification_preferences reminders_sent notification_settings notification_templates email_sender_settings email_test_sends audit_events export_jobs"),
]

# Data classes of NON_FUNCTIONAL_REQUIREMENTS.md. Sensitive: credentials, secrets,
# bank and tax identifiers, pay. Personal: about an identifiable person.
# Internal: configuration and reference data.
_SENSITIVE = (
    "password_credentials mfa_totp_factors mfa_recovery_codes platform_users platform_recovery_codes "
    "employee_bank_accounts employee_change_requests employee_tax_ids employee_passports employee_aadhaar employee_pt_exemptions employee_statutory_numbers employee_salaries employee_salary_lines payroll_run_lines "
    "payroll_run_line_items payroll_run_line_salaries payroll_run_lop payroll_run_variable payroll_run_arrears payroll_run_leave_adjustments payroll_run_leave_encashments "
    "payroll_ytd_openings payroll_run_holds payroll_hold_releases payroll_bank_advices payroll_bank_advice_payments tax_declarations tax_declaration_submissions tax_proofs tax_proof_events employee_loans loan_perquisite_terms payroll_run_loan_recoveries reimbursement_claims payroll_run_claim_payments onboarding_offers exit_interviews settlements settlement_lines idempotency_keys"
)
_PERSONAL = (
    "employees employee_positions users sessions user_presence external_identities invitations audit_events export_jobs notifications "
    "notification_deliveries email_test_sends notification_preferences platform_sessions platform_audit_events trusted_devices password_reset_tokens "
    "email_verification_tokens two_step_challenges authentication_events oidc_sign_in_flows account_action_requests "
    "recovery_restrictions clearance_attempts user_status_changes second_admin_requests role_change_requests role_grant_requests "
    "attendance_punches attendance_corrections on_duty_requests attendance_flags attendance_device_users employee_shift_assignments night_consents overtime_eligibility overtime_approvals employee_rosters timesheet_weeks timesheet_entries timesheet_queries timesheet_reminders leave_requests leave_adjustments comp_off_requests "
    "leave_refusals leave_year_closing_lines work_from_home_requests leave_encashment_requests staffing_requests asset_requests asset_custody accessory_assignments accessory_part_returns licence_seats approval_requests approval_steps approval_delegations approval_step_events project_assignments user_roles user_role_branches payroll_run_unlocks tax_declaration_changes "
    "announcement_reads announcement_recipients employee_document_requests onboardings onboarding_items helpdesk_tickets helpdesk_messages helpdesk_ticket_events helpdesk_ticket_ratings helpdesk_ticket_files exit_cases exit_clearance_items former_employee_access "
    "organization_legal_details policy_acknowledgements policy_chapter_reads policy_reminders policy_reminder_runs reminders_sent appraisal_reminder_runs appraisal_nudges tax_proof_reminders employee_family_members employee_verifications employee_nominations employee_skills employee_certifications employee_visas employee_nomination_filings employee_qualifications employee_previous_employment"
)
_INTERNAL = (
    "policy_version_chapters policy_version_drafts policy_draft_chapters tenants organization_settings legal_texts ip_allowlists ip_allowlist_requests employee_id_sequences company_suspension_requests branches branch_geofences attendance_devices departments designations "
    "holiday_calendars job_openings holidays optional_holidays roles role_permissions leave_types leave_settings leave_policy_settings approval_settings timesheet_settings loan_settings claim_settings aadhaar_settings employee_record_settings file_object_purges assets asset_settings software_licences asset_maintenance accessory_categories accessory_items payroll_settings statutory_output_settings "
    "salary_components salary_structures salary_structure_lines payroll_runs projects tax_declaration_windows claim_types "
    "statutory_rule_versions statutory_rule_confirmations statutory_format_confirmations "
    "announcements announcement_notices attendance_flag_reviews settlement_due_notices onboarding_checklist_templates onboarding_settings helpdesk_ticket_sequences helpdesk_settings exit_settings notification_settings notification_templates email_sender_settings project_settings policy_settings policy_documents policy_document_versions master_values master_value_labels grades shifts attendance_settings"
)
DATA_CLASS = {t: "Sensitive" for t in _SENSITIVE.split()}
DATA_CLASS.update({t: "Personal" for t in _PERSONAL.split()})
DATA_CLASS.update({t: "Internal" for t in _INTERNAL.split()})
DATA_CLASS.update({
    "project_assignment_rates": "Sensitive (business-confidential)",
    "grade_ctc_bands": "Sensitive (business-confidential)",
    # Z-28e: the company's statutory payments, challans and receipt numbers.
    "statutory_filing_records": "Sensitive (business-confidential)",
    # IMP-185: retention periods and runs hold counts only; an erasure request names a former employee and why.
    "retention_settings": "Internal",
    "retention_terms": "Internal",
    "retention_erasure_documents": "Internal",
    "retention_terms_confirmations": "Internal",
    "retention_runs": "Internal (counts only)",
    "erasure_requests": "Sensitive (who is to be erased and the reason; the preview and result are counts only)",
    # IMP-182: appraisals are confidential (the employee, the appraiser and HR only).
    "appraisals": "Sensitive (confidential: the self-review, who appraises whom, the stage)",
    "appraisal_ratings": "Sensitive (confidential: the rating and the appraiser's comments)",
    "appraisal_self_review_drafts": "Sensitive (confidential: an unsent self-review, read by its writer alone)",
    "appraisal_settings": "Internal",
    "appraisal_cycles": "Internal (who opened or closed a cycle is Personal)",
    # IMP-180: saved reports keep a report's definition, never its figures; who owns and receives them is Personal.
    "saved_reports": "Internal (the owner's user ID and the name they chose are Personal)",
    "report_favourites": "Internal (a person's own starred reports; the user ID is Personal)",
    "saved_report_shares": "Internal",
    "report_schedules": "Internal (who set it is Personal)",
    "report_schedule_recipients": "Personal",
    "report_deliveries": "Personal",
    # IMP-152: copies of the settings stores, with who changed or locked them and why.
    "policy_setting_versions": "Internal (the changer's user ID is Personal)",
    "policy_setting_locks": "Internal (who locked or unlocked, and the reason, are Personal)",
    "policy_setting_schedules": "Internal (who scheduled or cancelled a change is Personal)",
    # IMP-154: a closed leave year (who closed it, under which law); its lines are per employee.
    "leave_year_closings": "Internal (who closed the year is Personal)",
    "clients": "Personal (the primary contact's name, role, email and phone; the rest is Internal)",
    "files": "Personal (contents may be Sensitive)",
    "employee_documents": "Personal (contents may be Sensitive)",
    # UX-D-023 (D-80 (11)): HR unlocking an approved month's attendance, with the reason.
    "attendance_unlocks": "Internal (who unlocked or locked again, and the reason, are Personal)",
    # UX-D-032 (D-81 (2)): a person's own payroll report email schedule; no figures.
    "payroll_report_schedules": "Internal",
    # UX-D-014 (D-81 (4)): an employee's issued Form 16 / Form 130 part; the PDF holds PAN and tax figures.
    "tax_certificates": "Sensitive (the certificate holds PAN, salary and tax figures)",
    # UX-D-021 (D-78 (4)): an employee's voluntary PF percentage and payroll's decision.
    "employee_vpf_elections": "Sensitive (a salary deduction the person chose)",
    # UX-E-110 (D-78 (5)): HR's recovery from a leaver's settlement for a device not returned, with a note.
    "exit_asset_recoveries": "Sensitive (a deduction from the person's final pay, with HR's reason)",
    "payslip_settings": "Internal (what the payslip PDF shows; no personal data)",
    "tax_proof_files": "Personal (contents may be Sensitive)",
    "reimbursement_claim_files": "Personal (contents may be Sensitive)",
    "leave_request_files": "Personal (contents may be Sensitive: a medical certificate)",
})
KIND = {"p": "Primary key", "u": "Unique", "f": "Foreign key", "x": "Exclusion", "c": "Check"}
EXTRACTS = ("tables", "columns", "constraints", "indexes", "policies", "triggers", "grants", "functions")

HEADER = """# Data Dictionary

- **Schema version:** migration {version:05d}
- **Generated** from the PostgreSQL 19 catalog after applying `db/migrations`, by `db/scripts/generate-data-dictionary.sh`. Regenerate after every migration (`--check` fails when this file is stale); do not edit it by hand.
- **Data classes** follow [NON_FUNCTIONAL_REQUIREMENTS.md](../product/NON_FUNCTIONAL_REQUIREMENTS.md).
- **Contents:** {tables} tables in {groups} groups, with columns, constraints, indexes, row-level security policies, triggers and grants; then the {functions} functions of schema `app`.

## Conventions

| Rule | Applied as |
| --- | --- |
| Identifiers | `uuid` primary keys from `uuidv7()` (time-ordered; built into PostgreSQL 18 and later) |
| Tenancy | `tenant_id` on every tenant table, `UNIQUE (tenant_id, id)`, composite foreign keys, row-level security policy `tenant_isolation` (ADR-008) |
| Instants | `timestamptz`, columns end in `_at` or `_until` |
| Business dates | `date`, columns end in `_date`, or `effective_from` / `effective_to` |
| Money and hours | `numeric`; no floating-point columns (checked by `db/tests/01_schema_rules.sql`) |
| Statuses | `text` with a `CHECK` list, so values are visible and changed only by migration |
| Deletion | No blanket soft delete. Records that matter for history use a status; audit tables are append-only |
| Secrets | Only hashes of tokens and passwords; bank account numbers, PANs and TOTP secrets are application-encrypted `bytea` |
| Writes | Many tables are written only through `SECURITY DEFINER` functions of schema `app`, which check permission, branch scope and version; their grants below show what the application role may do directly |

## Approved values

| Column | Values | Decision |
| --- | --- | --- |
| `projects.status` | `active`, `on_hold`, `closed` | Owner, 2026-12-05 |
| `projects.billable` | Default `false` | Owner, 2026-12-05 |
| `project_assignments.billable` | Required, no default (no owner decision on a default) | BR-PRJ-001 |

## Values still to confirm

| Column | Current values | Status |
| --- | --- | --- |
| Default roles for `projects.billing.view` and `projects.billing.manage` | Finance viewer reads; org admin reads and sets | Approved 2026-12-06 (BR-PRJ-001) as defaults for a new organization; each organization can change them (RBAC-003) |
| `employees.status` | `probation`, `active`, `on_notice`, `exited` | From the design tabs (glossary); transitions are not approved rules |
| `employees.employee_code` format (approved `ATS-000001` style) | `^[A-Z][A-Z0-9]{{1,9}}-[0-9]{{6}}$` | Approved format (BR-HR-001). Legacy codes that do not match need the open BR-HR-001 decision |
| `organization_settings` minimums | Positive values only | Platform minimums to be set in Prompt 06 (BR-SEC-001) |
"""


def cell(text):
    """Text for a table cell: pipes escaped, line breaks folded to spaces."""
    return " ".join((text or "").split()).replace("|", "\\|")


def code(text):
    return "`" + cell(text) + "`" if text else ""


def load(extract_dir):
    data = {}
    for name in EXTRACTS:
        with open(f"{extract_dir}/{name}.json", encoding="utf-8") as fh:
            raw = fh.read().strip()
        data[name] = json.loads(raw) if raw else []
        if data[name] is None:
            data[name] = []
    with open(f"{extract_dir}/version.txt", encoding="utf-8") as fh:
        data["version"] = int(fh.read().strip())
    return data


def by_table(rows):
    grouped = collections.defaultdict(list)
    for row in rows:
        grouped[row["table"]].append(row)
    return grouped


def check_coverage(tables):
    grouped = [t for _g, names in GROUPS for t in names.split()]
    dupes = sorted({t for t in grouped if grouped.count(t) > 1})
    if dupes:
        sys.exit("tables listed twice in GROUPS: " + ", ".join(dupes))
    missing_db = sorted(set(grouped) - set(tables))
    if missing_db:
        sys.exit("tables listed in GROUPS but not in the database: " + ", ".join(missing_db))
    missing_group = sorted(set(tables) - set(grouped))
    if missing_group:
        sys.exit("tables missing from GROUPS: " + ", ".join(missing_group))
    unclassified = sorted(set(tables) - set(DATA_CLASS))
    if unclassified:
        sys.exit("tables missing from DATA_CLASS: " + ", ".join(unclassified))


def table_section(t, cols, cons, idx, pols, trigs, grants):
    out = [f"### `{t['name']}`", ""]
    if t.get("comment"):
        out += [" ".join(t["comment"].split()), ""]
    rls = "yes" + (", forced" if t.get("force_rls") else "") if t.get("rls") else "no (platform or pre-tenant table)"
    out += [f"- **Row-level security:** {rls}", f"- **Data class:** {DATA_CLASS[t['name']]}"]
    if grants:
        out.append("- **Grants:** " + "; ".join(f"`{g['grantee']}` {g['privileges']}" for g in grants))
    out.append("")
    described = any(c.get("comment") for c in cols)
    if described:
        out += ["| Column | Type | Null | Default | Description |", "| --- | --- | --- | --- | --- |"]
    else:
        out += ["| Column | Type | Null | Default |", "| --- | --- | --- | --- |"]
    for c in cols:
        row = f"| `{c['name']}` | `{cell(c['type'])}` | {'no' if c['not_null'] else 'yes'} | {code(c.get('default'))} |"
        if described:
            row += f" {cell(c.get('comment'))} |"
        out.append(row)
    if cons or idx:
        out += ["", "Constraints and indexes:", ""]
        out += [f"- {KIND[c['kind']]} `{c['name']}`: {code(c['definition'])}" for c in cons]
        out += [f"- Index `{i['name']}`: {code(i['definition'])}" for i in idx]
    if pols:
        out += ["", "Row-level security policies:", ""]
        for p in pols:
            parts = [f"{p['mode'].lower()}, {p['command']}, to {cell(p['roles'])}"]
            if p.get("using"):
                parts.append("using " + code(p["using"]))
            if p.get("with_check"):
                parts.append("with check " + code(p["with_check"]))
            out.append(f"- `{p['name']}` ({parts[0]})" + ("; " + "; ".join(parts[1:]) if parts[1:] else ""))
    if trigs:
        out += ["", "Triggers:", ""]
        out += [f"- `{g['name']}`: {code(g['definition'])}" for g in trigs]
    out.append("")
    return out


def build(data):
    tables = {t["name"]: t for t in data["tables"]}
    check_coverage(tables)
    cols, cons, idx = by_table(data["columns"]), by_table(data["constraints"]), by_table(data["indexes"])
    pols, trigs, grants = by_table(data["policies"]), by_table(data["triggers"]), by_table(data["grants"])
    funcs = data["functions"]
    out = [HEADER.format(version=data["version"], tables=len(tables), groups=len(GROUPS), functions=len(funcs))]
    for group, names in GROUPS:
        out += [f"## {group}", ""]
        for name in names.split():
            out += table_section(tables[name], cols[name], cons[name], idx[name], pols[name], trigs[name], grants[name])
    out += [
        "## Functions of schema `app`",
        "",
        "Definer functions run with their owner's rights and a fixed `search_path`; each checks the caller's permission itself.",
        "",
        "| Function | Returns | Security | Execute | Description |",
        "| --- | --- | --- | --- | --- |",
    ]
    for f in funcs:
        out.append(
            f"| `{f['name']}({cell(f['args'])})` | `{cell(f['returns'])}` | {'definer' if f['definer'] else 'invoker'} "
            f"| {cell(f.get('execute')) or 'owner only'} | {cell(f.get('comment'))} |"
        )
    out.append("")
    return "\n".join(out)


def main(extract_dir, output):
    text = build(load(extract_dir))
    with open(output, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    print(f"PASS data dictionary: written to {output}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
