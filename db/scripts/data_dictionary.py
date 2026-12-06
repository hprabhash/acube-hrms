"""Builds docs/database/DATA_DICTIONARY.md from catalog extracts.

Called by db/scripts/generate-data-dictionary.sh with the extract directory and
the output path. Every table must appear in GROUPS, so a new table cannot be
left out of the dictionary silently.
"""
import collections
import sys

GROUPS = [
    ("Platform", "tenants platform_users platform_sessions platform_audit_events organization_settings employee_id_sequences"),
    ("Organization", "branches departments designations holiday_calendars holidays"),
    ("Identity and access", "users password_credentials external_identities sessions mfa_totp_factors mfa_recovery_codes "
     "trusted_devices invitations password_reset_tokens oidc_sign_in_flows roles role_permissions user_roles user_role_branches"),
    ("People", "employees employee_positions employee_bank_accounts files employee_documents"),
    ("Approvals and projects", "approval_requests approval_steps clients projects project_assignments project_assignment_rates"),
    ("Notifications and audit", "notifications notification_deliveries audit_events"),
]
DATA_CLASS = {
    "employee_bank_accounts": "Sensitive", "project_assignment_rates": "Sensitive (business-confidential)", "password_credentials": "Sensitive", "mfa_totp_factors": "Sensitive",
    "mfa_recovery_codes": "Sensitive", "platform_users": "Sensitive",
    "employees": "Personal", "users": "Personal", "sessions": "Personal", "external_identities": "Personal",
    "invitations": "Personal", "audit_events": "Personal", "notifications": "Personal", "platform_sessions": "Personal",
    "platform_audit_events": "Personal", "trusted_devices": "Personal", "password_reset_tokens": "Personal",
    "employee_positions": "Personal",
    "files": "Personal (contents may be Sensitive)", "employee_documents": "Personal (contents may be Sensitive)",
}
KIND = {"u": "Unique", "f": "Foreign key", "x": "Exclusion", "c": "Check"}

HEADER = """# Data Dictionary

- **Date:** 2026-12-05
- **Status:** For review (Prompt 04)
- **Generated** from the PostgreSQL 19 catalog after applying `db/migrations`, by `db/scripts/generate-data-dictionary.sh`. Regenerate after every migration; do not edit the tables by hand.
- **Data classes** follow [NON_FUNCTIONAL_REQUIREMENTS.md](../product/NON_FUNCTIONAL_REQUIREMENTS.md).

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
| Secrets | Only hashes of tokens and passwords; bank account numbers and TOTP secrets are application-encrypted `bytea` |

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
| `employees.employee_code` format (approved `ATS-000001` style) | `^[A-Z][A-Z0-9]{1,9}-[0-9]{6}$` | Approved format (BR-HR-001). Legacy codes that do not match need the open BR-HR-001 decision |
| `organization_settings` minimums | Positive values only | Platform minimums to be set in Prompt 06 (BR-SEC-001) |
"""


def esc(text):
    return text.replace("|", "\\|")


def main(extract_dir, output):
    cols, meta = collections.OrderedDict(), {}
    with open(f"{extract_dir}/cols.tsv", encoding="utf-8") as fh:
        for line in fh:
            table, comment, rls, _num, name, typ, notnull, default = line.rstrip("\n").split("\t")
            meta[table] = (comment, rls == "t")
            cols.setdefault(table, []).append((name, typ, notnull == "t", default))
    cons = collections.defaultdict(list)
    with open(f"{extract_dir}/cons.tsv", encoding="utf-8") as fh:
        for line in fh:
            table, kind, definition = line.rstrip("\n").split("\t", 2)
            cons[table].append((kind, definition))
    idx = collections.defaultdict(list)
    with open(f"{extract_dir}/idx.tsv", encoding="utf-8") as fh:
        for line in fh:
            table, definition = line.rstrip("\n").split("\t", 1)
            if "_pkey" in definition:
                continue
            idx[table].append(definition.split(" USING ", 1)[1] if " USING " in definition else definition)

    out, done = [HEADER], set()
    for group, names in GROUPS:
        out += [f"## {group}", ""]
        for table in names.split():
            if table not in cols:
                sys.exit(f"table {table} is listed in GROUPS but not in the database")
            done.add(table)
            comment, rls = meta[table]
            out += [f"### `{table}`", ""]
            if comment:
                out += [comment, ""]
            out += [
                "- **Row-level security:** " + ("yes" if rls else "no (platform or pre-tenant table)"),
                "- **Data class:** " + DATA_CLASS.get(table, "Internal"),
                "",
                "| Column | Type | Null | Default |",
                "| --- | --- | --- | --- |",
            ]
            for name, typ, notnull, default in cols[table]:
                out.append(f"| `{name}` | `{typ}` | {'no' if notnull else 'yes'} | {('`' + esc(default) + '`') if default else ''} |")
            keyed = [c for c in cons[table] if c[0] in "ufx"]
            checks = [c for c in cons[table] if c[0] == "c"]
            if keyed or checks or idx[table]:
                out += ["", "Constraints and indexes:", ""]
                out += [f"- {KIND[k]}: `{esc(d)}`" for k, d in keyed]
                out += [f"- Check: `{esc(d)}`" for _k, d in checks]
                out += [f"- Index: `{esc(d)}`" for d in idx[table]]
            out.append("")
    missing = set(cols) - done
    if missing:
        sys.exit("tables missing from GROUPS: " + ", ".join(sorted(missing)))
    with open(output, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(out))
    print(f"PASS data dictionary: {len(done)} tables written to {output}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
