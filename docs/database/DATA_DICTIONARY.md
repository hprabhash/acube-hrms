# Data Dictionary

- **Schema version:** migration 00074
- **Generated** from the PostgreSQL 19 catalog after applying `db/migrations`, by `db/scripts/generate-data-dictionary.sh`. Regenerate after every migration (`--check` fails when this file is stale); do not edit it by hand.
- **Data classes** follow [NON_FUNCTIONAL_REQUIREMENTS.md](../product/NON_FUNCTIONAL_REQUIREMENTS.md).
- **Contents:** 135 tables in 17 groups, with columns, constraints, indexes, row-level security policies, triggers and grants; then the 431 functions of schema `app`.

## Conventions

| Rule            | Applied as                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Identifiers     | `uuid` primary keys from `uuidv7()` (time-ordered; built into PostgreSQL 18 and later)                                                                                                                 |
| Tenancy         | `tenant_id` on every tenant table, `UNIQUE (tenant_id, id)`, composite foreign keys, row-level security policy `tenant_isolation` (ADR-008)                                                            |
| Instants        | `timestamptz`, columns end in `_at` or `_until`                                                                                                                                                        |
| Business dates  | `date`, columns end in `_date`, or `effective_from` / `effective_to`                                                                                                                                   |
| Money and hours | `numeric`; no floating-point columns (checked by `db/tests/01_schema_rules.sql`)                                                                                                                       |
| Statuses        | `text` with a `CHECK` list, so values are visible and changed only by migration                                                                                                                        |
| Deletion        | No blanket soft delete. Records that matter for history use a status; audit tables are append-only                                                                                                     |
| Secrets         | Only hashes of tokens and passwords; bank account numbers, PANs and TOTP secrets are application-encrypted `bytea`                                                                                     |
| Writes          | Many tables are written only through `SECURITY DEFINER` functions of schema `app`, which check permission, branch scope and version; their grants below show what the application role may do directly |

## Approved values

| Column                         | Values                                                | Decision          |
| ------------------------------ | ----------------------------------------------------- | ----------------- |
| `projects.status`              | `active`, `on_hold`, `closed`                         | Owner, 2026-12-05 |
| `projects.billable`            | Default `false`                                       | Owner, 2026-12-05 |
| `project_assignments.billable` | Required, no default (no owner decision on a default) | BR-PRJ-001        |

## Values still to confirm

| Column                                                                  | Current values                                 | Status                                                                                                            |
| ----------------------------------------------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Default roles for `projects.billing.view` and `projects.billing.manage` | Finance viewer reads; org admin reads and sets | Approved 2026-12-06 (BR-PRJ-001) as defaults for a new organization; each organization can change them (RBAC-003) |
| `employees.status`                                                      | `probation`, `active`, `on_notice`, `exited`   | From the design tabs (glossary); transitions are not approved rules                                               |
| `employees.employee_code` format (approved `ATS-000001` style)          | `^[A-Z][A-Z0-9]{1,9}-[0-9]{6}$`                | Approved format (BR-HR-001). Legacy codes that do not match need the open BR-HR-001 decision                      |
| `organization_settings` minimums                                        | Positive values only                           | Platform minimums to be set in Prompt 06 (BR-SEC-001)                                                             |

## Platform

### `tenants`

Customer organizations. employee_id_prefix is unique across the platform (BR-AUTH-004).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                         | Type                       | Null | Default          |
| ------------------------------ | -------------------------- | ---- | ---------------- |
| `id`                           | `uuid`                     | no   | `uuidv7()`       |
| `name`                         | `text`                     | no   |                  |
| `legal_name`                   | `text`                     | yes  |                  |
| `slug`                         | `text`                     | no   |                  |
| `employee_id_prefix`           | `text`                     | no   |                  |
| `status`                       | `text`                     | no   | `'active'::text` |
| `timezone`                     | `text`                     | no   |                  |
| `suspended_at`                 | `timestamp with time zone` | yes  |                  |
| `created_at`                   | `timestamp with time zone` | no   | `now()`          |
| `updated_at`                   | `timestamp with time zone` | no   | `now()`          |
| `first_admin_user_id`          | `uuid`                     | yes  |                  |
| `first_admin_email`            | `text`                     | yes  |                  |
| `first_admin_last_reissued_at` | `timestamp with time zone` | yes  |                  |

Constraints and indexes:

- Primary key `tenants_pkey`: `PRIMARY KEY (id)`
- Unique `tenants_employee_id_prefix_key`: `UNIQUE (employee_id_prefix)`
- Unique `tenants_slug_key`: `UNIQUE (slug)`
- Foreign key `tenants_first_admin_fk`: `FOREIGN KEY (id, first_admin_user_id) REFERENCES users(tenant_id, id)`
- Check `tenants_check`: `CHECK (((status = 'suspended'::text) = (suspended_at IS NOT NULL)))`
- Check `tenants_employee_id_prefix_check`: `CHECK ((employee_id_prefix ~ '^[A-Z][A-Z0-9]{1,9}$'::text))`
- Check `tenants_first_admin_email_check`: `CHECK (((first_admin_email ~~ '%_@_%'::text) AND (length(first_admin_email) <= 320)))`
- Check `tenants_first_admin_pair`: `CHECK (((first_admin_user_id IS NULL) = (first_admin_email IS NULL)))`
- Check `tenants_legal_name_check`: `CHECK (((length(btrim(legal_name)) >= 1) AND (length(btrim(legal_name)) <= 300)))`
- Check `tenants_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Check `tenants_slug_check`: `CHECK (((slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (length(slug) <= 63)))`
- Check `tenants_status_check`: `CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text])))`
- Check `tenants_timezone_check`: `CHECK (((length(timezone) >= 1) AND (length(timezone) <= 64)))`

Row-level security policies:

- `tenant_self` (permissive, SELECT, to acube_app); using `(id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `tenants_approval_settings`: `AFTER INSERT ON public.tenants FOR EACH ROW EXECUTE FUNCTION app.add_approval_settings()`
- `tenants_attendance_defaults`: `AFTER INSERT ON public.tenants FOR EACH ROW EXECUTE FUNCTION app.add_attendance_defaults()`
- `tenants_leave_policy_settings`: `AFTER INSERT ON public.tenants FOR EACH ROW EXECUTE FUNCTION app.add_leave_policy_settings()`
- `tenants_leave_settings`: `AFTER INSERT ON public.tenants FOR EACH ROW EXECUTE FUNCTION app.add_leave_settings()`
- `tenants_updated_at`: `BEFORE UPDATE ON public.tenants FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `platform_users`

Platform administrators. Separate from tenant users (X-14).

- **Row-level security:** no (platform or pre-tenant table)
- **Data class:** Sensitive
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                      | Type                       | Null | Default          | Description                                                                                               |
| --------------------------- | -------------------------- | ---- | ---------------- | --------------------------------------------------------------------------------------------------------- |
| `id`                        | `uuid`                     | no   | `uuidv7()`       |                                                                                                           |
| `email`                     | `text`                     | no   |                  |                                                                                                           |
| `display_name`              | `text`                     | no   |                  |                                                                                                           |
| `password_hash`             | `text`                     | yes  |                  |                                                                                                           |
| `totp_secret_ciphertext`    | `bytea`                    | yes  |                  |                                                                                                           |
| `status`                    | `text`                     | no   | `'active'::text` |                                                                                                           |
| `created_at`                | `timestamp with time zone` | no   | `now()`          |                                                                                                           |
| `updated_at`                | `timestamp with time zone` | no   | `now()`          |                                                                                                           |
| `failed_attempts`           | `integer`                  | no   | `0`              |                                                                                                           |
| `first_failed_at`           | `timestamp with time zone` | yes  |                  |                                                                                                           |
| `locked_until`              | `timestamp with time zone` | yes  |                  |                                                                                                           |
| `totp_confirmed_at`         | `timestamp with time zone` | yes  |                  |                                                                                                           |
| `otp_failed_attempts`       | `integer`                  | no   | `0`              |                                                                                                           |
| `otp_locked_until`          | `timestamp with time zone` | yes  |                  |                                                                                                           |
| `last_totp_step`            | `bigint`                   | yes  |                  |                                                                                                           |
| `enrolment_token_hash`      | `bytea`                    | yes  |                  |                                                                                                           |
| `totp_enrolment_session_id` | `uuid`                     | yes  |                  | The platform session that started the pending authenticator enrolment (E10, r5 C.4); only it may confirm. |

Constraints and indexes:

- Primary key `platform_users_pkey`: `PRIMARY KEY (id)`
- Unique `platform_users_enrolment_token_hash_key`: `UNIQUE (enrolment_token_hash)`
- Foreign key `platform_users_totp_enrolment_session_id_fkey`: `FOREIGN KEY (totp_enrolment_session_id) REFERENCES platform_sessions(id) ON DELETE SET NULL`
- Check `platform_users_display_name_check`: `CHECK (((length(btrim(display_name)) >= 1) AND (length(btrim(display_name)) <= 200)))`
- Check `platform_users_email_check`: `CHECK (((email ~~ '%_@_%'::text) AND (length(email) <= 320)))`
- Check `platform_users_failed_attempts_check`: `CHECK ((failed_attempts >= 0))`
- Check `platform_users_otp_failed_attempts_check`: `CHECK ((otp_failed_attempts >= 0))`
- Check `platform_users_password_format`: `CHECK (((password_hash IS NULL) OR (password_hash ~~ '$argon2id$%'::text)))`
- Check `platform_users_status_check`: `CHECK ((status = ANY (ARRAY['active'::text, 'disabled'::text])))`
- Index `platform_users_email_key`: `btree (lower(email))`

Triggers:

- `platform_users_updated_at`: `BEFORE UPDATE ON public.platform_users FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `platform_sessions`

- **Row-level security:** no (platform or pre-tenant table)
- **Data class:** Personal
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default    |
| --------------------- | -------------------------- | ---- | ---------- |
| `id`                  | `uuid`                     | no   | `uuidv7()` |
| `platform_user_id`    | `uuid`                     | no   |            |
| `token_hash`          | `bytea`                    | no   |            |
| `created_at`          | `timestamp with time zone` | no   | `now()`    |
| `last_seen_at`        | `timestamp with time zone` | no   | `now()`    |
| `idle_expires_at`     | `timestamp with time zone` | no   |            |
| `absolute_expires_at` | `timestamp with time zone` | no   |            |
| `mfa_verified_at`     | `timestamp with time zone` | yes  |            |
| `revoked_at`          | `timestamp with time zone` | yes  |            |
| `ip`                  | `inet`                     | yes  |            |
| `user_agent`          | `text`                     | yes  |            |

Constraints and indexes:

- Primary key `platform_sessions_pkey`: `PRIMARY KEY (id)`
- Unique `platform_sessions_token_hash_key`: `UNIQUE (token_hash)`
- Foreign key `platform_sessions_platform_user_id_fkey`: `FOREIGN KEY (platform_user_id) REFERENCES platform_users(id) ON DELETE CASCADE`
- Check `platform_sessions_user_agent_check`: `CHECK ((length(user_agent) <= 512))`
- Index `platform_sessions_user_idx`: `btree (platform_user_id)`

### `platform_recovery_codes`

- **Row-level security:** no (platform or pre-tenant table)
- **Data class:** Sensitive
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column             | Type                       | Null | Default    |
| ------------------ | -------------------------- | ---- | ---------- |
| `id`               | `uuid`                     | no   | `uuidv7()` |
| `platform_user_id` | `uuid`                     | no   |            |
| `code_hash`        | `bytea`                    | no   |            |
| `used_at`          | `timestamp with time zone` | yes  |            |
| `created_at`       | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `platform_recovery_codes_pkey`: `PRIMARY KEY (id)`
- Unique `platform_recovery_codes_platform_user_id_code_hash_key`: `UNIQUE (platform_user_id, code_hash)`
- Foreign key `platform_recovery_codes_platform_user_id_fkey`: `FOREIGN KEY (platform_user_id) REFERENCES platform_users(id) ON DELETE CASCADE`

Triggers:

- `guard_recovery_code`: `BEFORE UPDATE ON public.platform_recovery_codes FOR EACH ROW EXECUTE FUNCTION app.guard_recovery_code()`

### `platform_audit_events`

- **Row-level security:** no (platform or pre-tenant table)
- **Data class:** Personal
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column             | Type                       | Null | Default       |
| ------------------ | -------------------------- | ---- | ------------- |
| `id`               | `uuid`                     | no   | `uuidv7()`    |
| `occurred_at`      | `timestamp with time zone` | no   | `now()`       |
| `platform_user_id` | `uuid`                     | yes  |               |
| `action`           | `text`                     | no   |               |
| `target_tenant_id` | `uuid`                     | yes  |               |
| `request_id`       | `text`                     | yes  |               |
| `ip`               | `inet`                     | yes  |               |
| `details`          | `jsonb`                    | no   | `'{}'::jsonb` |

Constraints and indexes:

- Primary key `platform_audit_events_pkey`: `PRIMARY KEY (id)`
- Foreign key `platform_audit_events_platform_user_id_fkey`: `FOREIGN KEY (platform_user_id) REFERENCES platform_users(id)`
- Foreign key `platform_audit_events_target_tenant_id_fkey`: `FOREIGN KEY (target_tenant_id) REFERENCES tenants(id)`
- Check `platform_audit_events_action_check`: `CHECK ((action ~ '^[a-z_]+(\.[a-z_]+)+$'::text))`
- Check `platform_audit_events_request_id_check`: `CHECK ((length(request_id) <= 100))`
- Index `platform_audit_events_tenant_idx`: `btree (target_tenant_id, occurred_at DESC)`
- Index `platform_audit_events_time_idx`: `btree (occurred_at DESC)`

Triggers:

- `platform_audit_events_append_only`: `BEFORE DELETE OR UPDATE ON public.platform_audit_events FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `platform_audit_events_no_truncate`: `BEFORE TRUNCATE ON public.platform_audit_events FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `organization_settings`

Per-organization security settings; defaults approved under BR-SEC-001.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` SELECT, UPDATE; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                            | Type                       | Null | Default | Description                                                                                                                                                                                      |
| --------------------------------- | -------------------------- | ---- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tenant_id`                       | `uuid`                     | no   |         |                                                                                                                                                                                                  |
| `password_min_length`             | `integer`                  | no   | `12`    |                                                                                                                                                                                                  |
| `lockout_threshold`               | `integer`                  | no   | `5`     |                                                                                                                                                                                                  |
| `lockout_window_minutes`          | `integer`                  | no   | `15`    |                                                                                                                                                                                                  |
| `lockout_duration_minutes`        | `integer`                  | no   | `15`    |                                                                                                                                                                                                  |
| `otp_max_attempts`                | `integer`                  | no   | `3`     |                                                                                                                                                                                                  |
| `otp_lock_minutes`                | `integer`                  | no   | `15`    |                                                                                                                                                                                                  |
| `idle_timeout_privileged_minutes` | `integer`                  | no   | `30`    |                                                                                                                                                                                                  |
| `idle_timeout_minutes`            | `integer`                  | no   | `480`   |                                                                                                                                                                                                  |
| `absolute_session_hours`          | `integer`                  | no   | `12`    |                                                                                                                                                                                                  |
| `keep_signed_in_days`             | `integer`                  | no   | `30`    |                                                                                                                                                                                                  |
| `trusted_device_days`             | `integer`                  | no   | `30`    |                                                                                                                                                                                                  |
| `updated_at`                      | `timestamp with time zone` | no   | `now()` |                                                                                                                                                                                                  |
| `google_sign_in_allowed`          | `boolean`                  | no   | `true`  | Whether the company's people may sign in, accept an invitation and link an account with Google (IMP-148; default on, a recorded default). Google never grants access by email domain (AUTH-003). |

Constraints and indexes:

- Primary key `organization_settings_pkey`: `PRIMARY KEY (tenant_id)`
- Foreign key `organization_settings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `organization_settings_absolute_session_hours_check`: `CHECK ((absolute_session_hours > 0))`
- Check `organization_settings_d6_absolute`: `CHECK (((absolute_session_hours >= 1) AND (absolute_session_hours <= 12)))`
- Check `organization_settings_d6_idle`: `CHECK (((idle_timeout_minutes >= 1) AND (idle_timeout_minutes <= 480)))`
- Check `organization_settings_d6_idle_privileged`: `CHECK (((idle_timeout_privileged_minutes >= 1) AND (idle_timeout_privileged_minutes <= 30)))`
- Check `organization_settings_d6_keep_signed_in`: `CHECK (((keep_signed_in_days >= 0) AND (keep_signed_in_days <= 30)))`
- Check `organization_settings_d6_lockout_duration`: `CHECK ((lockout_duration_minutes >= 15))`
- Check `organization_settings_d6_lockout_threshold`: `CHECK (((lockout_threshold >= 1) AND (lockout_threshold <= 5)))`
- Check `organization_settings_d6_lockout_window`: `CHECK ((lockout_window_minutes >= 15))`
- Check `organization_settings_d6_otp_attempts`: `CHECK (((otp_max_attempts >= 1) AND (otp_max_attempts <= 3)))`
- Check `organization_settings_d6_otp_lock`: `CHECK ((otp_lock_minutes >= 15))`
- Check `organization_settings_d6_trusted_device`: `CHECK (((trusted_device_days >= 0) AND (trusted_device_days <= 30)))`
- Check `organization_settings_idle_timeout_minutes_check`: `CHECK ((idle_timeout_minutes > 0))`
- Check `organization_settings_idle_timeout_privileged_minutes_check`: `CHECK ((idle_timeout_privileged_minutes > 0))`
- Check `organization_settings_keep_signed_in_days_check`: `CHECK ((keep_signed_in_days >= 0))`
- Check `organization_settings_lockout_duration_minutes_check`: `CHECK ((lockout_duration_minutes > 0))`
- Check `organization_settings_lockout_threshold_check`: `CHECK ((lockout_threshold > 0))`
- Check `organization_settings_lockout_window_minutes_check`: `CHECK ((lockout_window_minutes > 0))`
- Check `organization_settings_otp_lock_minutes_check`: `CHECK ((otp_lock_minutes > 0))`
- Check `organization_settings_otp_max_attempts_check`: `CHECK ((otp_max_attempts > 0))`
- Check `organization_settings_password_min_length_check`: `CHECK (((password_min_length >= 12) AND (password_min_length <= 128)))`
- Check `organization_settings_trusted_device_days_check`: `CHECK ((trusted_device_days >= 0))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `write_permission_update` (restrictive, UPDATE, to acube_app); using `( SELECT app.current_user_has_permission('organization.settings.manage'::text) AS current_user_has_permission)`; with check `( SELECT app.current_user_has_permission('organization.settings.manage'::text) AS current_user_has_permission)`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.organization_settings FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('organization')`
- `organization_settings_updated_at`: `BEFORE UPDATE ON public.organization_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.organization_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('organization')`

### `employee_id_sequences`

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column       | Type      | Null | Default |
| ------------ | --------- | ---- | ------- |
| `tenant_id`  | `uuid`    | no   |         |
| `next_value` | `integer` | no   | `1`     |

Constraints and indexes:

- Primary key `employee_id_sequences_pkey`: `PRIMARY KEY (tenant_id)`
- Foreign key `employee_id_sequences_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `employee_id_sequences_next_value_check`: `CHECK (((next_value >= 1) AND (next_value <= 1000000)))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `company_suspension_requests`

Exceptional containment requests to the platform (design 11.17). No application role reads it: there is no tenant listing, and the target never sees a request. Written only by owner functions.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                     | Type                       | Null | Default        |
| -------------------------- | -------------------------- | ---- | -------------- |
| `id`                       | `uuid`                     | no   | `uuidv7()`     |
| `tenant_id`                | `uuid`                     | no   |                |
| `requested_by`             | `uuid`                     | no   |                |
| `target_user_id`           | `uuid`                     | no   |                |
| `reason_code`              | `text`                     | no   |                |
| `status`                   | `text`                     | no   | `'open'::text` |
| `created_at`               | `timestamp with time zone` | no   | `now()`        |
| `decided_at`               | `timestamp with time zone` | yes  |                |
| `decided_by_platform_user` | `uuid`                     | yes  |                |

Constraints and indexes:

- Primary key `company_suspension_requests_pkey`: `PRIMARY KEY (id)`
- Unique `company_suspension_requests_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `company_suspension_requests_decided_by_platform_user_fkey`: `FOREIGN KEY (decided_by_platform_user) REFERENCES platform_users(id)`
- Foreign key `company_suspension_requests_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `company_suspension_requests_tenant_id_requested_by_fkey`: `FOREIGN KEY (tenant_id, requested_by) REFERENCES users(tenant_id, id)`
- Foreign key `company_suspension_requests_tenant_id_target_user_id_fkey`: `FOREIGN KEY (tenant_id, target_user_id) REFERENCES users(tenant_id, id)`
- Check `company_suspension_requests_check`: `CHECK (((status = 'open'::text) = (decided_at IS NULL)))`
- Check `company_suspension_requests_check1`: `CHECK (((status <> 'actioned'::text) OR (decided_by_platform_user IS NOT NULL)))`
- Check `company_suspension_requests_check2`: `CHECK (((status <> ALL (ARRAY['open'::text, 'cancelled'::text])) OR (decided_by_platform_user IS NULL)))`
- Check `company_suspension_requests_reason_code_check`: `CHECK ((reason_code = ANY (ARRAY['hostile_or_compromised_account'::text, 'other'::text])))`
- Check `company_suspension_requests_status_check`: `CHECK ((status = ANY (ARRAY['open'::text, 'actioned'::text, 'dismissed'::text, 'cancelled'::text])))`
- Index `company_suspension_requests_one_open`: `btree (tenant_id) WHERE (status = 'open'::text)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `company_suspension_requests_guard`: `BEFORE DELETE OR UPDATE ON public.company_suspension_requests FOR EACH ROW EXECUTE FUNCTION app.guard_company_suspension_request()`

### `policy_setting_versions`

Each version of a company's policy settings area (IMP-152): the values, from when they apply (null: from the start), the source and who changed them. Append-only, written by app.record_policy_setting_version.

- **Row-level security:** yes
- **Data class:** Internal (the changer's user ID is Personal)
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column           | Type                       | Null | Default    |
| ---------------- | -------------------------- | ---- | ---------- |
| `id`             | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`      | `uuid`                     | no   |            |
| `area`           | `text`                     | no   |            |
| `version`        | `integer`                  | no   |            |
| `value`          | `jsonb`                    | no   |            |
| `effective_from` | `date`                     | yes  |            |
| `source`         | `text`                     | no   |            |
| `changed_by`     | `uuid`                     | yes  |            |
| `changed_at`     | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `policy_setting_versions_pkey`: `PRIMARY KEY (id)`
- Unique `policy_setting_versions_tenant_id_area_version_key`: `UNIQUE (tenant_id, area, version)`
- Unique `policy_setting_versions_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `policy_setting_versions_area_fkey`: `FOREIGN KEY (area) REFERENCES app.policy_setting_areas(key)`
- Foreign key `policy_setting_versions_tenant_id_changed_by_fkey`: `FOREIGN KEY (tenant_id, changed_by) REFERENCES users(tenant_id, id)`
- Foreign key `policy_setting_versions_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `policy_setting_versions_source_check`: `CHECK (((length(btrim(source)) >= 1) AND (length(btrim(source)) <= 300)))`
- Check `policy_setting_versions_value_check`: `CHECK ((jsonb_typeof(value) = 'object'::text))`
- Check `policy_setting_versions_version_check`: `CHECK ((version >= 1))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `policy_setting_versions_append_only`: `BEFORE DELETE OR UPDATE ON public.policy_setting_versions FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `policy_setting_versions_no_truncate`: `BEFORE TRUNCATE ON public.policy_setting_versions FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `policy_setting_locks`

An org admin's lock on a policy settings area, with the reason, and its unlock with a reason (IMP-152). One open lock per area; never deleted.

- **Row-level security:** yes
- **Data class:** Internal (who locked or unlocked, and the reason, are Personal)
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column          | Type                       | Null | Default    |
| --------------- | -------------------------- | ---- | ---------- |
| `id`            | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`     | `uuid`                     | no   |            |
| `area`          | `text`                     | no   |            |
| `reason`        | `text`                     | no   |            |
| `locked_by`     | `uuid`                     | no   |            |
| `locked_at`     | `timestamp with time zone` | no   | `now()`    |
| `unlocked_by`   | `uuid`                     | yes  |            |
| `unlocked_at`   | `timestamp with time zone` | yes  |            |
| `unlock_reason` | `text`                     | yes  |            |

Constraints and indexes:

- Primary key `policy_setting_locks_pkey`: `PRIMARY KEY (id)`
- Unique `policy_setting_locks_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `policy_setting_locks_area_fkey`: `FOREIGN KEY (area) REFERENCES app.policy_setting_areas(key)`
- Foreign key `policy_setting_locks_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `policy_setting_locks_tenant_id_locked_by_fkey`: `FOREIGN KEY (tenant_id, locked_by) REFERENCES users(tenant_id, id)`
- Foreign key `policy_setting_locks_tenant_id_unlocked_by_fkey`: `FOREIGN KEY (tenant_id, unlocked_by) REFERENCES users(tenant_id, id)`
- Check `policy_setting_locks_check`: `CHECK ((((unlocked_at IS NULL) = (unlocked_by IS NULL)) AND ((unlocked_at IS NULL) = (unlock_reason IS NULL))))`
- Check `policy_setting_locks_reason_check`: `CHECK (((length(btrim(reason)) >= 3) AND (length(btrim(reason)) <= 500)))`
- Check `policy_setting_locks_unlock_reason_check`: `CHECK (((length(btrim(unlock_reason)) >= 3) AND (length(btrim(unlock_reason)) <= 500)))`
- Index `policy_setting_locks_one_open`: `btree (tenant_id, area) WHERE (unlocked_at IS NULL)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `policy_setting_locks_close_once`: `BEFORE UPDATE ON public.policy_setting_locks FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_row_guard()`
- `policy_setting_locks_no_delete`: `BEFORE DELETE ON public.policy_setting_locks FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `policy_setting_locks_no_truncate`: `BEFORE TRUNCATE ON public.policy_setting_locks FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

## Organization

### `branches`

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column             | Type                       | Null | Default                                                                                                                                                                                                                   | Description                                                                                                                                                                                 |
| ------------------ | -------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`               | `uuid`                     | no   | `uuidv7()`                                                                                                                                                                                                                |                                                                                                                                                                                             |
| `tenant_id`        | `uuid`                     | no   |                                                                                                                                                                                                                           |                                                                                                                                                                                             |
| `code`             | `text`                     | no   |                                                                                                                                                                                                                           |                                                                                                                                                                                             |
| `name`             | `text`                     | no   |                                                                                                                                                                                                                           |                                                                                                                                                                                             |
| `city`             | `text`                     | yes  |                                                                                                                                                                                                                           |                                                                                                                                                                                             |
| `state`            | `text`                     | yes  |                                                                                                                                                                                                                           |                                                                                                                                                                                             |
| `status`           | `text`                     | no   | `'active'::text`                                                                                                                                                                                                          |                                                                                                                                                                                             |
| `created_at`       | `timestamp with time zone` | no   | `now()`                                                                                                                                                                                                                   |                                                                                                                                                                                             |
| `updated_at`       | `timestamp with time zone` | no   | `now()`                                                                                                                                                                                                                   |                                                                                                                                                                                             |
| `state_code`       | `text`                     | yes  | `CASE lower(btrim(state)) WHEN 'tamil nadu'::text THEN 'IN-TN'::text WHEN 'karnataka'::text THEN 'IN-KA'::text WHEN 'maharashtra'::text THEN 'IN-MH'::text WHEN 'telangana'::text THEN 'IN-TG'::text ELSE NULL::text END` | The ISO 3166-2 code of the branch's state (IMP-146), derived from its state for the four states with settings (IN-TN, IN-KA, IN-MH, IN-TG); null uses the company values ("State not set"). |
| `default_shift_id` | `uuid`                     | yes  |                                                                                                                                                                                                                           | The shift of the branch's people who have no assignment of their own (IMP-146); set through app.app_set_branch_shift.                                                                       |

Constraints and indexes:

- Primary key `branches_pkey`: `PRIMARY KEY (id)`
- Unique `branches_tenant_id_code_key`: `UNIQUE (tenant_id, code)`
- Unique `branches_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `branches_default_shift_fkey`: `FOREIGN KEY (tenant_id, default_shift_id) REFERENCES shifts(tenant_id, id)`
- Foreign key `branches_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `branches_city_check`: `CHECK ((length(city) <= 100))`
- Check `branches_code_check`: `CHECK ((code ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'::text))`
- Check `branches_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Check `branches_state_check`: `CHECK ((length(state) <= 100))`
- Check `branches_status_check`: `CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `branches_shift_guard`: `BEFORE UPDATE ON public.branches FOR EACH ROW EXECUTE FUNCTION app.branch_shift_guard()`
- `branches_updated_at`: `BEFORE UPDATE ON public.branches FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `departments`

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT, SELECT, UPDATE; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                 | Type                       | Null | Default          |
| ---------------------- | -------------------------- | ---- | ---------------- |
| `id`                   | `uuid`                     | no   | `uuidv7()`       |
| `tenant_id`            | `uuid`                     | no   |                  |
| `name`                 | `text`                     | no   |                  |
| `parent_department_id` | `uuid`                     | yes  |                  |
| `status`               | `text`                     | no   | `'active'::text` |
| `created_at`           | `timestamp with time zone` | no   | `now()`          |
| `updated_at`           | `timestamp with time zone` | no   | `now()`          |

Constraints and indexes:

- Primary key `departments_pkey`: `PRIMARY KEY (id)`
- Unique `departments_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `departments_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `departments_tenant_id_parent_department_id_fkey`: `FOREIGN KEY (tenant_id, parent_department_id) REFERENCES departments(tenant_id, id)`
- Check `departments_check`: `CHECK ((parent_department_id IS DISTINCT FROM id))`
- Check `departments_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Check `departments_status_check`: `CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))`
- Index `departments_name_key`: `btree (tenant_id, lower(name))`
- Index `departments_parent_idx`: `btree (tenant_id, parent_department_id)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `write_permission_insert` (restrictive, INSERT, to acube_app); with check `( SELECT app.current_user_has_permission('organization.structure.manage'::text) AS current_user_has_permission)`
- `write_permission_update` (restrictive, UPDATE, to acube_app); using `( SELECT app.current_user_has_permission('organization.structure.manage'::text) AS current_user_has_permission)`; with check `( SELECT app.current_user_has_permission('organization.structure.manage'::text) AS current_user_has_permission)`

Triggers:

- `departments_updated_at`: `BEFORE UPDATE ON public.departments FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `designations`

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT, SELECT, UPDATE; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column       | Type                       | Null | Default          | Description                                                                                                                 |
| ------------ | -------------------------- | ---- | ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `id`         | `uuid`                     | no   | `uuidv7()`       |                                                                                                                             |
| `tenant_id`  | `uuid`                     | no   |                  |                                                                                                                             |
| `name`       | `text`                     | no   |                  |                                                                                                                             |
| `status`     | `text`                     | no   | `'active'::text` |                                                                                                                             |
| `created_at` | `timestamp with time zone` | no   | `now()`          |                                                                                                                             |
| `updated_at` | `timestamp with time zone` | no   | `now()`          |                                                                                                                             |
| `grade_id`   | `uuid`                     | yes  |                  | The designation's grade (IMP-144, one per designation), of the same company; changed by all-branch structure managers only. |

Constraints and indexes:

- Primary key `designations_pkey`: `PRIMARY KEY (id)`
- Unique `designations_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `designations_grade_fkey`: `FOREIGN KEY (tenant_id, grade_id) REFERENCES grades(tenant_id, id)`
- Foreign key `designations_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `designations_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Check `designations_status_check`: `CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))`
- Index `designations_grade_idx`: `btree (tenant_id, grade_id) WHERE (grade_id IS NOT NULL)`
- Index `designations_name_key`: `btree (tenant_id, lower(name))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `write_permission_insert` (restrictive, INSERT, to acube_app); with check `( SELECT app.current_user_has_permission('organization.structure.manage'::text) AS current_user_has_permission)`
- `write_permission_update` (restrictive, UPDATE, to acube_app); using `( SELECT app.current_user_has_permission('organization.structure.manage'::text) AS current_user_has_permission)`; with check `( SELECT app.current_user_has_permission('organization.structure.manage'::text) AS current_user_has_permission)`

Triggers:

- `designations_grade_guard`: `BEFORE INSERT OR UPDATE ON public.designations FOR EACH ROW EXECUTE FUNCTION app.designation_grade_guard()`
- `designations_updated_at`: `BEFORE UPDATE ON public.designations FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `holiday_calendars`

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT, SELECT, UPDATE; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column         | Type                       | Null | Default         |
| -------------- | -------------------------- | ---- | --------------- |
| `id`           | `uuid`                     | no   | `uuidv7()`      |
| `tenant_id`    | `uuid`                     | no   |                 |
| `branch_id`    | `uuid`                     | yes  |                 |
| `year`         | `integer`                  | no   |                 |
| `status`       | `text`                     | no   | `'draft'::text` |
| `published_at` | `timestamp with time zone` | yes  |                 |
| `created_at`   | `timestamp with time zone` | no   | `now()`         |
| `updated_at`   | `timestamp with time zone` | no   | `now()`         |

Constraints and indexes:

- Primary key `holiday_calendars_pkey`: `PRIMARY KEY (id)`
- Unique `holiday_calendars_tenant_id_branch_id_year_key`: `UNIQUE NULLS NOT DISTINCT (tenant_id, branch_id, year)`
- Unique `holiday_calendars_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `holiday_calendars_tenant_id_branch_id_fkey`: `FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)`
- Foreign key `holiday_calendars_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `holiday_calendars_check`: `CHECK (((status = 'published'::text) = (published_at IS NOT NULL)))`
- Check `holiday_calendars_status_check`: `CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])))`
- Check `holiday_calendars_year_check`: `CHECK (((year >= 2000) AND (year <= 2100)))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `write_permission_insert` (restrictive, INSERT, to acube_app); with check `( SELECT app.current_user_has_permission('holidays.calendar.manage'::text) AS current_user_has_permission)`
- `write_permission_update` (restrictive, UPDATE, to acube_app); using `( SELECT app.current_user_has_permission('holidays.calendar.manage'::text) AS current_user_has_permission)`; with check `( SELECT app.current_user_has_permission('holidays.calendar.manage'::text) AS current_user_has_permission)`

Triggers:

- `holiday_calendars_updated_at`: `BEFORE UPDATE ON public.holiday_calendars FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `holidays`

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` DELETE, INSERT, SELECT, UPDATE; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default    |
| --------------------- | -------------------------- | ---- | ---------- |
| `id`                  | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`           | `uuid`                     | no   |            |
| `holiday_calendar_id` | `uuid`                     | no   |            |
| `holiday_date`        | `date`                     | no   |            |
| `name`                | `text`                     | no   |            |
| `created_at`          | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `holidays_pkey`: `PRIMARY KEY (id)`
- Unique `holidays_holiday_calendar_id_holiday_date_key`: `UNIQUE (holiday_calendar_id, holiday_date)`
- Unique `holidays_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `holidays_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `holidays_tenant_id_holiday_calendar_id_fkey`: `FOREIGN KEY (tenant_id, holiday_calendar_id) REFERENCES holiday_calendars(tenant_id, id) ON DELETE CASCADE`
- Check `holidays_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Index `holidays_tenant_date_idx`: `btree (tenant_id, holiday_date)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `write_permission_delete` (restrictive, DELETE, to acube_app); using `( SELECT app.current_user_has_permission('holidays.calendar.manage'::text) AS current_user_has_permission)`
- `write_permission_draft_delete` (restrictive, DELETE, to acube_app); using `(EXISTS ( SELECT 1 FROM holiday_calendars c WHERE ((c.id = holidays.holiday_calendar_id) AND (c.status = 'draft'::text))))`
- `write_permission_draft_insert` (restrictive, INSERT, to acube_app); with check `(EXISTS ( SELECT 1 FROM holiday_calendars c WHERE ((c.id = holidays.holiday_calendar_id) AND (c.status = 'draft'::text))))`
- `write_permission_draft_update` (restrictive, UPDATE, to acube_app); using `(EXISTS ( SELECT 1 FROM holiday_calendars c WHERE ((c.id = holidays.holiday_calendar_id) AND (c.status = 'draft'::text))))`; with check `(EXISTS ( SELECT 1 FROM holiday_calendars c WHERE ((c.id = holidays.holiday_calendar_id) AND (c.status = 'draft'::text))))`
- `write_permission_insert` (restrictive, INSERT, to acube_app); with check `( SELECT app.current_user_has_permission('holidays.calendar.manage'::text) AS current_user_has_permission)`
- `write_permission_update` (restrictive, UPDATE, to acube_app); using `( SELECT app.current_user_has_permission('holidays.calendar.manage'::text) AS current_user_has_permission)`; with check `( SELECT app.current_user_has_permission('holidays.calendar.manage'::text) AS current_user_has_permission)`

### `master_values`

A company's values of an editable master list (IMP-144, ORG-006). Records reference the ID, never the label; hidden (inactive), never deleted.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (active, id, label, list_key, sort_order, tenant_id), UPDATE (active, label, sort_order); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default    | Description                                                                                               |
| -------------------- | -------------------------- | ---- | ---------- | --------------------------------------------------------------------------------------------------------- |
| `id`                 | `uuid`                     | no   | `uuidv7()` |                                                                                                           |
| `tenant_id`          | `uuid`                     | no   |            |                                                                                                           |
| `list_key`           | `text`                     | no   |            | The list (app.master_lists), an editable one; never changes.                                              |
| `label`              | `text`                     | no   |            | The current label: trimmed, 1 to 80 characters, unique in the list ignoring case, hidden values included. |
| `active`             | `boolean`                  | no   | `true`     | False when hidden: kept on existing records, not offered for new ones.                                    |
| `sort_order`         | `integer`                  | no   | `0`        | The order in the list; a new value goes last.                                                             |
| `created_by_user_id` | `uuid`                     | yes  |            | Who added it (stamped by the database).                                                                   |
| `updated_by_user_id` | `uuid`                     | yes  |            | Who changed it last (stamped by the database).                                                            |
| `created_at`         | `timestamp with time zone` | no   | `now()`    |                                                                                                           |
| `updated_at`         | `timestamp with time zone` | no   | `now()`    |                                                                                                           |

Constraints and indexes:

- Primary key `master_values_pkey`: `PRIMARY KEY (id)`
- Unique `master_values_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `master_values_list_key_fkey`: `FOREIGN KEY (list_key) REFERENCES app.master_lists(list_key)`
- Foreign key `master_values_tenant_id_created_by_user_id_fkey`: `FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `master_values_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `master_values_tenant_id_updated_by_user_id_fkey`: `FOREIGN KEY (tenant_id, updated_by_user_id) REFERENCES users(tenant_id, id)`
- Check `master_values_label_check`: `CHECK (((label = btrim(label)) AND ((length(label) >= 1) AND (length(label) <= 80))))`
- Check `master_values_sort_order_check`: `CHECK ((sort_order >= 0))`
- Index `master_values_label_key`: `btree (tenant_id, list_key, lower(label))`
- Index `master_values_list_idx`: `btree (tenant_id, list_key, sort_order)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `write_permission_insert` (restrictive, INSERT, to acube_app); with check `( SELECT app.bound_user_all_scope('organization.structure.manage'::text) AS bound_user_all_scope)`
- `write_permission_update` (restrictive, UPDATE, to acube_app); using `( SELECT app.bound_user_all_scope('organization.structure.manage'::text) AS bound_user_all_scope)`; with check `( SELECT app.bound_user_all_scope('organization.structure.manage'::text) AS bound_user_all_scope)`

Triggers:

- `master_values_guard`: `BEFORE INSERT OR UPDATE ON public.master_values FOR EACH ROW EXECUTE FUNCTION app.master_value_guard()`
- `master_values_history`: `AFTER INSERT OR UPDATE OF label ON public.master_values FOR EACH ROW EXECUTE FUNCTION app.master_value_history()`
- `master_values_no_delete`: `BEFORE DELETE ON public.master_values FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `master_values_no_truncate`: `BEFORE TRUNCATE ON public.master_values FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `master_value_labels`

Each label a master value has had and when (IMP-144), written by the database on add and rename, so a closed record can show the label as at its date.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default    | Description                                            |
| -------------------- | -------------------------- | ---- | ---------- | ------------------------------------------------------ |
| `id`                 | `uuid`                     | no   | `uuidv7()` |                                                        |
| `tenant_id`          | `uuid`                     | no   |            |                                                        |
| `value_id`           | `uuid`                     | no   |            |                                                        |
| `label`              | `text`                     | no   |            |                                                        |
| `valid_from`         | `timestamp with time zone` | no   |            |                                                        |
| `valid_to`           | `timestamp with time zone` | yes  |            | When the label was replaced; null for the current one. |
| `changed_by_user_id` | `uuid`                     | yes  |            | Who set the label.                                     |

Constraints and indexes:

- Primary key `master_value_labels_pkey`: `PRIMARY KEY (id)`
- Unique `master_value_labels_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `master_value_labels_tenant_id_changed_by_user_id_fkey`: `FOREIGN KEY (tenant_id, changed_by_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `master_value_labels_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `master_value_labels_tenant_id_value_id_fkey`: `FOREIGN KEY (tenant_id, value_id) REFERENCES master_values(tenant_id, id)`
- Check `master_value_labels_check`: `CHECK (((valid_to IS NULL) OR (valid_to >= valid_from)))`
- Check `master_value_labels_label_check`: `CHECK (((length(label) >= 1) AND (length(label) <= 80)))`
- Index `master_value_labels_current`: `btree (tenant_id, value_id) WHERE (valid_to IS NULL)`
- Index `master_value_labels_value_idx`: `btree (tenant_id, value_id, valid_from)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `master_value_labels_no_delete`: `BEFORE DELETE ON public.master_value_labels FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `master_value_labels_no_truncate`: `BEFORE TRUNCATE ON public.master_value_labels FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `grades`

A company's job grades (IMP-144, ORG-005): code, name and level; inactive, never deleted. No CTC band while BR-PAY-002 is open.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (code, id, level, name, status, tenant_id), UPDATE (code, level, name, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column       | Type                       | Null | Default          | Description                                                                             |
| ------------ | -------------------------- | ---- | ---------------- | --------------------------------------------------------------------------------------- |
| `id`         | `uuid`                     | no   | `uuidv7()`       |                                                                                         |
| `tenant_id`  | `uuid`                     | no   |                  |                                                                                         |
| `code`       | `text`                     | no   |                  | A short code such as G3, unique in the company ignoring case.                           |
| `name`       | `text`                     | no   |                  | The band name, such as Senior.                                                          |
| `level`      | `integer`                  | no   |                  | Orders the grades, lowest first.                                                        |
| `status`     | `text`                     | no   | `'active'::text` | active or inactive: an inactive grade stays on its designations but is not linked anew. |
| `created_at` | `timestamp with time zone` | no   | `now()`          |                                                                                         |
| `updated_at` | `timestamp with time zone` | no   | `now()`          |                                                                                         |

Constraints and indexes:

- Primary key `grades_pkey`: `PRIMARY KEY (id)`
- Unique `grades_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `grades_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `grades_code_check`: `CHECK ((code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$'::text))`
- Check `grades_level_check`: `CHECK (((level >= 0) AND (level <= 99)))`
- Check `grades_name_check`: `CHECK (((name = btrim(name)) AND ((length(name) >= 1) AND (length(name) <= 100))))`
- Check `grades_status_check`: `CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))`
- Index `grades_code_key`: `btree (tenant_id, lower(code))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `write_permission_insert` (restrictive, INSERT, to acube_app); with check `( SELECT app.bound_user_all_scope('organization.structure.manage'::text) AS bound_user_all_scope)`
- `write_permission_update` (restrictive, UPDATE, to acube_app); using `( SELECT app.bound_user_all_scope('organization.structure.manage'::text) AS bound_user_all_scope)`; with check `( SELECT app.bound_user_all_scope('organization.structure.manage'::text) AS bound_user_all_scope)`

Triggers:

- `grades_no_delete`: `BEFORE DELETE ON public.grades FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `grades_no_truncate`: `BEFORE TRUNCATE ON public.grades FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `grades_updated_at`: `BEFORE UPDATE ON public.grades FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

## Identity and access

### `users`

Tenant user accounts. Email is unique across the platform, case-insensitively (BR-AUTH-004).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_app` UPDATE (display_name); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default           |
| -------------------- | -------------------------- | ---- | ----------------- |
| `id`                 | `uuid`                     | no   | `uuidv7()`        |
| `tenant_id`          | `uuid`                     | no   |                   |
| `email`              | `text`                     | no   |                   |
| `display_name`       | `text`                     | no   |                   |
| `status`             | `text`                     | no   | `'invited'::text` |
| `disabled_at`        | `timestamp with time zone` | yes  |                   |
| `created_at`         | `timestamp with time zone` | no   | `now()`           |
| `updated_at`         | `timestamp with time zone` | no   | `now()`           |
| `credential_epoch`   | `bigint`                   | no   | `0`               |
| `recovery_protected` | `boolean`                  | no   | `false`           |

Constraints and indexes:

- Primary key `users_pkey`: `PRIMARY KEY (id)`
- Unique `users_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `users_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `users_check`: `CHECK (((status = 'disabled'::text) = (disabled_at IS NOT NULL)))`
- Check `users_credential_epoch_check`: `CHECK ((credential_epoch >= 0))`
- Check `users_display_name_check`: `CHECK (((length(btrim(display_name)) >= 1) AND (length(btrim(display_name)) <= 200)))`
- Check `users_email_check`: `CHECK (((email ~~ '%_@_%'::text) AND (length(email) <= 320)))`
- Check `users_status_check`: `CHECK ((status = ANY (ARRAY['invited'::text, 'active'::text, 'disabled'::text])))`
- Index `users_email_key`: `btree (lower(email))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `users_credential_clearance`: `AFTER UPDATE OF credential_epoch ON public.users FOR EACH ROW WHEN ((new.credential_epoch IS DISTINCT FROM old.credential_epoch)) EXECUTE FUNCTION app.clearance_on_credential_change()`
- `users_recovery_protected_guard`: `BEFORE UPDATE OF recovery_protected ON public.users FOR EACH ROW EXECUTE FUNCTION app.guard_recovery_protected()`
- `users_updated_at`: `BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`
- `z_guard_epochs`: `BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION app.guard_epochs()`

### `password_credentials`

Argon2id password hashes and lockout counters (ADR-007, BR-SEC-001).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type                       | Null | Default |
| ----------------- | -------------------------- | ---- | ------- |
| `user_id`         | `uuid`                     | no   |         |
| `tenant_id`       | `uuid`                     | no   |         |
| `password_hash`   | `text`                     | no   |         |
| `changed_at`      | `timestamp with time zone` | no   | `now()` |
| `failed_attempts` | `integer`                  | no   | `0`     |
| `first_failed_at` | `timestamp with time zone` | yes  |         |
| `locked_until`    | `timestamp with time zone` | yes  |         |
| `set_epoch`       | `bigint`                   | no   | `0`     |

Constraints and indexes:

- Primary key `password_credentials_pkey`: `PRIMARY KEY (user_id)`
- Foreign key `password_credentials_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `password_credentials_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check `password_credentials_failed_attempts_check`: `CHECK ((failed_attempts >= 0))`
- Check `password_credentials_password_hash_check`: `CHECK ((password_hash ~~ '$argon2id$%'::text))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_epoch_insert`: `BEFORE INSERT ON public.password_credentials FOR EACH ROW EXECUTE FUNCTION app.epoch_on_password()`
- `a_epoch_update`: `BEFORE UPDATE OF password_hash ON public.password_credentials FOR EACH ROW EXECUTE FUNCTION app.epoch_on_password()`
- `revoke_on_password_change`: `AFTER UPDATE OF password_hash ON public.password_credentials FOR EACH ROW WHEN ((old.password_hash IS DISTINCT FROM new.password_hash)) EXECUTE FUNCTION app.revoke_on_password_change()`
- `z_guard_epochs`: `BEFORE UPDATE ON public.password_credentials FOR EACH ROW EXECUTE FUNCTION app.guard_epochs()`

### `external_identities`

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column          | Type                       | Null | Default    |
| --------------- | -------------------------- | ---- | ---------- |
| `id`            | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`     | `uuid`                     | no   |            |
| `user_id`       | `uuid`                     | no   |            |
| `issuer`        | `text`                     | no   |            |
| `subject`       | `text`                     | no   |            |
| `email_at_link` | `text`                     | yes  |            |
| `linked_at`     | `timestamp with time zone` | no   | `now()`    |
| `linked_epoch`  | `bigint`                   | no   | `0`        |

Constraints and indexes:

- Primary key `external_identities_pkey`: `PRIMARY KEY (id)`
- Unique `external_identities_issuer_subject_key`: `UNIQUE (issuer, subject)`
- Unique `external_identities_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `external_identities_tenant_id_user_id_issuer_key`: `UNIQUE (tenant_id, user_id, issuer)`
- Foreign key `external_identities_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `external_identities_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check `external_identities_email_at_link_check`: `CHECK ((length(email_at_link) <= 320))`
- Check `external_identities_issuer_check`: `CHECK ((issuer ~~ 'https://%'::text))`
- Check `external_identities_subject_check`: `CHECK (((length(subject) >= 1) AND (length(subject) <= 255)))`

Row-level security policies:

- `own_rows` (restrictive, SELECT, to acube_app); using `(user_id = ( SELECT app.current_user_id() AS current_user_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_epoch`: `BEFORE INSERT OR UPDATE OF issuer, subject, user_id ON public.external_identities FOR EACH ROW EXECUTE FUNCTION app.epoch_on_identity()`
- `a_epoch_delete`: `AFTER DELETE ON public.external_identities FOR EACH ROW EXECUTE FUNCTION app.epoch_on_identity()`
- `z_guard_epochs`: `BEFORE UPDATE ON public.external_identities FOR EACH ROW EXECUTE FUNCTION app.guard_epochs()`

### `sessions`

Server-side sessions. Only a hash of the cookie token is stored (ADR-007).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT (absolute_expires_at, created_at, id, idle_expires_at, ip, keep_signed_in, last_seen_at, mfa_verified_at, revoked_at, tenant_id, user_agent, user_id); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default    |
| --------------------- | -------------------------- | ---- | ---------- |
| `id`                  | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`           | `uuid`                     | no   |            |
| `user_id`             | `uuid`                     | no   |            |
| `token_hash`          | `bytea`                    | no   |            |
| `created_at`          | `timestamp with time zone` | no   | `now()`    |
| `last_seen_at`        | `timestamp with time zone` | no   | `now()`    |
| `idle_expires_at`     | `timestamp with time zone` | no   |            |
| `absolute_expires_at` | `timestamp with time zone` | no   |            |
| `keep_signed_in`      | `boolean`                  | no   | `false`    |
| `mfa_verified_at`     | `timestamp with time zone` | yes  |            |
| `revoked_at`          | `timestamp with time zone` | yes  |            |
| `ip`                  | `inet`                     | yes  |            |
| `user_agent`          | `text`                     | yes  |            |

Constraints and indexes:

- Primary key `sessions_pkey`: `PRIMARY KEY (id)`
- Unique `sessions_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `sessions_token_hash_key`: `UNIQUE (token_hash)`
- Foreign key `sessions_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `sessions_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check `sessions_check`: `CHECK ((absolute_expires_at > created_at))`
- Check `sessions_user_agent_check`: `CHECK ((length(user_agent) <= 512))`
- Index `sessions_user_idx`: `btree (tenant_id, user_id) WHERE (revoked_at IS NULL)`

Row-level security policies:

- `own_rows` (restrictive, SELECT, to acube_app); using `(user_id = ( SELECT app.current_user_id() AS current_user_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `sessions_end_clearance`: `AFTER UPDATE OF revoked_at ON public.sessions FOR EACH ROW WHEN (((old.revoked_at IS NULL) AND (new.revoked_at IS NOT NULL))) EXECUTE FUNCTION app.clearance_on_session_end()`

### `mfa_totp_factors`

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` SELECT (confirmed_at, confirmed_epoch, created_at, failed_attempts, last_totp_step, locked_until, tenant_id, user_id); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column              | Type                       | Null | Default |
| ------------------- | -------------------------- | ---- | ------- |
| `user_id`           | `uuid`                     | no   |         |
| `tenant_id`         | `uuid`                     | no   |         |
| `secret_ciphertext` | `bytea`                    | no   |         |
| `confirmed_at`      | `timestamp with time zone` | yes  |         |
| `created_at`        | `timestamp with time zone` | no   | `now()` |
| `confirmed_epoch`   | `bigint`                   | yes  |         |
| `failed_attempts`   | `integer`                  | no   | `0`     |
| `locked_until`      | `timestamp with time zone` | yes  |         |
| `last_totp_step`    | `bigint`                   | yes  |         |

Constraints and indexes:

- Primary key `mfa_totp_factors_pkey`: `PRIMARY KEY (user_id)`
- Foreign key `mfa_totp_factors_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `mfa_totp_factors_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check `mfa_totp_factors_failed_attempts_check`: `CHECK ((failed_attempts >= 0))`

Row-level security policies:

- `own_rows` (restrictive, SELECT, to acube_app); using `(user_id = ( SELECT app.current_user_id() AS current_user_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_epoch`: `BEFORE INSERT OR UPDATE OF confirmed_at ON public.mfa_totp_factors FOR EACH ROW EXECUTE FUNCTION app.epoch_on_totp()`
- `a_epoch_delete`: `AFTER DELETE ON public.mfa_totp_factors FOR EACH ROW EXECUTE FUNCTION app.epoch_on_totp()`
- `z_guard_epochs`: `BEFORE UPDATE ON public.mfa_totp_factors FOR EACH ROW EXECUTE FUNCTION app.guard_epochs()`

### `mfa_recovery_codes`

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` SELECT (created_at, id, tenant_id, used_at, user_id); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column       | Type                       | Null | Default    |
| ------------ | -------------------------- | ---- | ---------- |
| `id`         | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`  | `uuid`                     | no   |            |
| `user_id`    | `uuid`                     | no   |            |
| `code_hash`  | `bytea`                    | no   |            |
| `used_at`    | `timestamp with time zone` | yes  |            |
| `created_at` | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `mfa_recovery_codes_pkey`: `PRIMARY KEY (id)`
- Unique `mfa_recovery_codes_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `mfa_recovery_codes_user_id_code_hash_key`: `UNIQUE (user_id, code_hash)`
- Foreign key `mfa_recovery_codes_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `mfa_recovery_codes_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`

Row-level security policies:

- `own_rows` (restrictive, SELECT, to acube_app); using `(user_id = ( SELECT app.current_user_id() AS current_user_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `guard_recovery_code`: `BEFORE UPDATE ON public.mfa_recovery_codes FOR EACH ROW EXECUTE FUNCTION app.guard_recovery_code()`

### `trusted_devices`

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT (created_at, expires_at, id, revoked_at, tenant_id, user_id); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column       | Type                       | Null | Default    |
| ------------ | -------------------------- | ---- | ---------- |
| `id`         | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`  | `uuid`                     | no   |            |
| `user_id`    | `uuid`                     | no   |            |
| `token_hash` | `bytea`                    | no   |            |
| `created_at` | `timestamp with time zone` | no   | `now()`    |
| `expires_at` | `timestamp with time zone` | no   |            |
| `revoked_at` | `timestamp with time zone` | yes  |            |

Constraints and indexes:

- Primary key `trusted_devices_pkey`: `PRIMARY KEY (id)`
- Unique `trusted_devices_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `trusted_devices_token_hash_key`: `UNIQUE (token_hash)`
- Foreign key `trusted_devices_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `trusted_devices_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check `trusted_devices_check`: `CHECK ((expires_at > created_at))`
- Index `trusted_devices_user_idx`: `btree (tenant_id, user_id)`

Row-level security policies:

- `own_rows` (restrictive, SELECT, to acube_app); using `(user_id = ( SELECT app.current_user_id() AS current_user_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `two_step_challenges`

Pending two-step challenges (F-08). Written only by acube_auth functions.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                 | Type                       | Null | Default    |
| ---------------------- | -------------------------- | ---- | ---------- |
| `id`                   | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`            | `uuid`                     | no   |            |
| `user_id`              | `uuid`                     | no   |            |
| `token_hash`           | `bytea`                    | no   |            |
| `created_at`           | `timestamp with time zone` | no   | `now()`    |
| `expires_at`           | `timestamp with time zone` | no   |            |
| `consumed_at`          | `timestamp with time zone` | yes  |            |
| `revoked_at`           | `timestamp with time zone` | yes  |            |
| `sign_in_assertion_id` | `uuid`                     | no   |            |
| `sign_in_amr`          | `text`                     | no   |            |
| `sign_in_cv`           | `bigint`                   | no   |            |

Constraints and indexes:

- Primary key `two_step_challenges_pkey`: `PRIMARY KEY (id)`
- Unique `two_step_challenges_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `two_step_challenges_token_hash_key`: `UNIQUE (token_hash)`
- Foreign key `two_step_challenges_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `two_step_challenges_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check `two_step_challenges_check`: `CHECK ((expires_at > created_at))`
- Check `two_step_challenges_sign_in_amr_check`: `CHECK ((sign_in_amr = ANY (ARRAY['password'::text, 'google'::text])))`
- Index `two_step_challenges_user_idx`: `btree (tenant_id, user_id) WHERE ((consumed_at IS NULL) AND (revoked_at IS NULL))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `authentication_events`

Completed two-step sign-ins that matter to recovery clearance (design 11.17 Step A). Written only by owner functions; immutable.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                    | Type                       | Null | Default    |
| ------------------------- | -------------------------- | ---- | ---------- |
| `id`                      | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`               | `uuid`                     | no   |            |
| `user_id`                 | `uuid`                     | no   |            |
| `session_id`              | `uuid`                     | no   |            |
| `method`                  | `text`                     | no   |            |
| `qualifies_for_clearance` | `boolean`                  | no   |            |
| `occurred_at`             | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `authentication_events_pkey`: `PRIMARY KEY (id)`
- Unique `authentication_events_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `authentication_events_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `authentication_events_tenant_id_session_id_fkey`: `FOREIGN KEY (tenant_id, session_id) REFERENCES sessions(tenant_id, id)`
- Foreign key `authentication_events_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id)`
- Check `authentication_events_method_check`: `CHECK ((method = ANY (ARRAY['password'::text, 'google'::text])))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `authentication_events_guard`: `BEFORE DELETE OR UPDATE ON public.authentication_events FOR EACH ROW EXECUTE FUNCTION app.guard_clearance_record()`

### `invitations`

Invitation links for provisioned users (BR-AUTH-001, BR-AUTH-003).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT (accepted_at, created_at, expires_at, id, invited_by_user_id, revoked_at, tenant_id, user_id); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default    |
| -------------------- | -------------------------- | ---- | ---------- |
| `id`                 | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`          | `uuid`                     | no   |            |
| `user_id`            | `uuid`                     | no   |            |
| `token_hash`         | `bytea`                    | no   |            |
| `invited_by_user_id` | `uuid`                     | yes  |            |
| `created_at`         | `timestamp with time zone` | no   | `now()`    |
| `expires_at`         | `timestamp with time zone` | no   |            |
| `accepted_at`        | `timestamp with time zone` | yes  |            |
| `revoked_at`         | `timestamp with time zone` | yes  |            |

Constraints and indexes:

- Primary key `invitations_pkey`: `PRIMARY KEY (id)`
- Unique `invitations_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `invitations_token_hash_key`: `UNIQUE (token_hash)`
- Foreign key `invitations_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `invitations_tenant_id_invited_by_user_id_fkey`: `FOREIGN KEY (tenant_id, invited_by_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `invitations_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check `invitations_check`: `CHECK ((expires_at > created_at))`
- Check `invitations_check1`: `CHECK (((accepted_at IS NULL) OR (revoked_at IS NULL)))`
- Index `invitations_one_open_idx`: `btree (tenant_id, user_id) WHERE ((accepted_at IS NULL) AND (revoked_at IS NULL))`
- Index `invitations_user_idx`: `btree (tenant_id, user_id)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `password_reset_tokens`

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column       | Type                       | Null | Default    |
| ------------ | -------------------------- | ---- | ---------- |
| `id`         | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`  | `uuid`                     | no   |            |
| `user_id`    | `uuid`                     | no   |            |
| `token_hash` | `bytea`                    | no   |            |
| `created_at` | `timestamp with time zone` | no   | `now()`    |
| `expires_at` | `timestamp with time zone` | no   |            |
| `used_at`    | `timestamp with time zone` | yes  |            |

Constraints and indexes:

- Primary key `password_reset_tokens_pkey`: `PRIMARY KEY (id)`
- Unique `password_reset_tokens_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `password_reset_tokens_token_hash_key`: `UNIQUE (token_hash)`
- Foreign key `password_reset_tokens_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `password_reset_tokens_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check `password_reset_tokens_check`: `CHECK ((expires_at > created_at))`
- Index `password_reset_tokens_user_idx`: `btree (tenant_id, user_id)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `email_verification_tokens`

Single-use Step B tokens (design 11.17); only a hash is stored and the raw token goes only to the encrypted outbox. Written only by owner functions.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column       | Type                       | Null | Default    |
| ------------ | -------------------------- | ---- | ---------- |
| `id`         | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`  | `uuid`                     | no   |            |
| `user_id`    | `uuid`                     | no   |            |
| `attempt_id` | `uuid`                     | no   |            |
| `kind`       | `text`                     | no   |            |
| `token_hash` | `bytea`                    | no   |            |
| `email`      | `text`                     | no   |            |
| `created_at` | `timestamp with time zone` | no   | `now()`    |
| `expires_at` | `timestamp with time zone` | no   |            |
| `used_at`    | `timestamp with time zone` | yes  |            |
| `revoked_at` | `timestamp with time zone` | yes  |            |

Constraints and indexes:

- Primary key `email_verification_tokens_pkey`: `PRIMARY KEY (id)`
- Unique `email_verification_tokens_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `email_verification_tokens_token_hash_key`: `UNIQUE (token_hash)`
- Foreign key `email_verification_tokens_tenant_id_attempt_id_fkey`: `FOREIGN KEY (tenant_id, attempt_id) REFERENCES clearance_attempts(tenant_id, id)`
- Foreign key `email_verification_tokens_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `email_verification_tokens_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id)`
- Check `email_verification_tokens_check`: `CHECK ((expires_at > created_at))`
- Check `email_verification_tokens_check1`: `CHECK (((used_at IS NULL) OR (revoked_at IS NULL)))`
- Check `email_verification_tokens_email_check`: `CHECK (((email ~~ '%_@_%'::text) AND (length(email) <= 320)))`
- Check `email_verification_tokens_kind_check`: `CHECK ((kind = ANY (ARRAY['email_confirmation'::text, 'email_change_confirmation'::text])))`
- Index `email_verification_tokens_attempt_idx`: `btree (tenant_id, attempt_id) WHERE ((used_at IS NULL) AND (revoked_at IS NULL))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `email_verification_tokens_guard`: `BEFORE DELETE OR UPDATE ON public.email_verification_tokens FOR EACH ROW EXECUTE FUNCTION app.guard_email_verification_token()`

### `oidc_sign_in_flows`

- **Row-level security:** no (platform or pre-tenant table)
- **Data class:** Personal
- **Grants:** `acube_auth` DELETE, INSERT, SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                        | Type                       | Null | Default    |
| ----------------------------- | -------------------------- | ---- | ---------- |
| `id`                          | `uuid`                     | no   | `uuidv7()` |
| `state_hash`                  | `bytea`                    | no   |            |
| `nonce_hash`                  | `bytea`                    | no   |            |
| `pkce_verifier_ciphertext`    | `bytea`                    | no   |            |
| `purpose`                     | `text`                     | no   |            |
| `linking_session_id`          | `uuid`                     | yes  |            |
| `created_at`                  | `timestamp with time zone` | no   | `now()`    |
| `expires_at`                  | `timestamp with time zone` | no   |            |
| `invitation_token_ciphertext` | `bytea`                    | yes  |            |

Constraints and indexes:

- Primary key `oidc_sign_in_flows_pkey`: `PRIMARY KEY (id)`
- Unique `oidc_sign_in_flows_state_hash_key`: `UNIQUE (state_hash)`
- Check `oidc_sign_in_flows_check`: `CHECK ((expires_at > created_at))`
- Check `oidc_sign_in_flows_check2`: `CHECK (((purpose = 'link_identity'::text) = (linking_session_id IS NOT NULL)))`
- Check `oidc_sign_in_flows_invitation_check`: `CHECK (((purpose = 'accept_invitation'::text) = (invitation_token_ciphertext IS NOT NULL)))`
- Check `oidc_sign_in_flows_purpose_check`: `CHECK ((purpose = ANY (ARRAY['sign_in'::text, 'accept_invitation'::text, 'link_identity'::text])))`
- Index `oidc_sign_in_flows_expiry_idx`: `btree (expires_at)`

### `roles`

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default    |
| -------------------- | -------------------------- | ---- | ---------- |
| `id`                 | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`          | `uuid`                     | no   |            |
| `key`                | `text`                     | no   |            |
| `name`               | `text`                     | no   |            |
| `is_system`          | `boolean`                  | no   | `false`    |
| `created_at`         | `timestamp with time zone` | no   | `now()`    |
| `updated_at`         | `timestamp with time zone` | no   | `now()`    |
| `requires_two_step`  | `boolean`                  | no   | `false`    |
| `permission_version` | `bigint`                   | no   | `1`        |

Constraints and indexes:

- Primary key `roles_pkey`: `PRIMARY KEY (id)`
- Unique `roles_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `roles_tenant_id_key_key`: `UNIQUE (tenant_id, key)`
- Foreign key `roles_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `roles_key_check`: `CHECK ((key ~ '^[a-z][a-z_]{1,49}$'::text))`
- Check `roles_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 100)))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_guard_permission_version`: `BEFORE INSERT OR UPDATE ON public.roles FOR EACH ROW EXECUTE FUNCTION app.guard_permission_version()`
- `roles_updated_at`: `BEFORE UPDATE ON public.roles FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `role_permissions`

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type   | Null | Default          | Description                                                                                                                                 |
| ----------------- | ------ | ---- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `tenant_id`       | `uuid` | no   |                  |                                                                                                                                             |
| `role_id`         | `uuid` | no   |                  |                                                                                                                                             |
| `permission_code` | `text` | no   |                  |                                                                                                                                             |
| `grant_kind`      | `text` | no   |                  | use authorizes operations and data; may_assign only authorizes assigning roles containing the code (11.5). Every reader filters grant_kind. |
| `scope`           | `text` | no   | `'tenant'::text` |                                                                                                                                             |

Constraints and indexes:

- Primary key `role_permissions_pkey`: `PRIMARY KEY (role_id, permission_code, grant_kind)`
- Foreign key `role_permissions_code_fkey`: `FOREIGN KEY (permission_code, scope) REFERENCES app.permission_codes(code, scope) ON DELETE RESTRICT`
- Foreign key `role_permissions_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `role_permissions_tenant_id_role_id_fkey`: `FOREIGN KEY (tenant_id, role_id) REFERENCES roles(tenant_id, id) ON DELETE CASCADE`
- Check `role_permissions_grant_kind_check`: `CHECK ((grant_kind = ANY (ARRAY['use'::text, 'may_assign'::text])))`
- Check `role_permissions_permission_code_check`: `CHECK ((permission_code ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'::text))`
- Check `role_permissions_scope_check`: `CHECK ((scope = 'tenant'::text))`
- Index `role_permissions_tenant_role_kind_idx`: `btree (tenant_id, role_id, grant_kind)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `role_permissions_mark_protected_ins`: `AFTER INSERT ON public.role_permissions REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION app.mark_protected_after_role_permissions()`
- `role_permissions_mark_protected_upd`: `AFTER UPDATE ON public.role_permissions REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION app.mark_protected_after_role_permissions()`
- `y_invalidate_requests_del`: `AFTER DELETE ON public.role_permissions REFERENCING OLD TABLE AS changed_old FOR EACH STATEMENT EXECUTE FUNCTION app.invalidate_grant_requests_old()`
- `y_invalidate_requests_ins`: `AFTER INSERT ON public.role_permissions REFERENCING NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION app.invalidate_grant_requests_new()`
- `y_invalidate_requests_upd`: `AFTER UPDATE ON public.role_permissions REFERENCING OLD TABLE AS changed_old NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION app.invalidate_grant_requests_both()`
- `z_permission_version_del`: `AFTER DELETE ON public.role_permissions REFERENCING OLD TABLE AS changed_old FOR EACH STATEMENT EXECUTE FUNCTION app.bump_permission_version_del()`
- `z_permission_version_ins`: `AFTER INSERT ON public.role_permissions REFERENCING NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION app.bump_permission_version_ins()`
- `z_permission_version_upd`: `AFTER UPDATE ON public.role_permissions REFERENCING OLD TABLE AS changed_old NEW TABLE AS changed_new FOR EACH STATEMENT EXECUTE FUNCTION app.bump_permission_version_upd()`

### `user_roles`

Role assignments. Branch access is explicit: all_branches or rows in user_role_branches (ORG-008).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                  | Type                       | Null | Default    |
| ----------------------- | -------------------------- | ---- | ---------- |
| `id`                    | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`             | `uuid`                     | no   |            |
| `user_id`               | `uuid`                     | no   |            |
| `role_id`               | `uuid`                     | no   |            |
| `all_branches`          | `boolean`                  | no   | `false`    |
| `created_at`            | `timestamp with time zone` | no   | `now()`    |
| `granted_by`            | `uuid`                     | yes  |            |
| `granted_at`            | `timestamp with time zone` | no   | `now()`    |
| `approved_by`           | `uuid`                     | yes  |            |
| `approved_role_version` | `bigint`                   | yes  |            |
| `provenance`            | `text`                     | yes  |            |

Constraints and indexes:

- Primary key `user_roles_pkey`: `PRIMARY KEY (id)`
- Unique `user_roles_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `user_roles_tenant_id_user_id_role_id_key`: `UNIQUE (tenant_id, user_id, role_id)`
- Foreign key `user_roles_approved_by_fkey`: `FOREIGN KEY (tenant_id, approved_by) REFERENCES users(tenant_id, id)`
- Foreign key `user_roles_granted_by_fkey`: `FOREIGN KEY (tenant_id, granted_by) REFERENCES users(tenant_id, id)`
- Foreign key `user_roles_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `user_roles_tenant_id_role_id_fkey`: `FOREIGN KEY (tenant_id, role_id) REFERENCES roles(tenant_id, id)`
- Foreign key `user_roles_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check `user_roles_approval_pair`: `CHECK (((approved_by IS NULL) = (approved_role_version IS NULL)))`
- Check `user_roles_provenance_check`: `CHECK ((provenance = ANY (ARRAY['bootstrap_first_admin'::text, 'bootstrap_second_admin'::text])))`
- Index `user_roles_role_idx`: `btree (tenant_id, role_id)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_guard_granted_by`: `BEFORE INSERT OR UPDATE OF granted_by ON public.user_roles FOR EACH ROW EXECUTE FUNCTION app.guard_granted_by()`
- `user_roles_mark_protected_ins`: `AFTER INSERT ON public.user_roles REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION app.mark_protected_after_user_roles()`
- `user_roles_mark_protected_upd`: `AFTER UPDATE ON public.user_roles REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION app.mark_protected_after_user_roles()`

### `user_role_branches`

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column         | Type   | Null | Default |
| -------------- | ------ | ---- | ------- |
| `tenant_id`    | `uuid` | no   |         |
| `user_role_id` | `uuid` | no   |         |
| `branch_id`    | `uuid` | no   |         |

Constraints and indexes:

- Primary key `user_role_branches_pkey`: `PRIMARY KEY (user_role_id, branch_id)`
- Foreign key `user_role_branches_tenant_id_branch_id_fkey`: `FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)`
- Foreign key `user_role_branches_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `user_role_branches_tenant_id_user_role_id_fkey`: `FOREIGN KEY (tenant_id, user_role_id) REFERENCES user_roles(tenant_id, id) ON DELETE CASCADE`
- Index `user_role_branches_branch_idx`: `btree (tenant_id, branch_id)`
- Index `user_role_branches_tenant_role_idx`: `btree (tenant_id, user_role_id)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `role_change_requests`

Role-change requests (design 11.12 B). Written only by the owner-only role-change functions; immutable apart from the decision.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                    | Type                       | Null | Default           |
| ------------------------- | -------------------------- | ---- | ----------------- |
| `id`                      | `uuid`                     | no   | `uuidv7()`        |
| `tenant_id`               | `uuid`                     | no   |                   |
| `role_id`                 | `uuid`                     | no   |                   |
| `base_permission_version` | `bigint`                   | no   |                   |
| `proposed`                | `jsonb`                    | no   |                   |
| `added`                   | `jsonb`                    | no   |                   |
| `removed`                 | `jsonb`                    | no   |                   |
| `triggers`                | `text[]`                   | no   |                   |
| `requested_by`            | `uuid`                     | no   |                   |
| `requested_at`            | `timestamp with time zone` | no   | `now()`           |
| `status`                  | `text`                     | no   | `'pending'::text` |
| `decided_by`              | `uuid`                     | yes  |                   |
| `decided_at`              | `timestamp with time zone` | yes  |                   |
| `decision_reason`         | `text`                     | yes  |                   |
| `invalidation_cause`      | `text`                     | yes  |                   |

Constraints and indexes:

- Primary key `role_change_requests_pkey`: `PRIMARY KEY (id)`
- Unique `role_change_requests_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `role_change_requests_tenant_id_decided_by_fkey`: `FOREIGN KEY (tenant_id, decided_by) REFERENCES users(tenant_id, id)`
- Foreign key `role_change_requests_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `role_change_requests_tenant_id_requested_by_fkey`: `FOREIGN KEY (tenant_id, requested_by) REFERENCES users(tenant_id, id)`
- Foreign key `role_change_requests_tenant_id_role_id_fkey`: `FOREIGN KEY (tenant_id, role_id) REFERENCES roles(tenant_id, id)`
- Check `role_change_requests_added_check`: `CHECK ((jsonb_typeof(added) = 'array'::text))`
- Check `role_change_requests_base_permission_version_check`: `CHECK ((base_permission_version >= 1))`
- Check `role_change_requests_check`: `CHECK (((added <> '[]'::jsonb) OR (removed <> '[]'::jsonb)))`
- Check `role_change_requests_check1`: `CHECK (((status = 'pending'::text) = (decided_at IS NULL)))`
- Check `role_change_requests_check2`: `CHECK (((status = ANY (ARRAY['approved'::text, 'rejected'::text])) = (decided_by IS NOT NULL)))`
- Check `role_change_requests_check3`: `CHECK (((status = 'rejected'::text) = (decision_reason IS NOT NULL)))`
- Check `role_change_requests_check4`: `CHECK (((status = 'invalidated'::text) = (invalidation_cause IS NOT NULL)))`
- Check `role_change_requests_decision_reason_check`: `CHECK (((length(btrim(decision_reason)) >= 1) AND (length(btrim(decision_reason)) <= 500)))`
- Check `role_change_requests_invalidation_cause_check`: `CHECK ((invalidation_cause = ANY (ARRAY['version_changed'::text, 'other_request_approved'::text, 'requester_not_entitled'::text])))`
- Check `role_change_requests_proposed_check`: `CHECK ((jsonb_typeof(proposed) = 'array'::text))`
- Check `role_change_requests_removed_check`: `CHECK ((jsonb_typeof(removed) = 'array'::text))`
- Check `role_change_requests_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text, 'invalidated'::text])))`
- Check `role_change_requests_triggers_check`: `CHECK ((((cardinality(triggers) >= 1) AND (cardinality(triggers) <= 3)) AND (triggers <@ ARRAY['A'::text, 'B'::text, 'C'::text])))`
- Index `role_change_requests_pending_idx`: `btree (tenant_id, role_id) WHERE (status = 'pending'::text)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_guard_role_change_request`: `BEFORE DELETE OR UPDATE ON public.role_change_requests FOR EACH ROW EXECUTE FUNCTION app.guard_role_change_request()`

### `role_grant_requests`

Sensitive-role grant requests (design 11.7). Written only by the owner-only grant functions; immutable apart from the decision.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default           |
| -------------------- | -------------------------- | ---- | ----------------- |
| `id`                 | `uuid`                     | no   | `uuidv7()`        |
| `tenant_id`          | `uuid`                     | no   |                   |
| `target_user_id`     | `uuid`                     | no   |                   |
| `target_email`       | `text`                     | no   |                   |
| `role_id`            | `uuid`                     | no   |                   |
| `all_branches`       | `boolean`                  | no   |                   |
| `branch_ids`         | `uuid[]`                   | no   |                   |
| `role_version`       | `bigint`                   | no   |                   |
| `use_codes`          | `text[]`                   | no   |                   |
| `triggers`           | `text[]`                   | no   |                   |
| `requested_by`       | `uuid`                     | no   |                   |
| `requested_at`       | `timestamp with time zone` | no   | `now()`           |
| `status`             | `text`                     | no   | `'pending'::text` |
| `decided_by`         | `uuid`                     | yes  |                   |
| `decided_at`         | `timestamp with time zone` | yes  |                   |
| `decision_reason`    | `text`                     | yes  |                   |
| `invalidation_cause` | `text`                     | yes  |                   |
| `user_role_id`       | `uuid`                     | yes  |                   |
| `account_digest`     | `bytea`                    | no   |                   |

Constraints and indexes:

- Primary key `role_grant_requests_pkey`: `PRIMARY KEY (id)`
- Unique `role_grant_requests_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `role_grant_requests_tenant_id_decided_by_fkey`: `FOREIGN KEY (tenant_id, decided_by) REFERENCES users(tenant_id, id)`
- Foreign key `role_grant_requests_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `role_grant_requests_tenant_id_requested_by_fkey`: `FOREIGN KEY (tenant_id, requested_by) REFERENCES users(tenant_id, id)`
- Foreign key `role_grant_requests_tenant_id_role_id_fkey`: `FOREIGN KEY (tenant_id, role_id) REFERENCES roles(tenant_id, id)`
- Foreign key `role_grant_requests_tenant_id_target_user_id_fkey`: `FOREIGN KEY (tenant_id, target_user_id) REFERENCES users(tenant_id, id)`
- Check `role_grant_requests_account_digest_check`: `CHECK ((length(account_digest) = 32))`
- Check `role_grant_requests_check`: `CHECK ((all_branches = (cardinality(branch_ids) = 0)))`
- Check `role_grant_requests_check1`: `CHECK (((status = 'pending'::text) = (decided_at IS NULL)))`
- Check `role_grant_requests_check2`: `CHECK (((status = 'approved'::text) = (user_role_id IS NOT NULL)))`
- Check `role_grant_requests_check3`: `CHECK (((status = 'rejected'::text) = (decision_reason IS NOT NULL)))`
- Check `role_grant_requests_check4`: `CHECK (((status = 'invalidated'::text) = (invalidation_cause IS NOT NULL)))`
- Check `role_grant_requests_check5`: `CHECK (((status <> ALL (ARRAY['approved'::text, 'rejected'::text, 'cancelled'::text])) OR (decided_by IS NOT NULL)))`
- Check `role_grant_requests_decision_reason_check`: `CHECK (((length(btrim(decision_reason)) >= 1) AND (length(btrim(decision_reason)) <= 500)))`
- Check `role_grant_requests_invalidation_cause_check`: `CHECK ((invalidation_cause = ANY (ARRAY['role_changed'::text, 'requester_not_entitled'::text, 'target_removed'::text, 'branch_removed'::text, 'recovery'::text, 'acceptance_check_failed'::text])))`
- Check `role_grant_requests_role_version_check`: `CHECK ((role_version >= 1))`
- Check `role_grant_requests_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text, 'invalidated'::text])))`
- Check `role_grant_requests_triggers_check`: `CHECK ((((cardinality(triggers) >= 1) AND (cardinality(triggers) <= 3)) AND (triggers <@ ARRAY['A'::text, 'B'::text, 'C'::text])))`
- Index `role_grant_requests_pending_idx`: `btree (tenant_id, role_id) WHERE (status = 'pending'::text)`
- Index `role_grant_requests_target_idx`: `btree (tenant_id, target_user_id)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_guard_role_grant_request`: `BEFORE DELETE OR UPDATE ON public.role_grant_requests FOR EACH ROW EXECUTE FUNCTION app.guard_role_grant_request()`
- `b_bind_grant_request_account`: `BEFORE INSERT OR UPDATE ON public.role_grant_requests FOR EACH ROW EXECUTE FUNCTION app.bind_grant_request_account()`

### `second_admin_requests`

Second-administrator requests (design 11.11, 11.12 G). Written only by the owner-only functions.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column              | Type                       | Null | Default        |
| ------------------- | -------------------------- | ---- | -------------- |
| `id`                | `uuid`                     | no   | `uuidv7()`     |
| `tenant_id`         | `uuid`                     | no   |                |
| `requested_by`      | `uuid`                     | no   |                |
| `email`             | `text`                     | no   |                |
| `display_name`      | `text`                     | no   |                |
| `status`            | `text`                     | no   | `'open'::text` |
| `created_at`        | `timestamp with time zone` | no   | `now()`        |
| `expires_at`        | `timestamp with time zone` | no   |                |
| `recipient_user_id` | `uuid`                     | yes  |                |
| `fulfilled_by`      | `uuid`                     | yes  |                |
| `fulfilled_at`      | `timestamp with time zone` | yes  |                |
| `invitation_id`     | `uuid`                     | yes  |                |
| `user_role_id`      | `uuid`                     | yes  |                |
| `closed_at`         | `timestamp with time zone` | yes  |                |

Constraints and indexes:

- Primary key `second_admin_requests_pkey`: `PRIMARY KEY (id)`
- Unique `second_admin_requests_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `second_admin_requests_fulfilled_by_fkey`: `FOREIGN KEY (fulfilled_by) REFERENCES platform_users(id)`
- Foreign key `second_admin_requests_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `second_admin_requests_tenant_id_invitation_id_fkey`: `FOREIGN KEY (tenant_id, invitation_id) REFERENCES invitations(tenant_id, id)`
- Foreign key `second_admin_requests_tenant_id_recipient_user_id_fkey`: `FOREIGN KEY (tenant_id, recipient_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `second_admin_requests_tenant_id_requested_by_fkey`: `FOREIGN KEY (tenant_id, requested_by) REFERENCES users(tenant_id, id)`
- Check `second_admin_requests_check`: `CHECK ((expires_at > created_at))`
- Check `second_admin_requests_check1`: `CHECK (((status = ANY (ARRAY['open'::text, 'cancelled'::text, 'expired'::text])) = (fulfilled_at IS NULL)))`
- Check `second_admin_requests_check2`: `CHECK (((fulfilled_at IS NULL) OR ((fulfilled_by IS NOT NULL) AND (invitation_id IS NOT NULL) AND (user_role_id IS NOT NULL) AND (recipient_user_id IS NOT NULL))))`
- Check `second_admin_requests_check3`: `CHECK (((status = ANY (ARRAY['open'::text, 'fulfilled'::text])) = (closed_at IS NULL)))`
- Check `second_admin_requests_display_name_check`: `CHECK (((length(btrim(display_name)) >= 1) AND (length(btrim(display_name)) <= 200)))`
- Check `second_admin_requests_email_check`: `CHECK (((email ~~ '%_@_%'::text) AND (length(email) <= 320)))`
- Check `second_admin_requests_status_check`: `CHECK ((status = ANY (ARRAY['open'::text, 'fulfilled'::text, 'completed'::text, 'cancelled'::text, 'expired'::text, 'void'::text])))`
- Index `second_admin_requests_one_active_idx`: `btree (tenant_id) WHERE (status = ANY (ARRAY['open'::text, 'fulfilled'::text]))`
- Index `second_admin_requests_recipient_idx`: `btree (tenant_id, recipient_user_id)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `second_admin_requests_guard`: `BEFORE DELETE OR UPDATE ON public.second_admin_requests FOR EACH ROW EXECUTE FUNCTION app.guard_second_admin_request()`

### `account_action_requests`

Gated account actions (design 11.13, 11.16, 11.17). Written only by the owner-only functions; immutable apart from the decision. No direct runtime read (U-18: the target must not see a pending containment request).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                 | Type                       | Null | Default           |
| ---------------------- | -------------------------- | ---- | ----------------- |
| `id`                   | `uuid`                     | no   | `uuidv7()`        |
| `tenant_id`            | `uuid`                     | no   |                   |
| `actor_user_id`        | `uuid`                     | no   |                   |
| `target_user_id`       | `uuid`                     | no   |                   |
| `action`               | `text`                     | no   |                   |
| `change`               | `jsonb`                    | no   | `'{}'::jsonb`     |
| `target_rights_digest` | `bytea`                    | no   |                   |
| `status`               | `text`                     | no   | `'pending'::text` |
| `requested_at`         | `timestamp with time zone` | no   | `now()`           |
| `decided_by`           | `uuid`                     | yes  |                   |
| `decided_at`           | `timestamp with time zone` | yes  |                   |
| `decision_reason`      | `text`                     | yes  |                   |
| `invalidation_cause`   | `text`                     | yes  |                   |

Constraints and indexes:

- Primary key `account_action_requests_pkey`: `PRIMARY KEY (id)`
- Unique `account_action_requests_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `account_action_requests_tenant_id_actor_user_id_fkey`: `FOREIGN KEY (tenant_id, actor_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `account_action_requests_tenant_id_decided_by_fkey`: `FOREIGN KEY (tenant_id, decided_by) REFERENCES users(tenant_id, id)`
- Foreign key `account_action_requests_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `account_action_requests_tenant_id_target_user_id_fkey`: `FOREIGN KEY (tenant_id, target_user_id) REFERENCES users(tenant_id, id)`
- Check `account_action_requests_action_check`: `CHECK ((action = ANY (ARRAY['reactivate'::text, 'change_email'::text, 'reset_authenticator'::text, 'unlink_google'::text, 'clear_protection'::text, 'contain_disable'::text, 'contain_revoke_sessions'::text, 'contain_revoke_devices'::text])))`
- Check `account_action_requests_change_check`: `CHECK ((jsonb_typeof(change) = 'object'::text))`
- Check `account_action_requests_check`: `CHECK (((status = 'pending'::text) = (decided_at IS NULL)))`
- Check `account_action_requests_check1`: `CHECK (((status = 'rejected'::text) = (decision_reason IS NOT NULL)))`
- Check `account_action_requests_check2`: `CHECK (((status = 'invalidated'::text) = (invalidation_cause IS NOT NULL)))`
- Check `account_action_requests_check3`: `CHECK (((status <> ALL (ARRAY['approved'::text, 'rejected'::text, 'cancelled'::text])) OR (decided_by IS NOT NULL)))`
- Check `account_action_requests_decision_reason_check`: `CHECK (((length(btrim(decision_reason)) >= 1) AND (length(btrim(decision_reason)) <= 500)))`
- Check `account_action_requests_invalidation_cause_check`: `CHECK ((invalidation_cause = ANY (ARRAY['digest_changed'::text, 'recovery'::text])))`
- Check `account_action_requests_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text, 'invalidated'::text])))`
- Check `account_action_requests_target_rights_digest_check`: `CHECK ((length(target_rights_digest) = 32))`
- Index `account_action_requests_pending_idx`: `btree (tenant_id, target_user_id) WHERE (status = 'pending'::text)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `account_action_requests_guard`: `BEFORE DELETE OR UPDATE ON public.account_action_requests FOR EACH ROW EXECUTE FUNCTION app.guard_account_action_request()`

### `recovery_restrictions`

Cumulative recovery-actor restrictions (design 11.17). Written only by owner-only functions; immutable apart from clearance.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                      | Type                       | Null | Default    |
| --------------------------- | -------------------------- | ---- | ---------- |
| `id`                        | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`                 | `uuid`                     | no   |            |
| `target_user_id`            | `uuid`                     | no   |            |
| `actor_user_id`             | `uuid`                     | no   |            |
| `account_action_request_id` | `uuid`                     | yes  |            |
| `action`                    | `text`                     | no   |            |
| `created_at`                | `timestamp with time zone` | no   | `now()`    |
| `baseline_epoch`            | `bigint`                   | no   |            |
| `cleared_at`                | `timestamp with time zone` | yes  |            |
| `cleared_by_auth_event_id`  | `uuid`                     | yes  |            |

Constraints and indexes:

- Primary key `recovery_restrictions_pkey`: `PRIMARY KEY (id)`
- Unique `recovery_restrictions_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `recovery_restrictions_tenant_id_account_action_request_id_fkey`: `FOREIGN KEY (tenant_id, account_action_request_id) REFERENCES account_action_requests(tenant_id, id)`
- Foreign key `recovery_restrictions_tenant_id_actor_user_id_fkey`: `FOREIGN KEY (tenant_id, actor_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `recovery_restrictions_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `recovery_restrictions_tenant_id_target_user_id_fkey`: `FOREIGN KEY (tenant_id, target_user_id) REFERENCES users(tenant_id, id)`
- Check `recovery_restrictions_action_check`: `CHECK ((action = ANY (ARRAY['reactivate'::text, 'change_email'::text, 'reset_authenticator'::text, 'unlink_google'::text])))`
- Check `recovery_restrictions_baseline_epoch_check`: `CHECK ((baseline_epoch >= 0))`
- Check `recovery_restrictions_check`: `CHECK (((cleared_at IS NULL) = (cleared_by_auth_event_id IS NULL)))`
- Index `recovery_restrictions_active_idx`: `btree (tenant_id, target_user_id) WHERE (cleared_at IS NULL)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `recovery_restrictions_clearance`: `AFTER INSERT ON public.recovery_restrictions FOR EACH ROW EXECUTE FUNCTION app.clearance_on_restriction()`
- `recovery_restrictions_guard`: `BEFORE DELETE OR UPDATE ON public.recovery_restrictions FOR EACH ROW EXECUTE FUNCTION app.guard_recovery_restriction()`

### `clearance_attempts`

Recovery clearance attempts (design 11.17). Written only by owner functions; only the status and closed_at change, once, and the session when rotation replaces it.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                      | Type                       | Null | Default           |
| --------------------------- | -------------------------- | ---- | ----------------- |
| `id`                        | `uuid`                     | no   | `uuidv7()`        |
| `tenant_id`                 | `uuid`                     | no   |                   |
| `target_user_id`            | `uuid`                     | no   |                   |
| `auth_event_id`             | `uuid`                     | no   |                   |
| `session_id`                | `uuid`                     | no   |                   |
| `restriction_ids`           | `uuid[]`                   | no   |                   |
| `email_changed_by_recovery` | `boolean`                  | no   |                   |
| `credential_epoch`          | `bigint`                   | no   |                   |
| `status`                    | `text`                     | no   | `'pending'::text` |
| `created_at`                | `timestamp with time zone` | no   | `now()`           |
| `expires_at`                | `timestamp with time zone` | no   |                   |
| `closed_at`                 | `timestamp with time zone` | yes  |                   |

Constraints and indexes:

- Primary key `clearance_attempts_pkey`: `PRIMARY KEY (id)`
- Unique `clearance_attempts_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `clearance_attempts_tenant_id_auth_event_id_fkey`: `FOREIGN KEY (tenant_id, auth_event_id) REFERENCES authentication_events(tenant_id, id)`
- Foreign key `clearance_attempts_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `clearance_attempts_tenant_id_session_id_fkey`: `FOREIGN KEY (tenant_id, session_id) REFERENCES sessions(tenant_id, id)`
- Foreign key `clearance_attempts_tenant_id_target_user_id_fkey`: `FOREIGN KEY (tenant_id, target_user_id) REFERENCES users(tenant_id, id)`
- Check `clearance_attempts_check`: `CHECK ((expires_at > created_at))`
- Check `clearance_attempts_check1`: `CHECK (((status = 'pending'::text) = (closed_at IS NULL)))`
- Check `clearance_attempts_credential_epoch_check`: `CHECK ((credential_epoch >= 0))`
- Check `clearance_attempts_restriction_ids_check`: `CHECK ((cardinality(restriction_ids) >= 1))`
- Check `clearance_attempts_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'completed'::text, 'invalidated'::text, 'expired'::text, 'cancelled'::text])))`
- Index `clearance_attempts_pending_idx`: `btree (tenant_id, target_user_id) WHERE (status = 'pending'::text)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `clearance_attempts_close_tokens`: `AFTER UPDATE OF status ON public.clearance_attempts FOR EACH ROW WHEN (((old.status = 'pending'::text) AND (new.status <> 'pending'::text))) EXECUTE FUNCTION app.clearance_close_tokens()`
- `clearance_attempts_guard`: `BEFORE DELETE OR UPDATE ON public.clearance_attempts FOR EACH ROW EXECUTE FUNCTION app.guard_clearance_record()`

### `idempotency_keys`

Idempotency keys of create operations (IMP-123, KL-70): per company, person and operation, the request fingerprint, the in-flight lease, and the 2xx answer sealed by the API (never in clear). Kept 24 hours.

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (expires_at, idempotency_key, locked_until, operation, request_hash, status, tenant_id, user_id), UPDATE (locked_until, response_sealed, response_status, status); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type                       | Null | Default | Description                                                                                                                             |
| ----------------- | -------------------------- | ---- | ------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `tenant_id`       | `uuid`                     | no   |         |                                                                                                                                         |
| `user_id`         | `uuid`                     | no   |         |                                                                                                                                         |
| `operation`       | `text`                     | no   |         |                                                                                                                                         |
| `idempotency_key` | `text`                     | no   |         |                                                                                                                                         |
| `request_hash`    | `bytea`                    | no   |         | SHA-256 over the method, path and body, computed by the API.                                                                            |
| `status`          | `text`                     | no   |         |                                                                                                                                         |
| `response_status` | `smallint`                 | yes  |         |                                                                                                                                         |
| `response_sealed` | `bytea`                    | yes  |         | The stored answer (headers and body), sealed with the API field cipher; the company, person, operation and key are its associated data. |
| `locked_until`    | `timestamp with time zone` | yes  |         | The in-flight lease (5 minutes); after it the same request may take the key over.                                                       |
| `created_at`      | `timestamp with time zone` | no   | `now()` |                                                                                                                                         |
| `expires_at`      | `timestamp with time zone` | no   |         |                                                                                                                                         |

Constraints and indexes:

- Primary key `idempotency_keys_pkey`: `PRIMARY KEY (tenant_id, user_id, operation, idempotency_key)`
- Foreign key `idempotency_keys_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `idempotency_keys_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check `idempotency_keys_check`: `CHECK ( CASE status WHEN 'in_progress'::text THEN ((response_status IS NULL) AND (response_sealed IS NULL) AND (locked_until IS NOT NULL)) ELSE ((response_status IS NOT NULL) AND (response_sealed IS NOT NULL) AND (locked_until IS NULL)) END)`
- Check `idempotency_keys_check1`: `CHECK ((expires_at > created_at))`
- Check `idempotency_keys_idempotency_key_check`: `CHECK ((idempotency_key ~ '^[!-~]{1,100}$'::text))`
- Check `idempotency_keys_operation_check`: `CHECK ((operation ~ '^[a-z][A-Za-z0-9]{0,99}$'::text))`
- Check `idempotency_keys_request_hash_check`: `CHECK ((octet_length(request_hash) = 32))`
- Check `idempotency_keys_response_sealed_check`: `CHECK ((octet_length(response_sealed) <= 2097152))`
- Check `idempotency_keys_response_status_check`: `CHECK (((response_status >= 200) AND (response_status <= 299)))`
- Check `idempotency_keys_status_check`: `CHECK ((status = ANY (ARRAY['in_progress'::text, 'completed'::text])))`
- Index `idempotency_keys_expiry_idx`: `btree (tenant_id, expires_at)`

Row-level security policies:

- `idempotency_keys_own` (restrictive, ALL, to acube_app); using `(user_id = ( SELECT app.current_user_id() AS current_user_id))`; with check `(user_id = ( SELECT app.current_user_id() AS current_user_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

## People

### `employees`

Employee records. employee_code is unique across the platform (BR-AUTH-004) and issued by app.next_employee_code().

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                       | Type                       | Null | Default          | Description                                                                                                               |
| ---------------------------- | -------------------------- | ---- | ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `id`                         | `uuid`                     | no   | `uuidv7()`       |                                                                                                                           |
| `tenant_id`                  | `uuid`                     | no   |                  |                                                                                                                           |
| `user_id`                    | `uuid`                     | yes  |                  |                                                                                                                           |
| `employee_code`              | `text`                     | no   |                  |                                                                                                                           |
| `first_name`                 | `text`                     | no   |                  |                                                                                                                           |
| `middle_name`                | `text`                     | yes  |                  |                                                                                                                           |
| `last_name`                  | `text`                     | no   |                  |                                                                                                                           |
| `preferred_name`             | `text`                     | yes  |                  |                                                                                                                           |
| `work_email`                 | `text`                     | yes  |                  |                                                                                                                           |
| `mobile_phone`               | `text`                     | yes  |                  |                                                                                                                           |
| `birth_date`                 | `date`                     | yes  |                  |                                                                                                                           |
| `joining_date`               | `date`                     | no   |                  |                                                                                                                           |
| `status`                     | `text`                     | no   | `'active'::text` |                                                                                                                           |
| `exit_date`                  | `date`                     | yes  |                  |                                                                                                                           |
| `created_at`                 | `timestamp with time zone` | no   | `now()`          |                                                                                                                           |
| `updated_at`                 | `timestamp with time zone` | no   | `now()`          |                                                                                                                           |
| `gender`                     | `text`                     | yes  |                  | Optional personal data: female, male or other (IMP-097). Shown with the record; used for professional-tax women's tables. |
| `personal_email`             | `text`                     | yes  |                  | Personal data (IMP-142): the employee's own email; the employee edits it.                                                 |
| `current_address`            | `text`                     | yes  |                  | Personal data (IMP-142): where the employee lives now, without city and PIN; the employee edits it.                       |
| `current_city`               | `text`                     | yes  |                  | Personal data (IMP-142): the current address's city; the employee edits it.                                               |
| `current_pin`                | `text`                     | yes  |                  | Personal data (IMP-142): the current address's six-digit PIN code; the employee edits it.                                 |
| `permanent_address`          | `text`                     | yes  |                  | Personal data (IMP-142): the permanent address, without city and PIN; HR-owned.                                           |
| `permanent_city`             | `text`                     | yes  |                  | Personal data (IMP-142): the permanent address's city; HR-owned.                                                          |
| `permanent_pin`              | `text`                     | yes  |                  | Personal data (IMP-142): the permanent address's six-digit PIN code; HR-owned.                                            |
| `emergency_contact_name`     | `text`                     | yes  |                  | Personal data (IMP-142): who to call in an emergency; the employee edits it.                                              |
| `emergency_contact_relation` | `text`                     | yes  |                  | Personal data (IMP-142): the emergency contact's relation to the employee.                                                |
| `emergency_contact_phone`    | `text`                     | yes  |                  | Personal data (IMP-142): the emergency contact's phone.                                                                   |

Constraints and indexes:

- Primary key `employees_pkey`: `PRIMARY KEY (id)`
- Unique `employees_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `employees_tenant_id_user_id_key`: `UNIQUE (tenant_id, user_id)`
- Foreign key `employees_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `employees_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id)`
- Check `employees_check1`: `CHECK (((exit_date IS NULL) OR (exit_date >= joining_date)))`
- Check `employees_check2`: `CHECK (((birth_date IS NULL) OR (birth_date < joining_date)))`
- Check `employees_current_address_check`: `CHECK (((length(btrim(current_address)) >= 1) AND (length(btrim(current_address)) <= 500)))`
- Check `employees_current_city_check`: `CHECK (((length(btrim(current_city)) >= 1) AND (length(btrim(current_city)) <= 100)))`
- Check `employees_current_pin_check`: `CHECK ((current_pin ~ '^[1-9][0-9]{5}$'::text))`
- Check `employees_emergency_contact_name_check`: `CHECK (((length(btrim(emergency_contact_name)) >= 1) AND (length(btrim(emergency_contact_name)) <= 200)))`
- Check `employees_emergency_contact_phone_check`: `CHECK ((emergency_contact_phone ~ '^\+?[0-9 ()-]{6,20}$'::text))`
- Check `employees_emergency_contact_relation_check`: `CHECK (((length(btrim(emergency_contact_relation)) >= 1) AND (length(btrim(emergency_contact_relation)) <= 50)))`
- Check `employees_employee_code_check`: `CHECK ((employee_code ~ '^[A-Z][A-Z0-9]{1,9}-[0-9]{6}$'::text))`
- Check `employees_exit_date_check`: `CHECK ((((status <> 'exited'::text) OR (exit_date IS NOT NULL)) AND ((exit_date IS NULL) OR (status = ANY (ARRAY['on_notice'::text, 'exited'::text])))))`
- Check `employees_first_name_check`: `CHECK (((length(btrim(first_name)) >= 1) AND (length(btrim(first_name)) <= 100)))`
- Check `employees_gender_check`: `CHECK ((gender = ANY (ARRAY['female'::text, 'male'::text, 'other'::text])))`
- Check `employees_last_name_check`: `CHECK (((length(btrim(last_name)) >= 1) AND (length(btrim(last_name)) <= 100)))`
- Check `employees_middle_name_check`: `CHECK ((length(middle_name) <= 100))`
- Check `employees_mobile_phone_check`: `CHECK ((mobile_phone ~ '^\+?[0-9 ()-]{6,20}$'::text))`
- Check `employees_permanent_address_check`: `CHECK (((length(btrim(permanent_address)) >= 1) AND (length(btrim(permanent_address)) <= 500)))`
- Check `employees_permanent_city_check`: `CHECK (((length(btrim(permanent_city)) >= 1) AND (length(btrim(permanent_city)) <= 100)))`
- Check `employees_permanent_pin_check`: `CHECK ((permanent_pin ~ '^[1-9][0-9]{5}$'::text))`
- Check `employees_personal_email_check`: `CHECK (((personal_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'::text) AND (length(personal_email) <= 320)))`
- Check `employees_preferred_name_check`: `CHECK ((length(preferred_name) <= 100))`
- Check `employees_status_check`: `CHECK ((status = ANY (ARRAY['onboarding'::text, 'probation'::text, 'active'::text, 'on_notice'::text, 'exited'::text])))`
- Check `employees_work_email_check`: `CHECK (((work_email ~~ '%_@_%'::text) AND (length(work_email) <= 320)))`
- Index `employees_code_key`: `btree (employee_code)`
- Index `employees_name_idx`: `btree (tenant_id, lower(last_name), lower(first_name))`
- Index `employees_status_idx`: `btree (tenant_id, status)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `employees_updated_at`: `BEFORE UPDATE ON public.employees FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`
- `zz_guard_identity`: `BEFORE INSERT OR UPDATE ON public.employees FOR EACH ROW EXECUTE FUNCTION app.guard_employee_identity()`

### `employee_positions`

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                 | Type                       | Null | Default    |
| ---------------------- | -------------------------- | ---- | ---------- |
| `id`                   | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`            | `uuid`                     | no   |            |
| `employee_id`          | `uuid`                     | no   |            |
| `effective_from`       | `date`                     | no   |            |
| `effective_to`         | `date`                     | yes  |            |
| `branch_id`            | `uuid`                     | no   |            |
| `department_id`        | `uuid`                     | no   |            |
| `designation_id`       | `uuid`                     | no   |            |
| `reporting_manager_id` | `uuid`                     | yes  |            |
| `created_at`           | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `employee_positions_pkey`: `PRIMARY KEY (id)`
- Unique `employee_positions_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `employee_positions_tenant_id_branch_id_fkey`: `FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)`
- Foreign key `employee_positions_tenant_id_department_id_fkey`: `FOREIGN KEY (tenant_id, department_id) REFERENCES departments(tenant_id, id)`
- Foreign key `employee_positions_tenant_id_designation_id_fkey`: `FOREIGN KEY (tenant_id, designation_id) REFERENCES designations(tenant_id, id)`
- Foreign key `employee_positions_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `employee_positions_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `employee_positions_tenant_id_reporting_manager_id_fkey`: `FOREIGN KEY (tenant_id, reporting_manager_id) REFERENCES employees(tenant_id, id)`
- Exclusion `employee_positions_tenant_id_employee_id_daterange_excl`: `EXCLUDE USING gist (tenant_id WITH =, employee_id WITH =, daterange(effective_from, effective_to, '[)'::text) WITH &&)`
- Check `employee_positions_check`: `CHECK (((effective_to IS NULL) OR (effective_to > effective_from)))`
- Check `employee_positions_check1`: `CHECK ((reporting_manager_id IS DISTINCT FROM employee_id))`
- Index `employee_positions_branch_idx`: `btree (tenant_id, branch_id) WHERE (effective_to IS NULL)`
- Index `employee_positions_department_idx`: `btree (tenant_id, department_id)`
- Index `employee_positions_designation_idx`: `btree (tenant_id, designation_id)`
- Index `employee_positions_manager_idx`: `btree (tenant_id, reporting_manager_id) WHERE (effective_to IS NULL)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `employee_bank_accounts`

Sensitive. Account numbers are stored only as application-encrypted ciphertext.

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT, SELECT; `acube_app` UPDATE (is_primary); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                      | Type                       | Null | Default    | Description                                                                        |
| --------------------------- | -------------------------- | ---- | ---------- | ---------------------------------------------------------------------------------- |
| `id`                        | `uuid`                     | no   | `uuidv7()` |                                                                                    |
| `tenant_id`                 | `uuid`                     | no   |            |                                                                                    |
| `employee_id`               | `uuid`                     | no   |            |                                                                                    |
| `account_holder_name`       | `text`                     | no   |            |                                                                                    |
| `account_number_ciphertext` | `bytea`                    | no   |            |                                                                                    |
| `account_number_last4`      | `text`                     | no   |            |                                                                                    |
| `ifsc`                      | `text`                     | no   |            |                                                                                    |
| `is_primary`                | `boolean`                  | no   | `false`    |                                                                                    |
| `verified_at`               | `timestamp with time zone` | yes  |            |                                                                                    |
| `created_at`                | `timestamp with time zone` | no   | `now()`    |                                                                                    |
| `updated_at`                | `timestamp with time zone` | no   | `now()`    |                                                                                    |
| `bank_name`                 | `text`                     | yes  |            | The bank's name as the employee gave it (IMP-142); null for accounts added before. |
| `branch_name`               | `text`                     | yes  |            | The bank branch, optional (IMP-142).                                               |
| `account_type`              | `text`                     | yes  |            | savings, current or salary (IMP-142); null for accounts added before.              |

Constraints and indexes:

- Primary key `employee_bank_accounts_pkey`: `PRIMARY KEY (id)`
- Unique `employee_bank_accounts_owner_key`: `UNIQUE (tenant_id, id, employee_id)`
- Unique `employee_bank_accounts_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `employee_bank_accounts_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `employee_bank_accounts_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `employee_bank_accounts_account_holder_name_check`: `CHECK (((length(btrim(account_holder_name)) >= 1) AND (length(btrim(account_holder_name)) <= 200)))`
- Check `employee_bank_accounts_account_number_last4_check`: `CHECK ((account_number_last4 ~ '^[0-9]{4}$'::text))`
- Check `employee_bank_accounts_account_type_check`: `CHECK ((account_type = ANY (ARRAY['savings'::text, 'current'::text, 'salary'::text])))`
- Check `employee_bank_accounts_bank_name_check`: `CHECK (((length(btrim(bank_name)) >= 1) AND (length(btrim(bank_name)) <= 100)))`
- Check `employee_bank_accounts_branch_name_check`: `CHECK (((length(btrim(branch_name)) >= 1) AND (length(btrim(branch_name)) <= 100)))`
- Check `employee_bank_accounts_ifsc_check`: `CHECK ((ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'::text))`
- Index `employee_bank_accounts_employee_idx`: `btree (tenant_id, employee_id)`
- Index `employee_bank_accounts_primary_key`: `btree (tenant_id, employee_id) WHERE is_primary`

Row-level security policies:

- `bank_scope_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_covers_employee('employees.bank.manage'::text, employee_id)`
- `bank_scope_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_covers_employee('employees.bank.view'::text, employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id) OR (EXISTS ( SELECT 1 FROM employees e WHERE ((e.tenant_id = employee_bank_accounts.tenant_id) AND (e.id = employee_bank_accounts.employee_id) AND (e.user_id = ( SELECT app.current_user_id() AS current_user_id))))))`
- `bank_scope_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_covers_employee('employees.bank.manage'::text, employee_id)`; with check `app.bound_user_covers_employee('employees.bank.manage'::text, employee_id)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `employee_bank_accounts_updated_at`: `BEFORE UPDATE ON public.employee_bank_accounts FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `employee_tax_ids`

Sensitive. The PAN is stored only as application-sealed ciphertext; the last five characters for display (IMP-096).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT, SELECT; `acube_app` UPDATE (pan_ciphertext, pan_last5, pan_status); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column           | Type                       | Null | Default             |
| ---------------- | -------------------------- | ---- | ------------------- |
| `tenant_id`      | `uuid`                     | no   |                     |
| `employee_id`    | `uuid`                     | no   |                     |
| `pan_ciphertext` | `bytea`                    | no   |                     |
| `pan_last5`      | `text`                     | no   |                     |
| `pan_status`     | `text`                     | no   | `'operative'::text` |
| `created_at`     | `timestamp with time zone` | no   | `now()`             |
| `updated_at`     | `timestamp with time zone` | no   | `now()`             |

Constraints and indexes:

- Primary key `employee_tax_ids_pkey`: `PRIMARY KEY (tenant_id, employee_id)`
- Foreign key `employee_tax_ids_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `employee_tax_ids_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `employee_tax_ids_pan_ciphertext_check`: `CHECK (((octet_length(pan_ciphertext) >= 16) AND (octet_length(pan_ciphertext) <= 512)))`
- Check `employee_tax_ids_pan_last5_check`: `CHECK ((pan_last5 ~ '^[0-9]{4}[A-Z]$'::text))`
- Check `employee_tax_ids_pan_status_check`: `CHECK ((pan_status = ANY (ARRAY['operative'::text, 'inoperative'::text])))`

Row-level security policies:

- `tax_ids_scope_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_covers_employee('employees.bank.manage'::text, employee_id)`
- `tax_ids_scope_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_covers_employee('employees.bank.view'::text, employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id))`
- `tax_ids_scope_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_covers_employee('employees.bank.manage'::text, employee_id)`; with check `app.bound_user_covers_employee('employees.bank.manage'::text, employee_id)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `employee_tax_ids_updated_at`: `BEFORE UPDATE ON public.employee_tax_ids FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `employee_pt_exemptions`

Sensitive. The professional-tax exemption class a state's law may exempt; may reveal a disability (IMP-099).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` DELETE, INSERT, SELECT; `acube_app` UPDATE (class); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column        | Type                       | Null | Default |
| ------------- | -------------------------- | ---- | ------- |
| `tenant_id`   | `uuid`                     | no   |         |
| `employee_id` | `uuid`                     | no   |         |
| `class`       | `text`                     | no   |         |
| `created_at`  | `timestamp with time zone` | no   | `now()` |
| `updated_at`  | `timestamp with time zone` | no   | `now()` |

Constraints and indexes:

- Primary key `employee_pt_exemptions_pkey`: `PRIMARY KEY (tenant_id, employee_id)`
- Foreign key `employee_pt_exemptions_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `employee_pt_exemptions_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `employee_pt_exemptions_class_check`: `CHECK ((class = ANY (ARRAY['armed_forces'::text, 'disability'::text, 'disability_guardian'::text])))`

Row-level security policies:

- `pt_exemptions_scope_delete` (restrictive, DELETE, to acube_app); using `app.bound_user_covers_employee('employees.bank.manage'::text, employee_id)`
- `pt_exemptions_scope_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_covers_employee('employees.bank.manage'::text, employee_id)`
- `pt_exemptions_scope_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_covers_employee('employees.bank.view'::text, employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id))`
- `pt_exemptions_scope_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_covers_employee('employees.bank.manage'::text, employee_id)`; with check `app.bound_user_covers_employee('employees.bank.manage'::text, employee_id)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `employee_pt_exemptions_updated_at`: `BEFORE UPDATE ON public.employee_pt_exemptions FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `files`

- **Row-level security:** yes
- **Data class:** Personal (contents may be Sensitive)
- **Grants:** `acube_app` INSERT (checksum_sha256, content_type, id, object_key, original_name, purpose, size_bytes, tenant_id), UPDATE (rejection_reason, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default           | Description                                                                                                                   |
| --------------------- | -------------------------- | ---- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `id`                  | `uuid`                     | no   | `uuidv7()`        |                                                                                                                               |
| `tenant_id`           | `uuid`                     | no   |                   |                                                                                                                               |
| `object_key`          | `text`                     | no   |                   |                                                                                                                               |
| `purpose`             | `text`                     | no   |                   |                                                                                                                               |
| `original_name`       | `text`                     | no   |                   |                                                                                                                               |
| `content_type`        | `text`                     | no   |                   |                                                                                                                               |
| `size_bytes`          | `bigint`                   | no   |                   |                                                                                                                               |
| `checksum_sha256`     | `bytea`                    | yes  |                   |                                                                                                                               |
| `status`              | `text`                     | no   | `'pending'::text` |                                                                                                                               |
| `uploaded_by_user_id` | `uuid`                     | yes  |                   |                                                                                                                               |
| `created_at`          | `timestamp with time zone` | no   | `now()`           |                                                                                                                               |
| `updated_at`          | `timestamp with time zone` | no   | `now()`           |                                                                                                                               |
| `rejection_reason`    | `text`                     | yes  |                   | Why a file was rejected when its upload was completed (IMP-119): type_mismatch, infected, size_mismatch or checksum_mismatch. |

Constraints and indexes:

- Primary key `files_pkey`: `PRIMARY KEY (id)`
- Unique `files_object_key_key`: `UNIQUE (object_key)`
- Unique `files_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `files_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `files_tenant_id_uploaded_by_user_id_fkey`: `FOREIGN KEY (tenant_id, uploaded_by_user_id) REFERENCES users(tenant_id, id)`
- Check `files_check`: `CHECK ((object_key ~~ (('tenants/'::text \|\| (tenant_id)::text) \|\| '/%'::text)))`
- Check `files_checksum_sha256_check`: `CHECK ((octet_length(checksum_sha256) = 32))`
- Check `files_content_type_check`: `CHECK (((length(content_type) >= 3) AND (length(content_type) <= 255)))`
- Check `files_key_from_ids`: `CHECK ((object_key = ((((('tenants/'::text \|\| (tenant_id)::text) \|\| '/'::text) \|\| purpose) \|\| '/'::text) \|\| (id)::text)))`
- Check `files_object_key_check`: `CHECK ((object_key ~~ 'tenants/%'::text))`
- Check `files_original_name_check`: `CHECK (((length(original_name) >= 1) AND (length(original_name) <= 255)))`
- Check `files_purpose_check`: `CHECK ((purpose ~ '^[a-z][a-z_]{1,49}$'::text))`
- Check `files_rejection_reason`: `CHECK (((status = 'rejected'::text) = (rejection_reason IS NOT NULL)))`
- Check `files_rejection_reason_check`: `CHECK ((rejection_reason = ANY (ARRAY['type_mismatch'::text, 'infected'::text, 'size_mismatch'::text, 'checksum_mismatch'::text])))`
- Check `files_size_bytes_check`: `CHECK ((size_bytes >= 0))`
- Check `files_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'ready'::text, 'rejected'::text, 'deleted'::text])))`
- Index `files_uploader_idx`: `btree (tenant_id, uploaded_by_user_id)`

Row-level security policies:

- `files_insert` (restrictive, INSERT, to acube_app); with check `(uploaded_by_user_id = app.current_user_id())`
- `files_select` (restrictive, SELECT, to acube_app); using `((uploaded_by_user_id = app.current_user_id()) OR app.bound_user_reads_file(purpose, id))`
- `files_update` (restrictive, UPDATE, to acube_app); using `(uploaded_by_user_id = app.current_user_id())`; with check `(uploaded_by_user_id = app.current_user_id())`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `files_guard`: `BEFORE INSERT OR UPDATE ON public.files FOR EACH ROW EXECUTE FUNCTION app.files_guard()`
- `files_no_delete`: `BEFORE DELETE ON public.files FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `files_no_truncate`: `BEFORE TRUNCATE ON public.files FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `files_updated_at`: `BEFORE UPDATE ON public.files FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`
- `files_verify`: `BEFORE INSERT OR UPDATE ON public.files FOR EACH ROW EXECUTE FUNCTION app.files_check()`

### `employee_documents`

An employee's document: a file of purpose employee_document, its type and review status (IMP-119). Sensitive; never deleted while BR-DATA-001 is open.

- **Row-level security:** yes
- **Data class:** Personal (contents may be Sensitive)
- **Grants:** `acube_app` INSERT (document_type, employee_id, file_id, tenant_id), UPDATE (review_note, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column          | Type                       | Null | Default                  | Description                                                                                                              |
| --------------- | -------------------------- | ---- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `id`            | `uuid`                     | no   | `uuidv7()`               |                                                                                                                          |
| `tenant_id`     | `uuid`                     | no   |                          |                                                                                                                          |
| `employee_id`   | `uuid`                     | no   |                          |                                                                                                                          |
| `file_id`       | `uuid`                     | no   |                          |                                                                                                                          |
| `document_type` | `text`                     | no   |                          |                                                                                                                          |
| `created_at`    | `timestamp with time zone` | no   | `now()`                  |                                                                                                                          |
| `status`        | `text`                     | no   | `'pending_review'::text` | pending_review (uploaded by the employee, or by a manager on their own record), verified or rejected (with review_note). |
| `uploaded_by`   | `uuid`                     | yes  |                          |                                                                                                                          |
| `verified_by`   | `uuid`                     | yes  |                          | Who verified or rejected the document; never the employee it belongs to.                                                 |
| `verified_at`   | `timestamp with time zone` | yes  |                          |                                                                                                                          |
| `review_note`   | `text`                     | yes  |                          |                                                                                                                          |

Constraints and indexes:

- Primary key `employee_documents_pkey`: `PRIMARY KEY (id)`
- Unique `employee_documents_tenant_id_file_id_key`: `UNIQUE (tenant_id, file_id)`
- Unique `employee_documents_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `employee_documents_reviewer_fk`: `FOREIGN KEY (tenant_id, verified_by) REFERENCES users(tenant_id, id)`
- Foreign key `employee_documents_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `employee_documents_tenant_id_file_id_fkey`: `FOREIGN KEY (tenant_id, file_id) REFERENCES files(tenant_id, id)`
- Foreign key `employee_documents_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `employee_documents_uploader_fk`: `FOREIGN KEY (tenant_id, uploaded_by) REFERENCES users(tenant_id, id)`
- Check `employee_documents_document_type_check`: `CHECK ((document_type ~ '^[a-z][a-z_]{1,49}$'::text))`
- Check `employee_documents_note`: `CHECK (((status = 'rejected'::text) = (review_note IS NOT NULL)))`
- Check `employee_documents_review_note_check`: `CHECK (((length(btrim(review_note)) >= 1) AND (length(btrim(review_note)) <= 1000)))`
- Check `employee_documents_reviewed`: `CHECK (((status = 'pending_review'::text) = ((verified_by IS NULL) AND (verified_at IS NULL))))`
- Check `employee_documents_status_check`: `CHECK ((status = ANY (ARRAY['pending_review'::text, 'verified'::text, 'rejected'::text])))`
- Check `employee_documents_type`: `CHECK ((document_type = ANY (ARRAY['offer_letter'::text, 'appointment_letter'::text, 'pan_card'::text, 'passport'::text, 'degree_certificate'::text, 'experience_letter'::text, 'relieving_letter'::text, 'address_proof'::text, 'bank_proof'::text, 'other'::text])))`
- Index `employee_documents_employee_idx`: `btree (tenant_id, employee_id)`

Row-level security policies:

- `employee_documents_insert` (restrictive, INSERT, to acube_app); with check `((uploaded_by = app.current_user_id()) AND (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.documents.manage'::text, employee_id)))`
- `employee_documents_select` (restrictive, SELECT, to acube_app); using `app.bound_user_reads_employee_documents(employee_id)`
- `employee_documents_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_covers_employee('employees.documents.manage'::text, employee_id)`; with check `app.bound_user_covers_employee('employees.documents.manage'::text, employee_id)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `employee_documents_guard`: `BEFORE INSERT OR UPDATE ON public.employee_documents FOR EACH ROW EXECUTE FUNCTION app.employee_document_guard()`
- `employee_documents_no_delete`: `BEFORE DELETE ON public.employee_documents FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `employee_documents_no_truncate`: `BEFORE TRUNCATE ON public.employee_documents FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `employee_documents_verify`: `BEFORE INSERT OR UPDATE ON public.employee_documents FOR EACH ROW EXECUTE FUNCTION app.employee_document_check()`

### `employee_change_requests`

An employee's request to add a bank account or change their PAN (IMP-142, HR-008), decided through the approvals inbox. Sensitive: the number and PAN are sealed; never deleted.

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (account_holder_name, account_id, account_number_ciphertext, account_number_last4, account_type, bank_name, branch_name, change_type, employee_id, id, ifsc, make_primary, note, pan_ciphertext, pan_last5, proof_document_id, tenant_id), UPDATE (approval_request_id, decision_reason, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                      | Type                       | Null | Default           | Description                                                                                  |
| --------------------------- | -------------------------- | ---- | ----------------- | -------------------------------------------------------------------------------------------- |
| `id`                        | `uuid`                     | no   | `uuidv7()`        |                                                                                              |
| `tenant_id`                 | `uuid`                     | no   |                   |                                                                                              |
| `employee_id`               | `uuid`                     | no   |                   |                                                                                              |
| `change_type`               | `text`                     | no   |                   | bank_account (a new account, optionally primary) or pan.                                     |
| `status`                    | `text`                     | no   | `'pending'::text` | pending, approved, rejected (with decision_reason) or cancelled by the employee.             |
| `requested_by_user_id`      | `uuid`                     | no   |                   | The employee's own user; never the one who decides.                                          |
| `note`                      | `text`                     | yes  |                   | Why the employee asks, optional.                                                             |
| `account_id`                | `uuid`                     | yes  |                   | The ID the approved account takes; the account number's ciphertext is bound to it (D4).      |
| `account_holder_name`       | `text`                     | yes  |                   | The name as per the bank.                                                                    |
| `account_number_ciphertext` | `bytea`                    | yes  |                   | The account number sealed with the field cipher, bound to the company and account_id (D4).   |
| `account_number_last4`      | `text`                     | yes  |                   | The account number's last four digits, in clear for masked answers.                          |
| `ifsc`                      | `text`                     | yes  |                   | The account's IFSC.                                                                          |
| `bank_name`                 | `text`                     | yes  |                   | The bank's name.                                                                             |
| `branch_name`               | `text`                     | yes  |                   | The bank branch, optional.                                                                   |
| `account_type`              | `text`                     | yes  |                   | savings, current or salary.                                                                  |
| `make_primary`              | `boolean`                  | yes  |                   | Whether the approved account becomes the primary one, for salary.                            |
| `pan_ciphertext`            | `bytea`                    | yes  |                   | The PAN sealed with the field cipher, bound to the company and employee (D4).                |
| `pan_last5`                 | `text`                     | yes  |                   | The PAN's last five characters, in clear for masked answers.                                 |
| `proof_document_id`         | `uuid`                     | yes  |                   | The employee's own document offered as proof: bank_proof for an account, pan_card for a PAN. |
| `approval_request_id`       | `uuid`                     | yes  |                   | Its approval request (employee.bank_change or employee.pan_change).                          |
| `decided_by_user_id`        | `uuid`                     | yes  |                   | Who approved or rejected it.                                                                 |
| `decided_at`                | `timestamp with time zone` | yes  |                   | When it was approved or rejected.                                                            |
| `decision_reason`           | `text`                     | yes  |                   | Why it was rejected (required), or the approver's comment.                                   |
| `created_at`                | `timestamp with time zone` | no   | `now()`           |                                                                                              |
| `updated_at`                | `timestamp with time zone` | no   | `now()`           |                                                                                              |

Constraints and indexes:

- Primary key `employee_change_requests_pkey`: `PRIMARY KEY (id)`
- Unique `employee_change_requests_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `employee_change_requests_tenant_id_approval_request_id_fkey`: `FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests(tenant_id, id)`
- Foreign key `employee_change_requests_tenant_id_decided_by_user_id_fkey`: `FOREIGN KEY (tenant_id, decided_by_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `employee_change_requests_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `employee_change_requests_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `employee_change_requests_tenant_id_proof_document_id_fkey`: `FOREIGN KEY (tenant_id, proof_document_id) REFERENCES employee_documents(tenant_id, id)`
- Foreign key `employee_change_requests_tenant_id_requested_by_user_id_fkey`: `FOREIGN KEY (tenant_id, requested_by_user_id) REFERENCES users(tenant_id, id)`
- Check `employee_change_requests_account_holder_name_check`: `CHECK (((length(btrim(account_holder_name)) >= 1) AND (length(btrim(account_holder_name)) <= 200)))`
- Check `employee_change_requests_account_number_ciphertext_check`: `CHECK (((octet_length(account_number_ciphertext) >= 16) AND (octet_length(account_number_ciphertext) <= 512)))`
- Check `employee_change_requests_account_number_last4_check`: `CHECK ((account_number_last4 ~ '^[0-9]{4}$'::text))`
- Check `employee_change_requests_account_type_check`: `CHECK ((account_type = ANY (ARRAY['savings'::text, 'current'::text, 'salary'::text])))`
- Check `employee_change_requests_bank`: `CHECK (((change_type = 'bank_account'::text) = ((account_id IS NOT NULL) AND (account_holder_name IS NOT NULL) AND (account_number_ciphertext IS NOT NULL) AND (account_number_last4 IS NOT NULL) AND (ifsc IS NOT NULL) AND (bank_name IS NOT NULL) AND (account_type IS NOT NULL) AND (make_primary IS NOT NULL))))`
- Check `employee_change_requests_bank_name_check`: `CHECK (((length(btrim(bank_name)) >= 1) AND (length(btrim(bank_name)) <= 100)))`
- Check `employee_change_requests_bank_only`: `CHECK (((change_type = 'bank_account'::text) OR ((account_id IS NULL) AND (account_holder_name IS NULL) AND (account_number_ciphertext IS NULL) AND (account_number_last4 IS NULL) AND (ifsc IS NULL) AND (bank_name IS NULL) AND (branch_name IS NULL) AND (account_type IS NULL) AND (make_primary IS NULL))))`
- Check `employee_change_requests_branch_name_check`: `CHECK (((length(btrim(branch_name)) >= 1) AND (length(btrim(branch_name)) <= 100)))`
- Check `employee_change_requests_change_type_check`: `CHECK ((change_type = ANY (ARRAY['bank_account'::text, 'pan'::text])))`
- Check `employee_change_requests_decided`: `CHECK (((status = ANY (ARRAY['approved'::text, 'rejected'::text])) = ((decided_by_user_id IS NOT NULL) AND (decided_at IS NOT NULL))))`
- Check `employee_change_requests_decision_reason_check`: `CHECK (((length(btrim(decision_reason)) >= 1) AND (length(btrim(decision_reason)) <= 2000)))`
- Check `employee_change_requests_ifsc_check`: `CHECK ((ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'::text))`
- Check `employee_change_requests_not_own`: `CHECK (((decided_by_user_id IS NULL) OR (decided_by_user_id <> requested_by_user_id)))`
- Check `employee_change_requests_note_check`: `CHECK (((length(btrim(note)) >= 1) AND (length(btrim(note)) <= 500)))`
- Check `employee_change_requests_pan`: `CHECK (((change_type = 'pan'::text) = ((pan_ciphertext IS NOT NULL) AND (pan_last5 IS NOT NULL))))`
- Check `employee_change_requests_pan_ciphertext_check`: `CHECK (((octet_length(pan_ciphertext) >= 16) AND (octet_length(pan_ciphertext) <= 512)))`
- Check `employee_change_requests_pan_last5_check`: `CHECK ((pan_last5 ~ '^[0-9]{4}[A-Z]$'::text))`
- Check `employee_change_requests_reason`: `CHECK (((status <> 'rejected'::text) OR (decision_reason IS NOT NULL)))`
- Check `employee_change_requests_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))`
- Index `employee_change_requests_account`: `btree (tenant_id, account_id) WHERE (account_id IS NOT NULL)`
- Index `employee_change_requests_one_pending`: `btree (tenant_id, employee_id, change_type) WHERE (status = 'pending'::text)`
- Index `employee_change_requests_status_idx`: `btree (tenant_id, status, created_at)`

Row-level security policies:

- `employee_change_requests_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_is_employee(employee_id)`
- `employee_change_requests_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.bank.view'::text, employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id))`
- `employee_change_requests_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id))`; with check `(app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.bank.manage'::text, employee_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `employee_change_requests_guard`: `BEFORE INSERT OR UPDATE ON public.employee_change_requests FOR EACH ROW EXECUTE FUNCTION app.employee_change_request_guard()`
- `employee_change_requests_no_delete`: `BEFORE DELETE ON public.employee_change_requests FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `employee_change_requests_no_truncate`: `BEFORE TRUNCATE ON public.employee_change_requests FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `employee_change_requests_verify`: `BEFORE INSERT OR UPDATE ON public.employee_change_requests FOR EACH ROW EXECUTE FUNCTION app.employee_change_request_verify()`

## Attendance and timesheets

### `attendance_punches`

Web check-ins and check-outs (IMP-067). Never changed or deleted; a correction overrides a day.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (direction, employee_id, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column        | Type                       | Null | Default       |
| ------------- | -------------------------- | ---- | ------------- |
| `id`          | `uuid`                     | no   | `uuidv7()`    |
| `tenant_id`   | `uuid`                     | no   |               |
| `employee_id` | `uuid`                     | no   |               |
| `work_date`   | `date`                     | no   |               |
| `punched_at`  | `timestamp with time zone` | no   | `now()`       |
| `direction`   | `text`                     | no   |               |
| `source`      | `text`                     | no   | `'web'::text` |

Constraints and indexes:

- Primary key `attendance_punches_pkey`: `PRIMARY KEY (id)`
- Unique `attendance_punches_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `attendance_punches_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `attendance_punches_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `attendance_punches_direction_check`: `CHECK ((direction = ANY (ARRAY['in'::text, 'out'::text])))`
- Check `attendance_punches_source_check`: `CHECK ((source = 'web'::text))`
- Index `attendance_punches_employee_idx`: `btree (tenant_id, employee_id, work_date, punched_at)`

Row-level security policies:

- `attendance_punches_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_is_employee(employee_id)`
- `attendance_punches_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.bound_user_covers_employee('attendance.view'::text, employee_id) OR app.bound_user_covers_employee('attendance.manage'::text, employee_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `attendance_punches_stamp`: `BEFORE INSERT ON public.attendance_punches FOR EACH ROW EXECUTE FUNCTION app.stamp_attendance_punch()`

### `attendance_corrections`

Requested check-in and check-out for a day (IMP-067); an approved one replaces the day's punches.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (approval_request_id, check_in, check_out, employee_id, id, reason, tenant_id, work_date), UPDATE (decision_comment, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                        | Null | Default           |
| --------------------- | --------------------------- | ---- | ----------------- |
| `id`                  | `uuid`                      | no   | `uuidv7()`        |
| `tenant_id`           | `uuid`                      | no   |                   |
| `employee_id`         | `uuid`                      | no   |                   |
| `work_date`           | `date`                      | no   |                   |
| `check_in`            | `time(0) without time zone` | no   |                   |
| `check_out`           | `time(0) without time zone` | no   |                   |
| `reason`              | `text`                      | no   |                   |
| `status`              | `text`                      | no   | `'pending'::text` |
| `approval_request_id` | `uuid`                      | yes  |                   |
| `decision_comment`    | `text`                      | yes  |                   |
| `created_at`          | `timestamp with time zone`  | no   | `now()`           |
| `updated_at`          | `timestamp with time zone`  | no   | `now()`           |

Constraints and indexes:

- Primary key `attendance_corrections_pkey`: `PRIMARY KEY (id)`
- Unique `attendance_corrections_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `attendance_corrections_tenant_id_approval_request_id_fkey`: `FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests(tenant_id, id)`
- Foreign key `attendance_corrections_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `attendance_corrections_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `attendance_corrections_check`: `CHECK ((check_out > check_in))`
- Check `attendance_corrections_check1`: `CHECK (((((EXTRACT(minute FROM check_in))::integer % 15) = 0) AND (((EXTRACT(minute FROM check_out))::integer % 15) = 0)))`
- Check `attendance_corrections_decision_comment_check`: `CHECK ((length(decision_comment) <= 2000))`
- Check `attendance_corrections_reason_check`: `CHECK (((length(btrim(reason)) >= 1) AND (length(btrim(reason)) <= 500)))`
- Check `attendance_corrections_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))`
- Index `attendance_corrections_employee_idx`: `btree (tenant_id, employee_id, work_date DESC)`
- Index `attendance_corrections_one_pending`: `btree (tenant_id, employee_id, work_date) WHERE (status = 'pending'::text)`
- Index `attendance_corrections_status_idx`: `btree (tenant_id, status, work_date DESC)`

Row-level security policies:

- `attendance_corrections_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_is_employee(employee_id) AND (status = 'pending'::text))`
- `attendance_corrections_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR app.bound_user_covers_employee('attendance.view'::text, employee_id) OR app.bound_user_covers_employee('attendance.manage'::text, employee_id))`
- `attendance_corrections_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)))`; with check `((app.bound_user_is_employee(employee_id) AND (status = 'cancelled'::text)) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id) AND (NOT app.bound_user_is_employee(employee_id))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `attendance_corrections_status`: `BEFORE UPDATE ON public.attendance_corrections FOR EACH ROW EXECUTE FUNCTION app.guard_correction_status()`
- `attendance_corrections_updated_at`: `BEFORE UPDATE ON public.attendance_corrections FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `attendance_flags`

IMP-156 (items 2, 3; BR-ATT-001): a working day flagged for HR, half_day (under the threshold worked) or absent (no punches, no leave). Open until HR confirms it as loss of pay or dismisses it with a reason; only a confirmed flag reaches payroll (app.payroll_unpaid_leave). Frozen once its payroll month is approved.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (employee_id, kind, tenant_id, work_date, worked_minutes), UPDATE (decided_at, decided_by, reason, status); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column           | Type                       | Null | Default        | Description                                                     |
| ---------------- | -------------------------- | ---- | -------------- | --------------------------------------------------------------- |
| `id`             | `uuid`                     | no   | `uuidv7()`     |                                                                 |
| `tenant_id`      | `uuid`                     | no   |                |                                                                 |
| `employee_id`    | `uuid`                     | no   |                |                                                                 |
| `work_date`      | `date`                     | no   |                |                                                                 |
| `kind`           | `text`                     | no   |                |                                                                 |
| `worked_minutes` | `integer`                  | no   | `0`            | The minutes worked when the day was flagged (0 for an absence). |
| `status`         | `text`                     | no   | `'open'::text` |                                                                 |
| `decided_by`     | `uuid`                     | yes  |                |                                                                 |
| `decided_at`     | `timestamp with time zone` | yes  |                |                                                                 |
| `reason`         | `text`                     | yes  |                |                                                                 |
| `created_at`     | `timestamp with time zone` | no   | `now()`        |                                                                 |
| `updated_at`     | `timestamp with time zone` | no   | `now()`        |                                                                 |

Constraints and indexes:

- Primary key `attendance_flags_pkey`: `PRIMARY KEY (id)`
- Unique `attendance_flags_tenant_id_employee_id_work_date_key`: `UNIQUE (tenant_id, employee_id, work_date)`
- Unique `attendance_flags_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `attendance_flags_tenant_id_decided_by_fkey`: `FOREIGN KEY (tenant_id, decided_by) REFERENCES users(tenant_id, id)`
- Foreign key `attendance_flags_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `attendance_flags_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `attendance_flags_check`: `CHECK ((((status = 'open'::text) = (decided_by IS NULL)) AND ((decided_by IS NULL) = (decided_at IS NULL)) AND ((decided_by IS NULL) = (reason IS NULL))))`
- Check `attendance_flags_kind_check`: `CHECK ((kind = ANY (ARRAY['half_day'::text, 'absent'::text])))`
- Check `attendance_flags_reason_check`: `CHECK (((length(btrim(reason)) >= 3) AND (length(btrim(reason)) <= 500)))`
- Check `attendance_flags_status_check`: `CHECK ((status = ANY (ARRAY['open'::text, 'confirmed_lop'::text, 'dismissed'::text])))`
- Check `attendance_flags_worked_minutes_check`: `CHECK (((worked_minutes >= 0) AND (worked_minutes <= 1440)))`
- Index `attendance_flags_queue_idx`: `btree (tenant_id, status, work_date DESC)`

Row-level security policies:

- `attendance_flags_delete` (restrictive, DELETE, to acube_app); using `(app.bound_user_covers_employee('attendance.manage'::text, employee_id) AND (status = 'open'::text))`
- `attendance_flags_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_covers_employee('attendance.manage'::text, employee_id) AND (status = 'open'::text))`
- `attendance_flags_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.bound_user_covers_employee('attendance.view'::text, employee_id) OR app.bound_user_covers_employee('attendance.manage'::text, employee_id))`
- `attendance_flags_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_covers_employee('attendance.manage'::text, employee_id) AND (NOT app.bound_user_is_employee(employee_id)))`; with check `(app.bound_user_covers_employee('attendance.manage'::text, employee_id) AND (NOT app.bound_user_is_employee(employee_id)) AND ((decided_by IS NULL) OR (decided_by = ( SELECT app.current_user_id() AS current_user_id))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `attendance_flags_no_truncate`: `BEFORE TRUNCATE ON public.attendance_flags FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `attendance_flags_period`: `BEFORE INSERT OR DELETE OR UPDATE ON public.attendance_flags FOR EACH ROW EXECUTE FUNCTION app.attendance_flag_period_guard()`
- `attendance_flags_updated_at`: `BEFORE UPDATE ON public.attendance_flags FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `shifts`

A company's shifts (IMP-146, ATT-004): fixed (start to end less the break) or flexi (core hours and net hours); an end before the start crosses midnight. Inactive, never deleted.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (break_minutes, core_end, core_start, end_time, id, kind, name, net_minutes, start_time, tenant_id, weekdays), UPDATE (active, break_minutes, core_end, core_start, end_time, kind, name, net_minutes, start_time, weekdays); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column          | Type                       | Null | Default    | Description                                                                                              |
| --------------- | -------------------------- | ---- | ---------- | -------------------------------------------------------------------------------------------------------- |
| `id`            | `uuid`                     | no   | `uuidv7()` |                                                                                                          |
| `tenant_id`     | `uuid`                     | no   |            |                                                                                                          |
| `name`          | `text`                     | no   |            |                                                                                                          |
| `kind`          | `text`                     | no   |            |                                                                                                          |
| `start_time`    | `time without time zone`   | no   |            |                                                                                                          |
| `end_time`      | `time without time zone`   | no   |            |                                                                                                          |
| `break_minutes` | `integer`                  | no   | `0`        |                                                                                                          |
| `weekdays`      | `smallint[]`               | no   |            | ISO weekdays the shift works (1 Monday to 7 Sunday).                                                     |
| `core_start`    | `time without time zone`   | yes  |            |                                                                                                          |
| `core_end`      | `time without time zone`   | yes  |            |                                                                                                          |
| `net_minutes`   | `integer`                  | yes  |            |                                                                                                          |
| `active`        | `boolean`                  | no   | `true`     |                                                                                                          |
| `source`        | `text`                     | yes  |            | Where a provided shift comes from, such as "Provisional default (BR-ATT-001)"; null for a company's own. |
| `created_at`    | `timestamp with time zone` | no   | `now()`    |                                                                                                          |
| `updated_at`    | `timestamp with time zone` | no   | `now()`    |                                                                                                          |

Constraints and indexes:

- Primary key `shifts_pkey`: `PRIMARY KEY (id)`
- Unique `shifts_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `shifts_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `shifts_break_minutes_check`: `CHECK (((break_minutes >= 0) AND (break_minutes <= 240)))`
- Check `shifts_check`: `CHECK ((end_time <> start_time))`
- Check `shifts_check1`: `CHECK (((kind = 'flexi'::text) = ((core_start IS NOT NULL) AND (core_end IS NOT NULL) AND (net_minutes IS NOT NULL))))`
- Check `shifts_check2`: `CHECK (((kind = 'fixed'::text) OR (core_start <> core_end)))`
- Check `shifts_kind_check`: `CHECK ((kind = ANY (ARRAY['fixed'::text, 'flexi'::text])))`
- Check `shifts_name_check`: `CHECK (((name = btrim(name)) AND ((length(name) >= 1) AND (length(name) <= 60))))`
- Check `shifts_net_minutes_check`: `CHECK (((net_minutes >= 30) AND (net_minutes <= 1440)))`
- Check `shifts_source_check`: `CHECK (((source IS NULL) OR ((length(source) >= 1) AND (length(source) <= 200))))`
- Check `shifts_weekdays_check`: `CHECK ((((cardinality(weekdays) >= 1) AND (cardinality(weekdays) <= 7)) AND (weekdays <@ '{1,2,3,4,5,6,7}'::smallint[])))`
- Index `shifts_name_key`: `btree (tenant_id, lower(name))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `write_permission_insert` (restrictive, INSERT, to acube_app); with check `( SELECT app.bound_user_all_scope('attendance.manage'::text) AS bound_user_all_scope)`
- `write_permission_update` (restrictive, UPDATE, to acube_app); using `( SELECT app.bound_user_all_scope('attendance.manage'::text) AS bound_user_all_scope)`; with check `( SELECT app.bound_user_all_scope('attendance.manage'::text) AS bound_user_all_scope)`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.shifts FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('attendance')`
- `shifts_no_delete`: `BEFORE DELETE ON public.shifts FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `shifts_no_truncate`: `BEFORE TRUNCATE ON public.shifts FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `shifts_updated_at`: `BEFORE UPDATE ON public.shifts FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.shifts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('attendance')`

### `attendance_settings`

Per company (IMP-146): the late grace minutes (provisional default 15, BR-ATT-001) and the women's night-shift safeguards in place (research 2026-12-15 item 18), with who confirmed them and when.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` SELECT; `acube_app` UPDATE (absent_flag_enabled, grace_minutes, half_day_minutes, safeguards, safeguards_confirmed_at, safeguards_confirmed_by); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                    | Type                       | Null | Default        | Description                                                                                                                                                      |
| ------------------------- | -------------------------- | ---- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tenant_id`               | `uuid`                     | no   |                |                                                                                                                                                                  |
| `grace_minutes`           | `integer`                  | no   | `15`           |                                                                                                                                                                  |
| `safeguards`              | `text[]`                   | no   | `'{}'::text[]` |                                                                                                                                                                  |
| `safeguards_confirmed_at` | `timestamp with time zone` | yes  |                |                                                                                                                                                                  |
| `safeguards_confirmed_by` | `uuid`                     | yes  |                |                                                                                                                                                                  |
| `updated_at`              | `timestamp with time zone` | no   | `now()`        |                                                                                                                                                                  |
| `half_day_minutes`        | `integer`                  | no   | `270`          | IMP-156 (item 3): a working day with fewer minutes worked is flagged as a half day for HR; 0 turns the flag off. Provisional default 270 (4 h 30 m, BR-ATT-001). |
| `absent_flag_enabled`     | `boolean`                  | no   | `true`         | IMP-156 (item 3): a working day with no punches and no leave is flagged "Absent?" for HR to confirm as loss of pay. Provisional default on (BR-ATT-001).         |

Constraints and indexes:

- Primary key `attendance_settings_pkey`: `PRIMARY KEY (tenant_id)`
- Foreign key `attendance_settings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `attendance_settings_tenant_id_safeguards_confirmed_by_fkey`: `FOREIGN KEY (tenant_id, safeguards_confirmed_by) REFERENCES users(tenant_id, id)`
- Check `attendance_settings_check`: `CHECK (((safeguards_confirmed_at IS NULL) = (safeguards_confirmed_by IS NULL)))`
- Check `attendance_settings_grace_minutes_check`: `CHECK (((grace_minutes >= 0) AND (grace_minutes <= 120)))`
- Check `attendance_settings_half_day_minutes_check`: `CHECK (((half_day_minutes >= 0) AND (half_day_minutes <= 720)))`
- Check `attendance_settings_safeguards_check`: `CHECK ((safeguards <@ ARRAY['transport'::text, 'gps'::text, 'verified_drivers'::text, 'guards'::text, 'cctv'::text, 'lighting'::text, 'emergency_numbers'::text, 'icc'::text]))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `write_permission_update` (restrictive, UPDATE, to acube_app); using `( SELECT app.bound_user_all_scope('attendance.manage'::text) AS bound_user_all_scope)`; with check `(( SELECT app.bound_user_all_scope('attendance.manage'::text) AS bound_user_all_scope) AND ((safeguards_confirmed_by IS NULL) OR (safeguards_confirmed_by = app.current_user_id())))`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.attendance_settings FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('attendance')`
- `attendance_settings_no_delete`: `BEFORE DELETE ON public.attendance_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `attendance_settings_updated_at`: `BEFORE UPDATE ON public.attendance_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.attendance_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('attendance')`

### `employee_shift_assignments`

An employee's shift from a date (IMP-146), the end exclusive; periods never overlap. Without one, the branch's default shift applies.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (effective_from, effective_to, employee_id, id, shift_id, tenant_id), UPDATE (effective_to); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default    |
| -------------------- | -------------------------- | ---- | ---------- |
| `id`                 | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`          | `uuid`                     | no   |            |
| `employee_id`        | `uuid`                     | no   |            |
| `shift_id`           | `uuid`                     | no   |            |
| `effective_from`     | `date`                     | no   |            |
| `effective_to`       | `date`                     | yes  |            |
| `created_by_user_id` | `uuid`                     | yes  |            |
| `created_at`         | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `employee_shift_assignments_pkey`: `PRIMARY KEY (id)`
- Unique `employee_shift_assignments_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `employee_shift_assignments_tenant_id_created_by_user_id_fkey`: `FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `employee_shift_assignments_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `employee_shift_assignments_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `employee_shift_assignments_tenant_id_shift_id_fkey`: `FOREIGN KEY (tenant_id, shift_id) REFERENCES shifts(tenant_id, id)`
- Exclusion `employee_shift_assignments_tenant_id_employee_id_daterange_excl`: `EXCLUDE USING gist (tenant_id WITH =, employee_id WITH =, daterange(effective_from, effective_to, '[)'::text) WITH &&)`
- Check `employee_shift_assignments_check`: `CHECK (((effective_to IS NULL) OR (effective_to > effective_from)))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `write_permission_insert` (restrictive, INSERT, to acube_app); with check `( SELECT app.bound_user_covers_employee('attendance.manage'::text, employee_shift_assignments.employee_id) AS bound_user_covers_employee)`
- `write_permission_update` (restrictive, UPDATE, to acube_app); using `( SELECT app.bound_user_covers_employee('attendance.manage'::text, employee_shift_assignments.employee_id) AS bound_user_covers_employee)`; with check `( SELECT app.bound_user_covers_employee('attendance.manage'::text, employee_shift_assignments.employee_id) AS bound_user_covers_employee)`

Triggers:

- `employee_shift_assignments_guard`: `BEFORE INSERT OR UPDATE ON public.employee_shift_assignments FOR EACH ROW EXECUTE FUNCTION app.shift_assignment_guard()`
- `employee_shift_assignments_no_delete`: `BEFORE DELETE ON public.employee_shift_assignments FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `employee_shift_assignments_no_truncate`: `BEFORE TRUNCATE ON public.employee_shift_assignments FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `night_consents`

An employee's written consent to night work (IMP-146, research item 18): the date given and the date revoked, recorded by HR (who is stamped), never deleted. One open consent per employee.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (employee_id, given_on, id, tenant_id), UPDATE (revoked_on); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default    |
| --------------------- | -------------------------- | ---- | ---------- |
| `id`                  | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`           | `uuid`                     | no   |            |
| `employee_id`         | `uuid`                     | no   |            |
| `given_on`            | `date`                     | no   |            |
| `revoked_on`          | `date`                     | yes  |            |
| `recorded_by_user_id` | `uuid`                     | yes  |            |
| `revoked_by_user_id`  | `uuid`                     | yes  |            |
| `created_at`          | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `night_consents_pkey`: `PRIMARY KEY (id)`
- Unique `night_consents_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `night_consents_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `night_consents_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `night_consents_tenant_id_recorded_by_user_id_fkey`: `FOREIGN KEY (tenant_id, recorded_by_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `night_consents_tenant_id_revoked_by_user_id_fkey`: `FOREIGN KEY (tenant_id, revoked_by_user_id) REFERENCES users(tenant_id, id)`
- Check `night_consents_check`: `CHECK (((revoked_on IS NULL) OR (revoked_on >= given_on)))`
- Index `night_consents_open`: `btree (tenant_id, employee_id) WHERE (revoked_on IS NULL)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `write_permission_insert` (restrictive, INSERT, to acube_app); with check `( SELECT app.bound_user_covers_employee('attendance.manage'::text, night_consents.employee_id) AS bound_user_covers_employee)`
- `write_permission_update` (restrictive, UPDATE, to acube_app); using `( SELECT app.bound_user_covers_employee('attendance.manage'::text, night_consents.employee_id) AS bound_user_covers_employee)`; with check `( SELECT app.bound_user_covers_employee('attendance.manage'::text, night_consents.employee_id) AS bound_user_covers_employee)`

Triggers:

- `night_consents_no_delete`: `BEFORE DELETE ON public.night_consents FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `night_consents_no_truncate`: `BEFORE TRUNCATE ON public.night_consents FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `night_consents_stamp`: `BEFORE INSERT OR UPDATE ON public.night_consents FOR EACH ROW EXECUTE FUNCTION app.night_consent_stamp()`

### `timesheet_weeks`

An employee's week of timesheet entries and its approval (IMP-068).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (employee_id, id, tenant_id, week_start), UPDATE (approval_request_id, decision_comment, status, submitted_at); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default         |
| --------------------- | -------------------------- | ---- | --------------- |
| `id`                  | `uuid`                     | no   | `uuidv7()`      |
| `tenant_id`           | `uuid`                     | no   |                 |
| `employee_id`         | `uuid`                     | no   |                 |
| `week_start`          | `date`                     | no   |                 |
| `status`              | `text`                     | no   | `'draft'::text` |
| `approval_request_id` | `uuid`                     | yes  |                 |
| `decision_comment`    | `text`                     | yes  |                 |
| `submitted_at`        | `timestamp with time zone` | yes  |                 |
| `created_at`          | `timestamp with time zone` | no   | `now()`         |
| `updated_at`          | `timestamp with time zone` | no   | `now()`         |

Constraints and indexes:

- Primary key `timesheet_weeks_pkey`: `PRIMARY KEY (id)`
- Unique `timesheet_weeks_tenant_id_employee_id_week_start_key`: `UNIQUE (tenant_id, employee_id, week_start)`
- Unique `timesheet_weeks_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `timesheet_weeks_tenant_id_approval_request_id_fkey`: `FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests(tenant_id, id)`
- Foreign key `timesheet_weeks_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `timesheet_weeks_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `timesheet_weeks_check`: `CHECK (((status = 'draft'::text) = (approval_request_id IS NULL)))`
- Check `timesheet_weeks_decision_comment_check`: `CHECK ((length(decision_comment) <= 2000))`
- Check `timesheet_weeks_status_check`: `CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'approved'::text, 'rejected'::text])))`
- Check `timesheet_weeks_week_start_check`: `CHECK ((EXTRACT(isodow FROM week_start) = (1)::numeric))`
- Index `timesheet_weeks_status_idx`: `btree (tenant_id, status, week_start DESC)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `timesheet_weeks_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_is_employee(employee_id) AND (status = 'draft'::text))`
- `timesheet_weeks_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.bound_user_covers_employee('timesheets.view'::text, employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)))`
- `timesheet_weeks_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)))`; with check `((app.bound_user_is_employee(employee_id) AND (status = 'submitted'::text)) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id) AND (NOT app.bound_user_is_employee(employee_id)) AND (status = ANY (ARRAY['approved'::text, 'rejected'::text]))))`

Triggers:

- `timesheet_weeks_guard`: `BEFORE UPDATE ON public.timesheet_weeks FOR EACH ROW EXECUTE FUNCTION app.guard_timesheet_week()`
- `timesheet_weeks_updated_at`: `BEFORE UPDATE ON public.timesheet_weeks FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `timesheet_entries`

Hours against an assigned project on a day of a timesheet week (IMP-068).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (actual_hours, employee_id, estimated_hours, id, jira_ref, project_id, tenant_id, title, week_id, work_date), UPDATE (actual_hours, estimated_hours, jira_ref, project_id, title, work_date); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type                       | Null | Default    |
| ----------------- | -------------------------- | ---- | ---------- |
| `id`              | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`       | `uuid`                     | no   |            |
| `week_id`         | `uuid`                     | no   |            |
| `employee_id`     | `uuid`                     | no   |            |
| `work_date`       | `date`                     | no   |            |
| `project_id`      | `uuid`                     | no   |            |
| `jira_ref`        | `text`                     | yes  |            |
| `title`           | `text`                     | no   |            |
| `estimated_hours` | `numeric(4,2)`             | no   |            |
| `actual_hours`    | `numeric(4,2)`             | no   |            |
| `created_at`      | `timestamp with time zone` | no   | `now()`    |
| `updated_at`      | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `timesheet_entries_pkey`: `PRIMARY KEY (id)`
- Unique `timesheet_entries_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `timesheet_entries_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `timesheet_entries_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `timesheet_entries_tenant_id_project_id_fkey`: `FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)`
- Foreign key `timesheet_entries_tenant_id_week_id_fkey`: `FOREIGN KEY (tenant_id, week_id) REFERENCES timesheet_weeks(tenant_id, id)`
- Check `timesheet_entries_actual_hours_check`: `CHECK (((actual_hours >= (0)::numeric) AND (actual_hours <= (24)::numeric) AND ((actual_hours * (4)::numeric) = trunc((actual_hours * (4)::numeric)))))`
- Check `timesheet_entries_estimated_hours_check`: `CHECK (((estimated_hours >= (0)::numeric) AND (estimated_hours <= (24)::numeric) AND ((estimated_hours * (4)::numeric) = trunc((estimated_hours * (4)::numeric)))))`
- Check `timesheet_entries_jira_ref_check`: `CHECK ((jira_ref ~ '^[A-Z][A-Z0-9_]{0,19}-[0-9]{1,9}$'::text))`
- Check `timesheet_entries_title_check`: `CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 120)))`
- Index `timesheet_entries_project_idx`: `btree (tenant_id, project_id, work_date)`
- Index `timesheet_entries_week_idx`: `btree (tenant_id, week_id, work_date)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `timesheet_entries_delete` (restrictive, DELETE, to acube_app); using `app.bound_user_is_employee(employee_id)`
- `timesheet_entries_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_is_employee(employee_id)`
- `timesheet_entries_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.bound_user_covers_employee('timesheets.view'::text, employee_id) OR (EXISTS ( SELECT 1 FROM timesheet_weeks w WHERE ((w.tenant_id = timesheet_entries.tenant_id) AND (w.id = timesheet_entries.week_id) AND (w.approval_request_id IS NOT NULL) AND app.bound_user_approves(w.approval_request_id)))))`
- `timesheet_entries_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_is_employee(employee_id)`; with check `app.bound_user_is_employee(employee_id)`

Triggers:

- `timesheet_entries_guard`: `BEFORE INSERT OR DELETE OR UPDATE ON public.timesheet_entries FOR EACH ROW EXECUTE FUNCTION app.guard_timesheet_entry()`
- `timesheet_entries_updated_at`: `BEFORE UPDATE ON public.timesheet_entries FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

## Leave

### `leave_types`

Company leave types. Null annual_days means unlimited, only for unpaid types (design leave.md: no negative balances except leave without pay).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (accrual, accrual_per_month, annual_days, carry_forward_cap, code, encash_on_exit, kind, lapse_at_year_end, name, paid, tenant_id), UPDATE (accrual, accrual_per_month, annual_days, carry_forward_cap, encash_on_exit, lapse_at_year_end, name, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column              | Type                       | Null | Default                  | Description                                                                                                                                                                                                       |
| ------------------- | -------------------------- | ---- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                | `uuid`                     | no   | `uuidv7()`               |                                                                                                                                                                                                                   |
| `tenant_id`         | `uuid`                     | no   |                          |                                                                                                                                                                                                                   |
| `code`              | `text`                     | no   |                          |                                                                                                                                                                                                                   |
| `name`              | `text`                     | no   |                          |                                                                                                                                                                                                                   |
| `paid`              | `boolean`                  | no   |                          |                                                                                                                                                                                                                   |
| `annual_days`       | `numeric(4,1)`             | yes  |                          |                                                                                                                                                                                                                   |
| `status`            | `text`                     | no   | `'active'::text`         |                                                                                                                                                                                                                   |
| `created_at`        | `timestamp with time zone` | no   | `now()`                  |                                                                                                                                                                                                                   |
| `updated_at`        | `timestamp with time zone` | no   | `now()`                  |                                                                                                                                                                                                                   |
| `kind`              | `text`                     | no   | `'regular'::text`        | IMP-154: regular (a yearly allowance), unpaid, or a special leave whose quantity per event comes from the leave policy (maternity, paternity, bereavement, miscarriage, tubectomy, pregnancy_illness).            |
| `accrual`           | `text`                     | no   | `'yearly_upfront'::text` | IMP-154: monthly (accrual_per_month from each month's first day, the joining month counted), yearly_upfront (annual_days from January; null annual_days is unlimited, unpaid only) or none (no yearly allowance). |
| `accrual_per_month` | `numeric(4,1)`             | yes  |                          |                                                                                                                                                                                                                   |
| `carry_forward_cap` | `numeric(5,1)`             | yes  |                          | IMP-154: the most days carried into the next year when the balance does not lapse; null takes the leave law's cap (leave_policy_settings). Refused days carry beyond it (F2).                                     |
| `lapse_at_year_end` | `boolean`                  | no   | `true`                   | IMP-154: true: the year's remaining balance lapses (no carry-forward); false: it carries forward up to the cap.                                                                                                   |
| `encash_on_exit`    | `boolean`                  | no   | `false`                  | IMP-154: the balance is paid on exit (earned leave). The settlement still reads the type its earned-leave code names.                                                                                             |

Constraints and indexes:

- Primary key `leave_types_pkey`: `PRIMARY KEY (id)`
- Unique `leave_types_tenant_id_code_key`: `UNIQUE (tenant_id, code)`
- Unique `leave_types_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `leave_types_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `leave_types_accrual_check`: `CHECK ((accrual = ANY (ARRAY['monthly'::text, 'yearly_upfront'::text, 'none'::text])))`
- Check `leave_types_accrual_per_month_check`: `CHECK (((accrual_per_month > (0)::numeric) AND (accrual_per_month <= (31)::numeric) AND ((accrual_per_month * (2)::numeric) = trunc((accrual_per_month * (2)::numeric)))))`
- Check `leave_types_annual_days_check`: `CHECK (((annual_days >= (0)::numeric) AND ((annual_days * (2)::numeric) = trunc((annual_days * (2)::numeric)))))`
- Check `leave_types_carry_forward_cap_check`: `CHECK ((((carry_forward_cap >= (0)::numeric) AND (carry_forward_cap <= (365)::numeric)) AND ((carry_forward_cap * (2)::numeric) = trunc((carry_forward_cap * (2)::numeric)))))`
- Check `leave_types_code_check`: `CHECK ((code ~ '^[A-Z][A-Z0-9_]{0,9}$'::text))`
- Check `leave_types_kind_check`: `CHECK ((kind = ANY (ARRAY['regular'::text, 'unpaid'::text, 'maternity'::text, 'paternity'::text, 'bereavement'::text, 'miscarriage'::text, 'tubectomy'::text, 'pregnancy_illness'::text])))`
- Check `leave_types_monthly_rate`: `CHECK (((accrual = 'monthly'::text) = (accrual_per_month IS NOT NULL)))`
- Check `leave_types_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 100)))`
- Check `leave_types_no_allowance`: `CHECK (((accrual <> 'none'::text) OR (annual_days IS NULL)))`
- Check `leave_types_paid_allowance`: `CHECK (((NOT paid) OR (kind <> 'regular'::text) OR (accrual = 'monthly'::text) OR ((accrual = 'yearly_upfront'::text) AND (annual_days IS NOT NULL))))`
- Check `leave_types_special_per_event`: `CHECK (((kind = ANY (ARRAY['regular'::text, 'unpaid'::text])) OR ((accrual = 'none'::text) AND (annual_days IS NULL))))`
- Check `leave_types_status_check`: `CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))`
- Check `leave_types_unpaid_kind`: `CHECK (((kind <> 'unpaid'::text) OR (NOT paid)))`

Row-level security policies:

- `leave_types_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('leave.manage'::text)`
- `leave_types_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('leave.manage'::text)`; with check `app.bound_user_all_scope('leave.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.leave_types FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('leave')`
- `leave_types_updated_at`: `BEFORE UPDATE ON public.leave_types FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.leave_types DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('leave')`

### `leave_settings`

Per company: weekly off days never counted as leave (IMP-066 default Saturday and Sunday).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` SELECT; `acube_app` UPDATE (weekly_off_days); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type                       | Null | Default               |
| ----------------- | -------------------------- | ---- | --------------------- |
| `tenant_id`       | `uuid`                     | no   |                       |
| `weekly_off_days` | `smallint[]`               | no   | `'{6,7}'::smallint[]` |
| `updated_at`      | `timestamp with time zone` | no   | `now()`               |

Constraints and indexes:

- Primary key `leave_settings_pkey`: `PRIMARY KEY (tenant_id)`
- Foreign key `leave_settings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `leave_settings_weekly_off_days_check`: `CHECK (((weekly_off_days <@ '{1,2,3,4,5,6,7}'::smallint[]) AND (cardinality(weekly_off_days) <= 6)))`

Row-level security policies:

- `leave_settings_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('leave.manage'::text)`; with check `app.bound_user_all_scope('leave.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.leave_settings FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('leave')`
- `leave_settings_updated_at`: `BEFORE UPDATE ON public.leave_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.leave_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('leave')`

### `leave_requests`

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (approval_request_id, days, employee_id, end_date, end_half, expected_delivery_date, id, leave_type_id, maternity_case, reason, start_date, start_half, surviving_children, tenant_id), UPDATE (decision_comment, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                   | Type                       | Null | Default           | Description                                                                                                                                                                 |
| ------------------------ | -------------------------- | ---- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                     | `uuid`                     | no   | `uuidv7()`        |                                                                                                                                                                             |
| `tenant_id`              | `uuid`                     | no   |                   |                                                                                                                                                                             |
| `employee_id`            | `uuid`                     | no   |                   |                                                                                                                                                                             |
| `leave_type_id`          | `uuid`                     | no   |                   |                                                                                                                                                                             |
| `start_date`             | `date`                     | no   |                   |                                                                                                                                                                             |
| `end_date`               | `date`                     | no   |                   |                                                                                                                                                                             |
| `start_half`             | `text`                     | no   | `'full'::text`    |                                                                                                                                                                             |
| `end_half`               | `text`                     | no   | `'full'::text`    |                                                                                                                                                                             |
| `days`                   | `numeric(4,1)`             | no   |                   |                                                                                                                                                                             |
| `reason`                 | `text`                     | yes  |                   |                                                                                                                                                                             |
| `status`                 | `text`                     | no   | `'pending'::text` |                                                                                                                                                                             |
| `approval_request_id`    | `uuid`                     | yes  |                   |                                                                                                                                                                             |
| `decision_comment`       | `text`                     | yes  |                   |                                                                                                                                                                             |
| `created_at`             | `timestamp with time zone` | no   | `now()`           |                                                                                                                                                                             |
| `updated_at`             | `timestamp with time zone` | no   | `now()`           |                                                                                                                                                                             |
| `maternity_case`         | `text`                     | yes  |                   | IMP-154 (F3): a maternity request's case: birth (26 weeks, 12 with two or more surviving children), adoption or commissioning (12 weeks); the weeks are the leave policy's. |
| `surviving_children`     | `smallint`                 | yes  |                   |                                                                                                                                                                             |
| `expected_delivery_date` | `date`                     | yes  |                   | IMP-154 (F3): for a birth, the expected delivery date: the days worked in the 12 months before it are checked against the eligibility days.                                 |

Constraints and indexes:

- Primary key `leave_requests_pkey`: `PRIMARY KEY (id)`
- Unique `leave_requests_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `leave_requests_tenant_id_approval_request_id_fkey`: `FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests(tenant_id, id)`
- Foreign key `leave_requests_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `leave_requests_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `leave_requests_tenant_id_leave_type_id_fkey`: `FOREIGN KEY (tenant_id, leave_type_id) REFERENCES leave_types(tenant_id, id)`
- Check `leave_requests_check`: `CHECK (((end_date >= start_date) AND (end_date < (start_date + 366))))`
- Check `leave_requests_check1`: `CHECK ((NOT ((start_date = end_date) AND (start_half = 'second_half'::text) AND (end_half = 'first_half'::text))))`
- Check `leave_requests_days_check`: `CHECK (((days > (0)::numeric) AND ((days * (2)::numeric) = trunc((days * (2)::numeric)))))`
- Check `leave_requests_decision_comment_check`: `CHECK ((length(decision_comment) <= 2000))`
- Check `leave_requests_end_half_check`: `CHECK ((end_half = ANY (ARRAY['full'::text, 'first_half'::text])))`
- Check `leave_requests_maternity_case_check`: `CHECK ((maternity_case = ANY (ARRAY['birth'::text, 'adoption'::text, 'commissioning'::text])))`
- Check `leave_requests_maternity_facts`: `CHECK (((maternity_case IS NOT NULL) OR ((surviving_children IS NULL) AND (expected_delivery_date IS NULL))))`
- Check `leave_requests_reason_check`: `CHECK ((length(reason) <= 1000))`
- Check `leave_requests_start_half_check`: `CHECK ((start_half = ANY (ARRAY['full'::text, 'second_half'::text])))`
- Check `leave_requests_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))`
- Check `leave_requests_surviving_children_check`: `CHECK (((surviving_children >= 0) AND (surviving_children <= 20)))`
- Index `leave_requests_employee_idx`: `btree (tenant_id, employee_id, start_date DESC)`
- Index `leave_requests_status_idx`: `btree (tenant_id, status, start_date DESC)`

Row-level security policies:

- `leave_requests_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_is_employee(employee_id) AND (status = 'pending'::text))`
- `leave_requests_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR app.bound_user_covers_employee('leave.view'::text, employee_id) OR app.bound_user_covers_employee('leave.manage'::text, employee_id))`
- `leave_requests_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)))`; with check `((app.bound_user_is_employee(employee_id) AND (status = 'cancelled'::text)) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id) AND (NOT app.bound_user_is_employee(employee_id))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `leave_requests_payroll_lock`: `AFTER INSERT OR UPDATE OF status ON public.leave_requests FOR EACH ROW EXECUTE FUNCTION app.leave_payroll_lock()`
- `leave_requests_refusal`: `AFTER UPDATE OF status ON public.leave_requests FOR EACH ROW EXECUTE FUNCTION app.record_leave_refusal()`
- `leave_requests_status`: `BEFORE UPDATE ON public.leave_requests FOR EACH ROW EXECUTE FUNCTION app.guard_leave_status()`
- `leave_requests_updated_at`: `BEFORE UPDATE ON public.leave_requests FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `leave_adjustments`

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (created_by_user_id, days, employee_id, leave_type_id, reason, tenant_id, year); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default    |
| -------------------- | -------------------------- | ---- | ---------- |
| `id`                 | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`          | `uuid`                     | no   |            |
| `employee_id`        | `uuid`                     | no   |            |
| `leave_type_id`      | `uuid`                     | no   |            |
| `year`               | `integer`                  | no   |            |
| `days`               | `numeric(4,1)`             | no   |            |
| `reason`             | `text`                     | no   |            |
| `created_by_user_id` | `uuid`                     | no   |            |
| `created_at`         | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `leave_adjustments_pkey`: `PRIMARY KEY (id)`
- Unique `leave_adjustments_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `leave_adjustments_tenant_id_created_by_user_id_fkey`: `FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `leave_adjustments_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `leave_adjustments_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `leave_adjustments_tenant_id_leave_type_id_fkey`: `FOREIGN KEY (tenant_id, leave_type_id) REFERENCES leave_types(tenant_id, id)`
- Check `leave_adjustments_days_check`: `CHECK (((days <> (0)::numeric) AND ((days * (2)::numeric) = trunc((days * (2)::numeric)))))`
- Check `leave_adjustments_reason_check`: `CHECK (((length(btrim(reason)) >= 1) AND (length(btrim(reason)) <= 500)))`
- Check `leave_adjustments_year_check`: `CHECK (((year >= 2000) AND (year <= 2100)))`
- Index `leave_adjustments_employee_idx`: `btree (tenant_id, employee_id, year)`

Row-level security policies:

- `leave_adjustments_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_covers_employee('leave.manage'::text, employee_id) AND (created_by_user_id = ( SELECT app.current_user_id() AS current_user_id)) AND (NOT app.bound_user_is_employee(employee_id)))`
- `leave_adjustments_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('leave.view'::text, employee_id) OR app.bound_user_covers_employee('leave.manage'::text, employee_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `leave_policy_settings`

Per company: the leave policy (IMP-154; owner decisions 2026-12-16 items 4, 5, 21, 30, F1 to F3). Provisional defaults; statutory values flagged for the CA or legal adviser.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` SELECT; `acube_app` UPDATE (bereavement_days, carry_forward_cap_osh, carry_forward_cap_shops_act, encashment_rate, leave_law, maternity_eligibility_days, maternity_weeks, maternity_weeks_adoption, maternity_weeks_two_children, medical_bonus, miscarriage_weeks, paternity_days, pregnancy_illness_months, sick_leave_code, sick_paid_on_discharge, tubectomy_weeks, wfh_monthly_cap); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                         | Type                       | Null | Default                       | Description                                                                                                                                                                          |
| ------------------------------ | -------------------------- | ---- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tenant_id`                    | `uuid`                     | no   |                               |                                                                                                                                                                                      |
| `leave_law`                    | `text`                     | no   | `'karnataka_shops_act'::text` | F1: the rule set for carry-forward and year-end: karnataka_shops_act (default; days above the cap lapse) or osh_code (days above the cap are encashed).                              |
| `carry_forward_cap_shops_act`  | `numeric(5,1)`             | no   | `45`                          |                                                                                                                                                                                      |
| `carry_forward_cap_osh`        | `numeric(5,1)`             | no   | `30`                          |                                                                                                                                                                                      |
| `encashment_rate`              | `text`                     | no   | `'higher_of_both'::text`      | F2: earned leave encashed on exit at the higher of fixed gross / 26 and the daily average of the previous month's earnings (higher_of_both), or at fixed gross / 26 only (gross_26). |
| `sick_leave_code`              | `text`                     | no   | `'SL'::text`                  |                                                                                                                                                                                      |
| `sick_paid_on_discharge`       | `boolean`                  | no   | `true`                        |                                                                                                                                                                                      |
| `maternity_weeks`              | `smallint`                 | no   | `26`                          |                                                                                                                                                                                      |
| `maternity_weeks_two_children` | `smallint`                 | no   | `12`                          |                                                                                                                                                                                      |
| `maternity_weeks_adoption`     | `smallint`                 | no   | `12`                          |                                                                                                                                                                                      |
| `maternity_eligibility_days`   | `smallint`                 | no   | `80`                          |                                                                                                                                                                                      |
| `miscarriage_weeks`            | `smallint`                 | no   | `6`                           |                                                                                                                                                                                      |
| `tubectomy_weeks`              | `smallint`                 | no   | `2`                           |                                                                                                                                                                                      |
| `pregnancy_illness_months`     | `smallint`                 | no   | `1`                           |                                                                                                                                                                                      |
| `paternity_days`               | `smallint`                 | no   | `5`                           |                                                                                                                                                                                      |
| `bereavement_days`             | `smallint`                 | no   | `3`                           |                                                                                                                                                                                      |
| `medical_bonus`                | `numeric(10,2)`            | no   | `3500`                        |                                                                                                                                                                                      |
| `wfh_monthly_cap`              | `smallint`                 | yes  |                               | Item 21: work-from-home days a month an employee may request; null for no cap (the default).                                                                                         |
| `updated_at`                   | `timestamp with time zone` | no   | `now()`                       |                                                                                                                                                                                      |

Constraints and indexes:

- Primary key `leave_policy_settings_pkey`: `PRIMARY KEY (tenant_id)`
- Foreign key `leave_policy_settings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `leave_policy_settings_bereavement_days_check`: `CHECK (((bereavement_days >= 0) AND (bereavement_days <= 60)))`
- Check `leave_policy_settings_carry_forward_cap_osh_check`: `CHECK ((((carry_forward_cap_osh >= (0)::numeric) AND (carry_forward_cap_osh <= (365)::numeric)) AND ((carry_forward_cap_osh * (2)::numeric) = trunc((carry_forward_cap_osh * (2)::numeric)))))`
- Check `leave_policy_settings_carry_forward_cap_shops_act_check`: `CHECK ((((carry_forward_cap_shops_act >= (0)::numeric) AND (carry_forward_cap_shops_act <= (365)::numeric)) AND ((carry_forward_cap_shops_act * (2)::numeric) = trunc((carry_forward_cap_shops_act * (2)::numeric)))))`
- Check `leave_policy_settings_encashment_rate_check`: `CHECK ((encashment_rate = ANY (ARRAY['higher_of_both'::text, 'gross_26'::text])))`
- Check `leave_policy_settings_leave_law_check`: `CHECK ((leave_law = ANY (ARRAY['karnataka_shops_act'::text, 'osh_code'::text])))`
- Check `leave_policy_settings_maternity_eligibility_days_check`: `CHECK (((maternity_eligibility_days >= 0) AND (maternity_eligibility_days <= 365)))`
- Check `leave_policy_settings_maternity_weeks_adoption_check`: `CHECK (((maternity_weeks_adoption >= 0) AND (maternity_weeks_adoption <= 52)))`
- Check `leave_policy_settings_maternity_weeks_check`: `CHECK (((maternity_weeks >= 0) AND (maternity_weeks <= 52)))`
- Check `leave_policy_settings_maternity_weeks_two_children_check`: `CHECK (((maternity_weeks_two_children >= 0) AND (maternity_weeks_two_children <= 52)))`
- Check `leave_policy_settings_medical_bonus_check`: `CHECK (((medical_bonus >= (0)::numeric) AND (medical_bonus <= (1000000)::numeric)))`
- Check `leave_policy_settings_miscarriage_weeks_check`: `CHECK (((miscarriage_weeks >= 0) AND (miscarriage_weeks <= 52)))`
- Check `leave_policy_settings_paternity_days_check`: `CHECK (((paternity_days >= 0) AND (paternity_days <= 60)))`
- Check `leave_policy_settings_pregnancy_illness_months_check`: `CHECK (((pregnancy_illness_months >= 0) AND (pregnancy_illness_months <= 12)))`
- Check `leave_policy_settings_sick_leave_code_check`: `CHECK ((sick_leave_code ~ '^[A-Z][A-Z0-9_]{0,9}$'::text))`
- Check `leave_policy_settings_tubectomy_weeks_check`: `CHECK (((tubectomy_weeks >= 0) AND (tubectomy_weeks <= 52)))`
- Check `leave_policy_settings_wfh_monthly_cap_check`: `CHECK (((wfh_monthly_cap >= 0) AND (wfh_monthly_cap <= 31)))`

Row-level security policies:

- `leave_policy_settings_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('leave.manage'::text)`; with check `app.bound_user_all_scope('leave.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.leave_policy_settings FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('leave_policy')`
- `leave_policy_settings_updated_at`: `BEFORE UPDATE ON public.leave_policy_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.leave_policy_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('leave_policy')`

### `leave_refusals`

F2 (IMP-154): days of a carry-forward leave type applied for and refused; at the year's close they carry over beyond the cap. Written by app.record_leave_refusal only.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column             | Type                       | Null | Default    |
| ------------------ | -------------------------- | ---- | ---------- |
| `id`               | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`        | `uuid`                     | no   |            |
| `employee_id`      | `uuid`                     | no   |            |
| `leave_type_id`    | `uuid`                     | no   |            |
| `leave_request_id` | `uuid`                     | no   |            |
| `year`             | `integer`                  | no   |            |
| `days`             | `numeric(4,1)`             | no   |            |
| `refused_at`       | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `leave_refusals_pkey`: `PRIMARY KEY (id)`
- Unique `leave_refusals_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `leave_refusals_tenant_id_leave_request_id_key`: `UNIQUE (tenant_id, leave_request_id)`
- Foreign key `leave_refusals_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `leave_refusals_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `leave_refusals_tenant_id_leave_request_id_fkey`: `FOREIGN KEY (tenant_id, leave_request_id) REFERENCES leave_requests(tenant_id, id)`
- Foreign key `leave_refusals_tenant_id_leave_type_id_fkey`: `FOREIGN KEY (tenant_id, leave_type_id) REFERENCES leave_types(tenant_id, id)`
- Check `leave_refusals_days_check`: `CHECK (((days > (0)::numeric) AND ((days * (2)::numeric) = trunc((days * (2)::numeric)))))`
- Check `leave_refusals_year_check`: `CHECK (((year >= 2000) AND (year <= 2100)))`
- Index `leave_refusals_employee_idx`: `btree (tenant_id, employee_id, year)`

Row-level security policies:

- `leave_refusals_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('leave.view'::text, employee_id) OR app.bound_user_covers_employee('leave.manage'::text, employee_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `leave_refusals_append_only`: `BEFORE DELETE OR UPDATE ON public.leave_refusals FOR EACH ROW EXECUTE FUNCTION app.reject_change()`

### `leave_year_closings`

F2 (IMP-154): each closed leave year, the leave law it was closed under, who and when. Never changed; a closed year dates later leave policy changes forward.

- **Row-level security:** yes
- **Data class:** Internal (who closed the year is Personal)
- **Grants:** `acube_app` INSERT (closed_by, leave_law, tenant_id, year); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column      | Type                       | Null | Default    |
| ----------- | -------------------------- | ---- | ---------- |
| `id`        | `uuid`                     | no   | `uuidv7()` |
| `tenant_id` | `uuid`                     | no   |            |
| `year`      | `integer`                  | no   |            |
| `leave_law` | `text`                     | no   |            |
| `closed_by` | `uuid`                     | no   |            |
| `closed_at` | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `leave_year_closings_pkey`: `PRIMARY KEY (id)`
- Unique `leave_year_closings_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `leave_year_closings_tenant_id_year_key`: `UNIQUE (tenant_id, year)`
- Foreign key `leave_year_closings_tenant_id_closed_by_fkey`: `FOREIGN KEY (tenant_id, closed_by) REFERENCES users(tenant_id, id)`
- Foreign key `leave_year_closings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `leave_year_closings_leave_law_check`: `CHECK ((leave_law = ANY (ARRAY['karnataka_shops_act'::text, 'osh_code'::text])))`
- Check `leave_year_closings_year_check`: `CHECK (((year >= 2000) AND (year <= 2100)))`

Row-level security policies:

- `leave_year_closings_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_all_scope('leave.manage'::text) AND (closed_by = ( SELECT app.current_user_id() AS current_user_id)))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `leave_year_closings_append_only`: `BEFORE DELETE OR UPDATE ON public.leave_year_closings FOR EACH ROW EXECUTE FUNCTION app.reject_change()`

### `leave_year_closing_lines`

F2 (IMP-154): one balance at a year's close: what was carried (up to the cap), carried beyond it as refused days, lapsed (Shops Act) or encashed (OSH Code). Never changed.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (balance, carried, closing_id, employee_id, encashed, lapsed, leave_type_id, refused_carried, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type           | Null | Default    |
| ----------------- | -------------- | ---- | ---------- |
| `id`              | `uuid`         | no   | `uuidv7()` |
| `tenant_id`       | `uuid`         | no   |            |
| `closing_id`      | `uuid`         | no   |            |
| `employee_id`     | `uuid`         | no   |            |
| `leave_type_id`   | `uuid`         | no   |            |
| `balance`         | `numeric(6,1)` | no   |            |
| `carried`         | `numeric(6,1)` | no   |            |
| `refused_carried` | `numeric(6,1)` | no   |            |
| `lapsed`          | `numeric(6,1)` | no   |            |
| `encashed`        | `numeric(6,1)` | no   |            |

Constraints and indexes:

- Primary key `leave_year_closing_lines_pkey`: `PRIMARY KEY (id)`
- Unique `leave_year_closing_lines_tenant_id_closing_id_employee_id_l_key`: `UNIQUE (tenant_id, closing_id, employee_id, leave_type_id)`
- Unique `leave_year_closing_lines_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `leave_year_closing_lines_tenant_id_closing_id_fkey`: `FOREIGN KEY (tenant_id, closing_id) REFERENCES leave_year_closings(tenant_id, id)`
- Foreign key `leave_year_closing_lines_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `leave_year_closing_lines_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `leave_year_closing_lines_tenant_id_leave_type_id_fkey`: `FOREIGN KEY (tenant_id, leave_type_id) REFERENCES leave_types(tenant_id, id)`
- Check `leave_year_closing_lines_carried_check`: `CHECK ((carried >= (0)::numeric))`
- Check `leave_year_closing_lines_check`: `CHECK (((balance >= (0)::numeric) AND (balance = (((carried + refused_carried) + lapsed) + encashed))))`
- Check `leave_year_closing_lines_encashed_check`: `CHECK ((encashed >= (0)::numeric))`
- Check `leave_year_closing_lines_lapsed_check`: `CHECK ((lapsed >= (0)::numeric))`
- Check `leave_year_closing_lines_refused_carried_check`: `CHECK ((refused_carried >= (0)::numeric))`
- Index `leave_year_closing_lines_employee_idx`: `btree (tenant_id, employee_id)`

Row-level security policies:

- `leave_year_closing_lines_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('leave.manage'::text)`
- `leave_year_closing_lines_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('leave.view'::text, employee_id) OR app.bound_user_covers_employee('leave.manage'::text, employee_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `leave_year_closing_lines_append_only`: `BEFORE DELETE OR UPDATE ON public.leave_year_closing_lines FOR EACH ROW EXECUTE FUNCTION app.reject_change()`

### `work_from_home_requests`

Item 21 (IMP-154): work-from-home requests decided by the manager (approval request type wfh.request); an approved working day counts as present. Up to 31 days a request.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (approval_request_id, days, employee_id, end_date, id, reason, start_date, tenant_id), UPDATE (decision_comment, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default           |
| --------------------- | -------------------------- | ---- | ----------------- |
| `id`                  | `uuid`                     | no   | `uuidv7()`        |
| `tenant_id`           | `uuid`                     | no   |                   |
| `employee_id`         | `uuid`                     | no   |                   |
| `start_date`          | `date`                     | no   |                   |
| `end_date`            | `date`                     | no   |                   |
| `days`                | `smallint`                 | no   |                   |
| `reason`              | `text`                     | no   |                   |
| `status`              | `text`                     | no   | `'pending'::text` |
| `approval_request_id` | `uuid`                     | yes  |                   |
| `decision_comment`    | `text`                     | yes  |                   |
| `created_at`          | `timestamp with time zone` | no   | `now()`           |
| `updated_at`          | `timestamp with time zone` | no   | `now()`           |

Constraints and indexes:

- Primary key `work_from_home_requests_pkey`: `PRIMARY KEY (id)`
- Unique `work_from_home_requests_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `work_from_home_requests_tenant_id_approval_request_id_fkey`: `FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests(tenant_id, id)`
- Foreign key `work_from_home_requests_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `work_from_home_requests_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `work_from_home_requests_check`: `CHECK (((end_date >= start_date) AND (end_date < (start_date + 31))))`
- Check `work_from_home_requests_days_check`: `CHECK (((days >= 1) AND (days <= 31)))`
- Check `work_from_home_requests_decision_comment_check`: `CHECK ((length(decision_comment) <= 2000))`
- Check `work_from_home_requests_reason_check`: `CHECK (((length(btrim(reason)) >= 1) AND (length(btrim(reason)) <= 500)))`
- Check `work_from_home_requests_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))`
- Index `work_from_home_requests_employee_idx`: `btree (tenant_id, employee_id, start_date DESC)`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`
- `work_from_home_requests_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_is_employee(employee_id) AND (status = 'pending'::text))`
- `work_from_home_requests_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR app.bound_user_covers_employee('leave.view'::text, employee_id) OR app.bound_user_covers_employee('leave.manage'::text, employee_id))`
- `work_from_home_requests_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)))`; with check `((app.bound_user_is_employee(employee_id) AND (status = 'cancelled'::text)) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id) AND (NOT app.bound_user_is_employee(employee_id))))`

Triggers:

- `work_from_home_requests_payroll_lock`: `AFTER INSERT OR UPDATE OF status ON public.work_from_home_requests FOR EACH ROW EXECUTE FUNCTION app.leave_payroll_lock()`
- `work_from_home_requests_status`: `BEFORE UPDATE ON public.work_from_home_requests FOR EACH ROW EXECUTE FUNCTION app.guard_leave_status()`
- `work_from_home_requests_updated_at`: `BEFORE UPDATE ON public.work_from_home_requests FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

## Assets

### `assets`

A device or item IT tracks (IMP-069).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (category, id, name, notes, purchase_date, purchase_value, serial_number, tag, tenant_id, vendor, warranty_end), UPDATE (category, name, notes, purchase_date, purchase_value, serial_number, status, tag, vendor, warranty_end); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column           | Type                       | Null | Default            |
| ---------------- | -------------------------- | ---- | ------------------ |
| `id`             | `uuid`                     | no   | `uuidv7()`         |
| `tenant_id`      | `uuid`                     | no   |                    |
| `tag`            | `text`                     | no   |                    |
| `category`       | `text`                     | no   |                    |
| `name`           | `text`                     | no   |                    |
| `serial_number`  | `text`                     | yes  |                    |
| `purchase_date`  | `date`                     | yes  |                    |
| `purchase_value` | `numeric(12,2)`            | yes  |                    |
| `vendor`         | `text`                     | yes  |                    |
| `warranty_end`   | `date`                     | yes  |                    |
| `status`         | `text`                     | no   | `'in_stock'::text` |
| `notes`          | `text`                     | yes  |                    |
| `created_at`     | `timestamp with time zone` | no   | `now()`            |
| `updated_at`     | `timestamp with time zone` | no   | `now()`            |

Constraints and indexes:

- Primary key `assets_pkey`: `PRIMARY KEY (id)`
- Unique `assets_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `assets_tenant_id_tag_key`: `UNIQUE (tenant_id, tag)`
- Foreign key `assets_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `assets_category_check`: `CHECK ((category = ANY (ARRAY['laptop'::text, 'desktop'::text, 'monitor'::text, 'phone'::text, 'tablet'::text, 'accessory'::text, 'other'::text])))`
- Check `assets_check`: `CHECK (((warranty_end IS NULL) OR (purchase_date IS NULL) OR (warranty_end >= purchase_date)))`
- Check `assets_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 120)))`
- Check `assets_notes_check`: `CHECK ((length(notes) <= 1000))`
- Check `assets_purchase_value_check`: `CHECK ((purchase_value >= (0)::numeric))`
- Check `assets_serial_number_check`: `CHECK (((length(btrim(serial_number)) >= 1) AND (length(btrim(serial_number)) <= 60)))`
- Check `assets_status_check`: `CHECK ((status = ANY (ARRAY['in_stock'::text, 'assigned'::text, 'in_repair'::text, 'retired'::text])))`
- Check `assets_tag_check`: `CHECK ((tag ~ '^[A-Z0-9][A-Z0-9-]{1,19}$'::text))`
- Check `assets_vendor_check`: `CHECK (((length(btrim(vendor)) >= 1) AND (length(btrim(vendor)) <= 120)))`
- Index `assets_status_idx`: `btree (tenant_id, status, tag)`

Row-level security policies:

- `assets_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('assets.manage'::text)`
- `assets_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('assets.view'::text) OR app.bound_user_all_scope('assets.manage'::text) OR (EXISTS ( SELECT 1 FROM asset_custody c WHERE ((c.tenant_id = assets.tenant_id) AND (c.asset_id = assets.id) AND app.bound_user_is_employee(c.employee_id)))))`
- `assets_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('assets.manage'::text)`; with check `app.bound_user_all_scope('assets.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `assets_updated_at`: `BEFORE UPDATE ON public.assets FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `asset_requests`

An employee's request to IT, moved through stages by IT (IMP-069; no approval chain, X-27).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (asset_id, details, employee_id, id, kind, tenant_id, urgency), UPDATE (resolution_note, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type                       | Null | Default             |
| ----------------- | -------------------------- | ---- | ------------------- |
| `id`              | `uuid`                     | no   | `uuidv7()`          |
| `tenant_id`       | `uuid`                     | no   |                     |
| `employee_id`     | `uuid`                     | no   |                     |
| `kind`            | `text`                     | no   |                     |
| `asset_id`        | `uuid`                     | yes  |                     |
| `details`         | `text`                     | no   |                     |
| `urgency`         | `text`                     | no   | `'normal'::text`    |
| `status`          | `text`                     | no   | `'submitted'::text` |
| `resolution_note` | `text`                     | yes  |                     |
| `created_at`      | `timestamp with time zone` | no   | `now()`             |
| `updated_at`      | `timestamp with time zone` | no   | `now()`             |

Constraints and indexes:

- Primary key `asset_requests_pkey`: `PRIMARY KEY (id)`
- Unique `asset_requests_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `asset_requests_tenant_id_asset_id_fkey`: `FOREIGN KEY (tenant_id, asset_id) REFERENCES assets(tenant_id, id)`
- Foreign key `asset_requests_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `asset_requests_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `asset_requests_check`: `CHECK (((kind = 'new_item'::text) = (asset_id IS NULL)))`
- Check `asset_requests_check1`: `CHECK (((status <> 'rejected'::text) OR (resolution_note IS NOT NULL)))`
- Check `asset_requests_details_check`: `CHECK (((length(btrim(details)) >= 1) AND (length(btrim(details)) <= 1000)))`
- Check `asset_requests_kind_check`: `CHECK ((kind = ANY (ARRAY['new_item'::text, 'repair'::text, 'replacement'::text, 'return'::text])))`
- Check `asset_requests_resolution_note_check`: `CHECK ((length(resolution_note) <= 1000))`
- Check `asset_requests_status_check`: `CHECK ((status = ANY (ARRAY['submitted'::text, 'approved'::text, 'rejected'::text, 'with_vendor'::text, 'ready'::text, 'closed'::text, 'cancelled'::text])))`
- Check `asset_requests_urgency_check`: `CHECK ((urgency = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text])))`
- Index `asset_requests_employee_idx`: `btree (tenant_id, employee_id, created_at DESC)`
- Index `asset_requests_status_idx`: `btree (tenant_id, status, created_at DESC)`

Row-level security policies:

- `asset_requests_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_is_employee(employee_id) AND (status = 'submitted'::text) AND ((asset_id IS NULL) OR (EXISTS ( SELECT 1 FROM asset_custody c WHERE ((c.tenant_id = asset_requests.tenant_id) AND (c.asset_id = asset_requests.asset_id) AND (c.employee_id = asset_requests.employee_id) AND (c.returned_on IS NULL))))))`
- `asset_requests_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('assets.view'::text) OR app.bound_user_all_scope('assets.manage'::text) OR app.bound_user_is_employee(employee_id))`
- `asset_requests_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_all_scope('assets.manage'::text) OR app.bound_user_is_employee(employee_id))`; with check `((app.bound_user_all_scope('assets.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))) OR (app.bound_user_is_employee(employee_id) AND (status = 'cancelled'::text)))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `asset_requests_guard`: `BEFORE UPDATE ON public.asset_requests FOR EACH ROW EXECUTE FUNCTION app.guard_asset_request()`
- `asset_requests_updated_at`: `BEFORE UPDATE ON public.asset_requests FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `asset_custody`

Who holds an asset, from handover to return, with the holder's acknowledgement (IMP-069).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (asset_id, assigned_on, condition_out, employee_id, id, tenant_id), UPDATE (acknowledged_at, condition_in, return_note, returned_on); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type                       | Null | Default    |
| ----------------- | -------------------------- | ---- | ---------- |
| `id`              | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`       | `uuid`                     | no   |            |
| `asset_id`        | `uuid`                     | no   |            |
| `employee_id`     | `uuid`                     | no   |            |
| `assigned_on`     | `date`                     | no   |            |
| `condition_out`   | `text`                     | no   |            |
| `acknowledged_at` | `timestamp with time zone` | yes  |            |
| `returned_on`     | `date`                     | yes  |            |
| `condition_in`    | `text`                     | yes  |            |
| `return_note`     | `text`                     | yes  |            |
| `created_at`      | `timestamp with time zone` | no   | `now()`    |
| `updated_at`      | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `asset_custody_pkey`: `PRIMARY KEY (id)`
- Unique `asset_custody_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `asset_custody_tenant_id_asset_id_fkey`: `FOREIGN KEY (tenant_id, asset_id) REFERENCES assets(tenant_id, id)`
- Foreign key `asset_custody_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `asset_custody_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `asset_custody_check`: `CHECK ((returned_on >= assigned_on))`
- Check `asset_custody_check1`: `CHECK (((returned_on IS NULL) = (condition_in IS NULL)))`
- Check `asset_custody_condition_in_check`: `CHECK ((condition_in = ANY (ARRAY['good'::text, 'fair'::text, 'damaged'::text, 'lost'::text])))`
- Check `asset_custody_condition_out_check`: `CHECK ((condition_out = ANY (ARRAY['new'::text, 'good'::text, 'fair'::text, 'damaged'::text])))`
- Check `asset_custody_return_note_check`: `CHECK ((length(return_note) <= 1000))`
- Index `asset_custody_employee_idx`: `btree (tenant_id, employee_id, assigned_on DESC)`
- Index `asset_custody_open_idx`: `btree (tenant_id, asset_id) WHERE (returned_on IS NULL)`

Row-level security policies:

- `asset_custody_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_all_scope('assets.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))`
- `asset_custody_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('assets.view'::text) OR app.bound_user_all_scope('assets.manage'::text) OR app.bound_user_is_employee(employee_id))`
- `asset_custody_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_all_scope('assets.manage'::text) OR app.bound_user_is_employee(employee_id))`; with check `(app.bound_user_all_scope('assets.manage'::text) OR app.bound_user_is_employee(employee_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `asset_custody_guard`: `BEFORE INSERT OR UPDATE ON public.asset_custody FOR EACH ROW EXECUTE FUNCTION app.guard_asset_custody()`
- `asset_custody_updated_at`: `BEFORE UPDATE ON public.asset_custody FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

## Payroll

### `payroll_settings`

A company's payroll settings (IMP-078); provisional defaults.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (default_regime, esi_enabled, lwf_state, pay_day, payable_days_basis, pf_enabled, pt_code, tenant_id), UPDATE (default_regime, esi_enabled, lwf_state, pay_day, payable_days_basis, pf_enabled, pt_code); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default            |
| -------------------- | -------------------------- | ---- | ------------------ |
| `tenant_id`          | `uuid`                     | no   |                    |
| `pay_day`            | `smallint`                 | no   | `1`                |
| `payable_days_basis` | `text`                     | no   | `'calendar'::text` |
| `pf_enabled`         | `boolean`                  | no   | `false`            |
| `esi_enabled`        | `boolean`                  | no   | `false`            |
| `pt_code`            | `text`                     | yes  |                    |
| `lwf_state`          | `text`                     | yes  |                    |
| `default_regime`     | `text`                     | no   | `'new'::text`      |
| `created_at`         | `timestamp with time zone` | no   | `now()`            |
| `updated_at`         | `timestamp with time zone` | no   | `now()`            |

Constraints and indexes:

- Primary key `payroll_settings_pkey`: `PRIMARY KEY (tenant_id)`
- Foreign key `payroll_settings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `payroll_settings_default_regime_check`: `CHECK ((default_regime = ANY (ARRAY['new'::text, 'old'::text])))`
- Check `payroll_settings_lwf_state_check`: `CHECK ((lwf_state = ANY (ARRAY['MH'::text, 'KA'::text, 'TS'::text, 'TN'::text])))`
- Check `payroll_settings_pay_day_check`: `CHECK (((pay_day >= 1) AND (pay_day <= 31)))`
- Check `payroll_settings_payable_days_basis_check`: `CHECK ((payable_days_basis = ANY (ARRAY['calendar'::text, 'fixed_26'::text, 'fixed_30'::text])))`
- Check `payroll_settings_pt_code_check`: `CHECK ((pt_code = ANY (ARRAY['MH'::text, 'KA'::text, 'TS'::text, 'TN-CHENNAI'::text, 'GJ'::text, 'WB'::text])))`

Row-level security policies:

- `payroll_settings_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.settings.manage'::text)`
- `payroll_settings_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.settings.manage'::text) OR app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text))`
- `payroll_settings_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('payroll.settings.manage'::text)`; with check `app.bound_user_all_scope('payroll.settings.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.payroll_settings FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('payroll')`
- `payroll_settings_updated_at`: `BEFORE UPDATE ON public.payroll_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.payroll_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('payroll')`

### `salary_components`

An earning or deduction a salary is made of (IMP-078).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (code, id, kind, name, taxable, tenant_id, wage_class), UPDATE (active, name, taxable); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column       | Type                       | Null | Default    |
| ------------ | -------------------------- | ---- | ---------- |
| `id`         | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`  | `uuid`                     | no   |            |
| `code`       | `text`                     | no   |            |
| `name`       | `text`                     | no   |            |
| `kind`       | `text`                     | no   |            |
| `wage_class` | `text`                     | no   |            |
| `taxable`    | `boolean`                  | no   | `true`     |
| `active`     | `boolean`                  | no   | `true`     |
| `created_at` | `timestamp with time zone` | no   | `now()`    |
| `updated_at` | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `salary_components_pkey`: `PRIMARY KEY (id)`
- Unique `salary_components_tenant_id_code_key`: `UNIQUE (tenant_id, code)`
- Unique `salary_components_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `salary_components_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `salary_components_check`: `CHECK (((kind = 'deduction'::text) = (wage_class = 'none'::text)))`
- Check `salary_components_code_check`: `CHECK ((code ~ '^[A-Z][A-Z0-9_]{1,19}$'::text))`
- Check `salary_components_kind_check`: `CHECK ((kind = ANY (ARRAY['earning'::text, 'deduction'::text])))`
- Check `salary_components_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 80)))`
- Check `salary_components_wage_class_check`: `CHECK ((wage_class = ANY (ARRAY['wages'::text, 'excluded'::text, 'none'::text])))`

Row-level security policies:

- `salary_components_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.settings.manage'::text)`
- `salary_components_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.settings.manage'::text) OR app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR (EXISTS ( SELECT 1 FROM (employee_salary_lines l JOIN employee_salaries s ON (((s.tenant_id = l.tenant_id) AND (s.id = l.salary_id)))) WHERE ((l.tenant_id = salary_components.tenant_id) AND (l.component_id = salary_components.id) AND app.bound_user_is_employee(s.employee_id)))))`
- `salary_components_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('payroll.settings.manage'::text)`; with check `app.bound_user_all_scope('payroll.settings.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.salary_components FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('payroll')`
- `salary_components_updated_at`: `BEFORE UPDATE ON public.salary_components FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.salary_components DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('payroll')`

### `salary_structures`

A salary template: how CTC splits into components (IMP-078).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (description, id, name, tenant_id), UPDATE (active, description, name); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column        | Type                       | Null | Default    |
| ------------- | -------------------------- | ---- | ---------- |
| `id`          | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`   | `uuid`                     | no   |            |
| `name`        | `text`                     | no   |            |
| `description` | `text`                     | yes  |            |
| `active`      | `boolean`                  | no   | `true`     |
| `created_at`  | `timestamp with time zone` | no   | `now()`    |
| `updated_at`  | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `salary_structures_pkey`: `PRIMARY KEY (id)`
- Unique `salary_structures_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `salary_structures_tenant_id_name_key`: `UNIQUE (tenant_id, name)`
- Foreign key `salary_structures_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `salary_structures_description_check`: `CHECK ((length(description) <= 500))`
- Check `salary_structures_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 80)))`

Row-level security policies:

- `salary_structures_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.salary.manage'::text)`
- `salary_structures_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.settings.manage'::text) OR (EXISTS ( SELECT 1 FROM employee_salaries s WHERE ((s.tenant_id = salary_structures.tenant_id) AND (s.structure_id = salary_structures.id) AND app.bound_user_is_employee(s.employee_id)))))`
- `salary_structures_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('payroll.salary.manage'::text)`; with check `app.bound_user_all_scope('payroll.salary.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `salary_structures_updated_at`: `BEFORE UPDATE ON public.salary_structures FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `salary_structure_lines`

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (calc, component_id, id, position, structure_id, tenant_id, value), UPDATE (calc, position, value); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column         | Type                       | Null | Default    |
| -------------- | -------------------------- | ---- | ---------- |
| `id`           | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`    | `uuid`                     | no   |            |
| `structure_id` | `uuid`                     | no   |            |
| `component_id` | `uuid`                     | no   |            |
| `calc`         | `text`                     | no   |            |
| `value`        | `numeric(12,2)`            | yes  |            |
| `position`     | `smallint`                 | no   |            |
| `created_at`   | `timestamp with time zone` | no   | `now()`    |
| `updated_at`   | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `salary_structure_lines_pkey`: `PRIMARY KEY (id)`
- Unique `salary_structure_lines_structure_id_component_id_key`: `UNIQUE (structure_id, component_id)`
- Unique `salary_structure_lines_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `salary_structure_lines_tenant_id_component_id_fkey`: `FOREIGN KEY (tenant_id, component_id) REFERENCES salary_components(tenant_id, id)`
- Foreign key `salary_structure_lines_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `salary_structure_lines_tenant_id_structure_id_fkey`: `FOREIGN KEY (tenant_id, structure_id) REFERENCES salary_structures(tenant_id, id) ON DELETE CASCADE`
- Check `salary_structure_lines_calc_check`: `CHECK ((calc = ANY (ARRAY['fixed'::text, 'percent_ctc'::text, 'percent_basic'::text, 'balance'::text])))`
- Check `salary_structure_lines_check`: `CHECK ( CASE calc WHEN 'balance'::text THEN (value IS NULL) WHEN 'fixed'::text THEN ((value IS NOT NULL) AND (value >= (0)::numeric)) ELSE ((value IS NOT NULL) AND ((value >= (0)::numeric) AND (value <= (100)::numeric))) END)`
- Check `salary_structure_lines_position_check`: `CHECK ((("position" >= 1) AND ("position" <= 50)))`
- Index `salary_structure_lines_one_balance`: `btree (structure_id) WHERE (calc = 'balance'::text)`

Row-level security policies:

- `salary_structure_lines_delete` (restrictive, DELETE, to acube_app); using `app.bound_user_all_scope('payroll.salary.manage'::text)`
- `salary_structure_lines_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.salary.manage'::text)`
- `salary_structure_lines_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.settings.manage'::text))`
- `salary_structure_lines_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('payroll.salary.manage'::text)`; with check `app.bound_user_all_scope('payroll.salary.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `salary_structure_lines_updated_at`: `BEFORE UPDATE ON public.salary_structure_lines FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `employee_salaries`

An employee's salary from a date; never edited, superseded by a later revision (IMP-078).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (annual_ctc, effective_from, employee_id, id, reason, structure_id, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column           | Type                       | Null | Default                 |
| ---------------- | -------------------------- | ---- | ----------------------- |
| `id`             | `uuid`                     | no   | `uuidv7()`              |
| `tenant_id`      | `uuid`                     | no   |                         |
| `employee_id`    | `uuid`                     | no   |                         |
| `effective_from` | `date`                     | no   |                         |
| `annual_ctc`     | `numeric(12,2)`            | no   |                         |
| `structure_id`   | `uuid`                     | no   |                         |
| `reason`         | `text`                     | no   |                         |
| `created_by`     | `uuid`                     | yes  | `app.current_user_id()` |
| `created_at`     | `timestamp with time zone` | no   | `now()`                 |

Constraints and indexes:

- Primary key `employee_salaries_pkey`: `PRIMARY KEY (id)`
- Unique `employee_salaries_tenant_id_employee_id_effective_from_key`: `UNIQUE (tenant_id, employee_id, effective_from)`
- Unique `employee_salaries_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `employee_salaries_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `employee_salaries_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `employee_salaries_tenant_id_structure_id_fkey`: `FOREIGN KEY (tenant_id, structure_id) REFERENCES salary_structures(tenant_id, id)`
- Check `employee_salaries_annual_ctc_check`: `CHECK ((annual_ctc > (0)::numeric))`
- Check `employee_salaries_reason_check`: `CHECK (((length(btrim(reason)) >= 3) AND (length(btrim(reason)) <= 500)))`
- Index `employee_salaries_employee_idx`: `btree (tenant_id, employee_id, effective_from DESC)`

Row-level security policies:

- `employee_salaries_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_all_scope('payroll.salary.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))`
- `employee_salaries_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_is_employee(employee_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `employee_salary_lines`

The monthly amount of each component in a salary revision (IMP-078).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (component_id, id, monthly_amount, salary_id, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column           | Type            | Null | Default    |
| ---------------- | --------------- | ---- | ---------- |
| `id`             | `uuid`          | no   | `uuidv7()` |
| `tenant_id`      | `uuid`          | no   |            |
| `salary_id`      | `uuid`          | no   |            |
| `component_id`   | `uuid`          | no   |            |
| `monthly_amount` | `numeric(12,2)` | no   |            |

Constraints and indexes:

- Primary key `employee_salary_lines_pkey`: `PRIMARY KEY (id)`
- Unique `employee_salary_lines_salary_id_component_id_key`: `UNIQUE (salary_id, component_id)`
- Unique `employee_salary_lines_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `employee_salary_lines_tenant_id_component_id_fkey`: `FOREIGN KEY (tenant_id, component_id) REFERENCES salary_components(tenant_id, id)`
- Foreign key `employee_salary_lines_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `employee_salary_lines_tenant_id_salary_id_fkey`: `FOREIGN KEY (tenant_id, salary_id) REFERENCES employee_salaries(tenant_id, id)`
- Check `employee_salary_lines_monthly_amount_check`: `CHECK ((monthly_amount >= (0)::numeric))`

Row-level security policies:

- `employee_salary_lines_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_all_scope('payroll.salary.manage'::text) AND (EXISTS ( SELECT 1 FROM employee_salaries s WHERE ((s.tenant_id = employee_salary_lines.tenant_id) AND (s.id = employee_salary_lines.salary_id) AND (NOT app.bound_user_is_employee(s.employee_id))))))`
- `employee_salary_lines_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR (EXISTS ( SELECT 1 FROM employee_salaries s WHERE ((s.tenant_id = employee_salary_lines.tenant_id) AND (s.id = employee_salary_lines.salary_id) AND app.bound_user_is_employee(s.employee_id)))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `payroll_runs`

A company's payroll for one month (IMP-079); locked once approved.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (exit_case_id, id, kind, label, pay_date, period, tenant_id), UPDATE (input_marks, pay_date, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column         | Type                       | Null | Default                 | Description                                                                                                                         |
| -------------- | -------------------------- | ---- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | `uuid`                     | no   | `uuidv7()`              |                                                                                                                                     |
| `tenant_id`    | `uuid`                     | no   |                         |                                                                                                                                     |
| `period`       | `date`                     | no   |                         |                                                                                                                                     |
| `pay_date`     | `date`                     | no   |                         |                                                                                                                                     |
| `status`       | `text`                     | no   | `'draft'::text`         |                                                                                                                                     |
| `computed_at`  | `timestamp with time zone` | yes  |                         |                                                                                                                                     |
| `computed_by`  | `uuid`                     | yes  |                         |                                                                                                                                     |
| `approved_at`  | `timestamp with time zone` | yes  |                         |                                                                                                                                     |
| `approved_by`  | `uuid`                     | yes  |                         |                                                                                                                                     |
| `disbursed_at` | `timestamp with time zone` | yes  |                         |                                                                                                                                     |
| `disbursed_by` | `uuid`                     | yes  |                         |                                                                                                                                     |
| `created_by`   | `uuid`                     | yes  | `app.current_user_id()` |                                                                                                                                     |
| `created_at`   | `timestamp with time zone` | no   | `now()`                 |                                                                                                                                     |
| `updated_at`   | `timestamp with time zone` | no   | `now()`                 |                                                                                                                                     |
| `kind`         | `text`                     | no   | `'regular'::text`       | regular: the month's run; off_cycle: one-time pay outside it (IMP-092); settlement: one exit's full-and-final settlement (IMP-125). |
| `label`        | `text`                     | yes  |                         |                                                                                                                                     |
| `input_marks`  | `jsonb`                    | yes  |                         | SHA-256 per input category of what the last computation read (IMP-101); fingerprints only                                           |
| `exit_case_id` | `uuid`                     | yes  |                         | A settlement run's exit case (IMP-125); null for other runs.                                                                        |

Constraints and indexes:

- Primary key `payroll_runs_pkey`: `PRIMARY KEY (id)`
- Unique `payroll_runs_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `payroll_runs_exit_case_fkey`: `FOREIGN KEY (tenant_id, exit_case_id) REFERENCES exit_cases(tenant_id, id)`
- Foreign key `payroll_runs_tenant_id_approved_by_fkey`: `FOREIGN KEY (tenant_id, approved_by) REFERENCES users(tenant_id, id)`
- Foreign key `payroll_runs_tenant_id_computed_by_fkey`: `FOREIGN KEY (tenant_id, computed_by) REFERENCES users(tenant_id, id)`
- Foreign key `payroll_runs_tenant_id_disbursed_by_fkey`: `FOREIGN KEY (tenant_id, disbursed_by) REFERENCES users(tenant_id, id)`
- Foreign key `payroll_runs_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `payroll_runs_check`: `CHECK (((pay_date >= period) AND ((kind = 'settlement'::text) OR (pay_date < (period + '2 mons'::interval)))))`
- Check `payroll_runs_check1`: `CHECK (((status = 'draft'::text) OR ((computed_at IS NOT NULL) AND (computed_by IS NOT NULL))))`
- Check `payroll_runs_check2`: `CHECK (((status = ANY (ARRAY['approved'::text, 'disbursed'::text])) = ((approved_at IS NOT NULL) AND (approved_by IS NOT NULL))))`
- Check `payroll_runs_check3`: `CHECK (((status = 'disbursed'::text) = ((disbursed_at IS NOT NULL) AND (disbursed_by IS NOT NULL))))`
- Check `payroll_runs_input_marks_check`: `CHECK (((input_marks IS NULL) OR (jsonb_typeof(input_marks) = 'object'::text)))`
- Check `payroll_runs_kind_check`: `CHECK ((kind = ANY (ARRAY['regular'::text, 'off_cycle'::text, 'settlement'::text])))`
- Check `payroll_runs_label_check`: `CHECK ((((kind = 'regular'::text) AND (label IS NULL)) OR ((kind = ANY (ARRAY['off_cycle'::text, 'settlement'::text])) AND (label IS NOT NULL) AND ((length(btrim(label)) >= 3) AND (length(btrim(label)) <= 80)))))`
- Check `payroll_runs_maker_checker`: `CHECK (((approved_by IS NULL) OR (approved_by <> computed_by)))`
- Check `payroll_runs_period_check`: `CHECK ((EXTRACT(day FROM period) = (1)::numeric))`
- Check `payroll_runs_settlement_case`: `CHECK (((kind = 'settlement'::text) = (exit_case_id IS NOT NULL)))`
- Check `payroll_runs_status_check`: `CHECK ((status = ANY (ARRAY['draft'::text, 'computed'::text, 'approved'::text, 'disbursed'::text])))`
- Index `payroll_runs_one_regular_a_month`: `btree (tenant_id, period) WHERE (kind = 'regular'::text)`
- Index `payroll_runs_one_settlement_an_exit`: `btree (tenant_id, exit_case_id) WHERE (kind = 'settlement'::text)`
- Index `payroll_runs_period`: `btree (tenant_id, period)`

Row-level security policies:

- `payroll_runs_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_all_scope('payroll.runs.manage'::text) AND (status = 'draft'::text))`
- `payroll_runs_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text) OR ((status = 'disbursed'::text) AND app.bound_user_paid_in(id)))`
- `payroll_runs_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text))`; with check `CASE WHEN (status = 'approved'::text) THEN app.bound_user_all_scope('payroll.runs.approve'::text) ELSE app.bound_user_all_scope('payroll.runs.manage'::text) END`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_runs_arrears_unchanged`: `BEFORE UPDATE ON public.payroll_runs FOR EACH ROW EXECUTE FUNCTION app.payroll_arrears_unchanged()`
- `payroll_runs_claims_agree`: `BEFORE UPDATE OF status ON public.payroll_runs FOR EACH ROW EXECUTE FUNCTION app.payroll_run_claims_agree()`
- `payroll_runs_leavers_settled`: `BEFORE UPDATE OF status ON public.payroll_runs FOR EACH ROW EXECUTE FUNCTION app.payroll_run_leavers_settled()`
- `payroll_runs_lifecycle_lock`: `BEFORE UPDATE ON public.payroll_runs FOR EACH STATEMENT EXECUTE FUNCTION app.payroll_lifecycle_statement_lock()`
- `payroll_runs_settlement_moves_case`: `AFTER INSERT OR UPDATE OF status ON public.payroll_runs FOR EACH ROW EXECUTE FUNCTION app.payroll_settlement_moves_case()`
- `payroll_runs_settlement_opens`: `BEFORE INSERT ON public.payroll_runs FOR EACH ROW EXECUTE FUNCTION app.payroll_settlement_opens()`
- `payroll_runs_transition`: `BEFORE UPDATE ON public.payroll_runs FOR EACH ROW EXECUTE FUNCTION app.payroll_run_transition()`

### `payroll_run_lines`

One employee's computed pay in one run (IMP-079); the payslip once disbursed.

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (arrears_earnings, deductions, employee_id, error, esi_employee, esi_employer, flags, gross, held, id, lop_days, lop_leave_days, lwf_employee, lwf_employer, monthly_earnings, net, paid_days, pan_last5, period_days, pf_admin, pf_edli, pf_employee, pf_employer_epf, pf_eps, pf_wages, projected_taxable, pt, reimbursed, run_id, salary_id, taxable, tds, tenant_id, variable_earnings); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column              | Type                       | Null | Default        | Description                                                                  |
| ------------------- | -------------------------- | ---- | -------------- | ---------------------------------------------------------------------------- |
| `id`                | `uuid`                     | no   | `uuidv7()`     |                                                                              |
| `tenant_id`         | `uuid`                     | no   |                |                                                                              |
| `run_id`            | `uuid`                     | no   |                |                                                                              |
| `employee_id`       | `uuid`                     | no   |                |                                                                              |
| `salary_id`         | `uuid`                     | yes  |                |                                                                              |
| `period_days`       | `smallint`                 | no   |                |                                                                              |
| `paid_days`         | `numeric(3,1)`             | no   |                |                                                                              |
| `lop_days`          | `numeric(3,1)`             | no   | `0`            |                                                                              |
| `gross`             | `numeric(12,2)`            | no   |                |                                                                              |
| `taxable`           | `numeric(12,2)`            | no   |                |                                                                              |
| `deductions`        | `numeric(12,2)`            | no   |                |                                                                              |
| `net`               | `numeric(12,2)`            | no   |                |                                                                              |
| `pf_wages`          | `numeric(12,2)`            | no   | `0`            |                                                                              |
| `pf_employee`       | `numeric(12,2)`            | no   | `0`            |                                                                              |
| `pf_employer_epf`   | `numeric(12,2)`            | no   | `0`            |                                                                              |
| `pf_eps`            | `numeric(12,2)`            | no   | `0`            |                                                                              |
| `pf_edli`           | `numeric(12,2)`            | no   | `0`            |                                                                              |
| `pf_admin`          | `numeric(12,2)`            | no   | `0`            |                                                                              |
| `esi_employee`      | `numeric(12,2)`            | no   | `0`            |                                                                              |
| `esi_employer`      | `numeric(12,2)`            | no   | `0`            |                                                                              |
| `pt`                | `numeric(12,2)`            | no   | `0`            |                                                                              |
| `lwf_employee`      | `numeric(12,2)`            | no   | `0`            |                                                                              |
| `lwf_employer`      | `numeric(12,2)`            | no   | `0`            |                                                                              |
| `tds`               | `numeric(12,2)`            | no   | `0`            |                                                                              |
| `projected_taxable` | `numeric(14,2)`            | no   | `0`            |                                                                              |
| `held`              | `boolean`                  | no   | `false`        |                                                                              |
| `flags`             | `text[]`                   | no   | `'{}'::text[]` |                                                                              |
| `error`             | `text`                     | yes  |                |                                                                              |
| `created_at`        | `timestamp with time zone` | no   | `now()`        |                                                                              |
| `monthly_earnings`  | `numeric(12,2)`            | no   | `0`            | The salary's full-month earnings before proration (IMP-091).                 |
| `variable_earnings` | `numeric(12,2)`            | no   | `0`            | The month's one-time earnings, unprorated, included in gross (IMP-091).      |
| `arrears_earnings`  | `numeric(12,2)`            | no   | `0`            | Arrears for earlier months, included in gross (IMP-093).                     |
| `lop_leave_days`    | `numeric(3,1)`             | no   | `0`            | Loss-of-pay days from approved unpaid leave, included in lop_days (IMP-095). |
| `pan_last5`         | `text`                     | yes  |                |                                                                              |
| `reimbursed`        | `numeric(12,2)`            | no   | `0`            | Reimbursement claims paid, included in gross (IMP-112).                      |

Constraints and indexes:

- Primary key `payroll_run_lines_pkey`: `PRIMARY KEY (id)`
- Unique `payroll_run_lines_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `payroll_run_lines_tenant_id_run_id_employee_id_key`: `UNIQUE (tenant_id, run_id, employee_id)`
- Foreign key `payroll_run_lines_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `payroll_run_lines_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `payroll_run_lines_tenant_id_run_id_fkey`: `FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs(tenant_id, id)`
- Foreign key `payroll_run_lines_tenant_id_salary_id_fkey`: `FOREIGN KEY (tenant_id, salary_id) REFERENCES employee_salaries(tenant_id, id)`
- Check `payroll_run_lines_arrears_earnings_check`: `CHECK (((arrears_earnings >= (0)::numeric) AND (arrears_earnings <= (gross - variable_earnings))))`
- Check `payroll_run_lines_check`: `CHECK (((paid_days >= (0)::numeric) AND (paid_days <= (period_days)::numeric)))`
- Check `payroll_run_lines_check1`: `CHECK ((net = (gross - deductions)))`
- Check `payroll_run_lines_deductions_check`: `CHECK ((deductions >= (0)::numeric))`
- Check `payroll_run_lines_error_check`: `CHECK ((error = ANY (ARRAY['no_salary'::text, 'no_bank'::text, 'negative_net'::text])))`
- Check `payroll_run_lines_flags_check`: `CHECK ((flags <@ ARRAY['joiner'::text, 'leaver'::text, 'lop'::text, 'held'::text, 'no_pan'::text]))`
- Check `payroll_run_lines_gross_check`: `CHECK ((gross >= (0)::numeric))`
- Check `payroll_run_lines_lop_days_check`: `CHECK ((lop_days >= (0)::numeric))`
- Check `payroll_run_lines_lop_leave_days_check`: `CHECK (((lop_leave_days >= (0)::numeric) AND (lop_leave_days <= lop_days)))`
- Check `payroll_run_lines_monthly_earnings_check`: `CHECK ((monthly_earnings >= (0)::numeric))`
- Check `payroll_run_lines_no_salary_check`: `CHECK (((error IS DISTINCT FROM 'no_salary'::text) OR (salary_id IS NULL)))`
- Check `payroll_run_lines_pan_last5_check`: `CHECK ((pan_last5 ~ '^[0-9]{4}[A-Z]$'::text))`
- Check `payroll_run_lines_period_days_check`: `CHECK (((period_days >= 1) AND (period_days <= 31)))`
- Check `payroll_run_lines_reimbursed_check`: `CHECK (((reimbursed >= (0)::numeric) AND (reimbursed <= ((gross - variable_earnings) - arrears_earnings))))`
- Check `payroll_run_lines_taxable_check`: `CHECK ((taxable >= (0)::numeric))`
- Check `payroll_run_lines_variable_earnings_check`: `CHECK (((variable_earnings >= (0)::numeric) AND (variable_earnings <= gross)))`

Row-level security policies:

- `payroll_run_lines_delete` (restrictive, DELETE, to acube_app); using `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `payroll_run_lines_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `payroll_run_lines_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text) OR (app.bound_user_is_employee(employee_id) AND (EXISTS ( SELECT 1 FROM payroll_runs p WHERE ((p.tenant_id = payroll_run_lines.tenant_id) AND (p.id = payroll_run_lines.run_id) AND (p.status = 'disbursed'::text))))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_run_lines_guard`: `BEFORE INSERT OR DELETE OR UPDATE ON public.payroll_run_lines FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard()`
- `payroll_run_lines_kind`: `BEFORE INSERT ON public.payroll_run_lines FOR EACH ROW EXECUTE FUNCTION app.payroll_off_cycle_inputs()`

### `payroll_run_line_items`

An earning or deduction on a run line (IMP-079); statutory deductions have no component.

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (amount, code, component_id, id, kind, line_id, name, position, tenant_id); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column         | Type            | Null | Default    |
| -------------- | --------------- | ---- | ---------- |
| `id`           | `uuid`          | no   | `uuidv7()` |
| `tenant_id`    | `uuid`          | no   |            |
| `line_id`      | `uuid`          | no   |            |
| `component_id` | `uuid`          | yes  |            |
| `code`         | `text`          | no   |            |
| `name`         | `text`          | no   |            |
| `kind`         | `text`          | no   |            |
| `amount`       | `numeric(12,2)` | no   |            |
| `position`     | `smallint`      | no   |            |

Constraints and indexes:

- Primary key `payroll_run_line_items_pkey`: `PRIMARY KEY (id)`
- Unique `payroll_run_line_items_line_id_position_key`: `UNIQUE (line_id, "position")`
- Unique `payroll_run_line_items_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `payroll_run_line_items_tenant_id_component_id_fkey`: `FOREIGN KEY (tenant_id, component_id) REFERENCES salary_components(tenant_id, id)`
- Foreign key `payroll_run_line_items_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `payroll_run_line_items_tenant_id_line_id_fkey`: `FOREIGN KEY (tenant_id, line_id) REFERENCES payroll_run_lines(tenant_id, id) ON DELETE CASCADE`
- Check `payroll_run_line_items_amount_check`: `CHECK ((amount >= (0)::numeric))`
- Check `payroll_run_line_items_code_check`: `CHECK ((code ~ '^[A-Z][A-Z0-9_]{1,19}$'::text))`
- Check `payroll_run_line_items_kind_check`: `CHECK ((kind = ANY (ARRAY['earning'::text, 'deduction'::text])))`
- Check `payroll_run_line_items_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 80)))`
- Check `payroll_run_line_items_position_check`: `CHECK ((("position" >= 1) AND ("position" <= 100)))`

Row-level security policies:

- `payroll_run_line_items_delete` (restrictive, DELETE, to acube_app); using `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `payroll_run_line_items_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `payroll_run_line_items_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text) OR (EXISTS ( SELECT 1 FROM (payroll_run_lines l JOIN payroll_runs p ON (((p.tenant_id = l.tenant_id) AND (p.id = l.run_id)))) WHERE ((l.tenant_id = payroll_run_line_items.tenant_id) AND (l.id = payroll_run_line_items.line_id) AND (p.status = 'disbursed'::text) AND app.bound_user_is_employee(l.employee_id)))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_run_line_items_guard`: `BEFORE INSERT OR DELETE OR UPDATE ON public.payroll_run_line_items FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard()`

### `payroll_run_line_salaries`

The salary revisions a monthly run line paid, each for its part of the month (IMP-094).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (from_date, line_id, lop_leave_days, paid_days, position, salary_id, tenant_id, to_date); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column           | Type           | Null | Default |
| ---------------- | -------------- | ---- | ------- |
| `tenant_id`      | `uuid`         | no   |         |
| `run_id`         | `uuid`         | no   |         |
| `line_id`        | `uuid`         | no   |         |
| `position`       | `smallint`     | no   |         |
| `salary_id`      | `uuid`         | no   |         |
| `from_date`      | `date`         | no   |         |
| `to_date`        | `date`         | no   |         |
| `paid_days`      | `numeric(4,1)` | no   |         |
| `lop_leave_days` | `numeric(3,1)` | no   | `0`     |

Constraints and indexes:

- Primary key `payroll_run_line_salaries_pkey`: `PRIMARY KEY (tenant_id, line_id, "position")`
- Unique `payroll_run_line_salaries_tenant_id_line_id_salary_id_key`: `UNIQUE (tenant_id, line_id, salary_id)`
- Foreign key `payroll_run_line_salaries_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `payroll_run_line_salaries_tenant_id_line_id_fkey`: `FOREIGN KEY (tenant_id, line_id) REFERENCES payroll_run_lines(tenant_id, id) ON DELETE CASCADE`
- Foreign key `payroll_run_line_salaries_tenant_id_run_id_fkey`: `FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs(tenant_id, id)`
- Foreign key `payroll_run_line_salaries_tenant_id_salary_id_fkey`: `FOREIGN KEY (tenant_id, salary_id) REFERENCES employee_salaries(tenant_id, id)`
- Check `payroll_run_line_salaries_check`: `CHECK ((to_date >= from_date))`
- Check `payroll_run_line_salaries_lop_leave_days_check`: `CHECK (((lop_leave_days >= (0)::numeric) AND (lop_leave_days <= (((to_date - from_date) + 1))::numeric)))`
- Check `payroll_run_line_salaries_paid_days_check`: `CHECK ((paid_days >= (0)::numeric))`
- Check `payroll_run_line_salaries_position_check`: `CHECK ((("position" >= 1) AND ("position" <= 31)))`

Row-level security policies:

- `payroll_run_line_salaries_delete` (restrictive, DELETE, to acube_app); using `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `payroll_run_line_salaries_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `payroll_run_line_salaries_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text) OR (EXISTS ( SELECT 1 FROM (payroll_run_lines l JOIN payroll_runs p ON (((p.tenant_id = l.tenant_id) AND (p.id = l.run_id)))) WHERE ((l.tenant_id = payroll_run_line_salaries.tenant_id) AND (l.id = payroll_run_line_salaries.line_id) AND (p.status = 'disbursed'::text) AND app.bound_user_is_employee(l.employee_id)))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_run_line_salaries_fill`: `BEFORE INSERT ON public.payroll_run_line_salaries FOR EACH ROW EXECUTE FUNCTION app.payroll_line_salary_row()`
- `payroll_run_line_salaries_guard`: `BEFORE INSERT OR DELETE OR UPDATE ON public.payroll_run_line_salaries FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard()`
- `payroll_run_line_salaries_whole`: `AFTER INSERT OR DELETE ON public.payroll_run_line_salaries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.payroll_line_salaries_whole()`

### `payroll_run_lop`

Loss-of-pay days, in half days, for one employee in one run (IMP-079; entered until attendance feeds it).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (days, employee_id, run_id, tenant_id), UPDATE (days); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column        | Type                       | Null | Default |
| ------------- | -------------------------- | ---- | ------- |
| `tenant_id`   | `uuid`                     | no   |         |
| `run_id`      | `uuid`                     | no   |         |
| `employee_id` | `uuid`                     | no   |         |
| `days`        | `numeric(3,1)`             | no   |         |
| `created_at`  | `timestamp with time zone` | no   | `now()` |
| `updated_at`  | `timestamp with time zone` | no   | `now()` |

Constraints and indexes:

- Primary key `payroll_run_lop_pkey`: `PRIMARY KEY (tenant_id, run_id, employee_id)`
- Foreign key `payroll_run_lop_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `payroll_run_lop_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `payroll_run_lop_tenant_id_run_id_fkey`: `FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs(tenant_id, id)`
- Check `payroll_run_lop_days_check`: `CHECK (((days > (0)::numeric) AND (days <= (31)::numeric) AND ((days * (2)::numeric) = trunc((days * (2)::numeric)))))`

Row-level security policies:

- `payroll_run_lop_delete` (restrictive, DELETE, to acube_app); using `(app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))`
- `payroll_run_lop_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))`
- `payroll_run_lop_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text))`
- `payroll_run_lop_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))`; with check `(app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_run_lop_guard`: `BEFORE INSERT OR DELETE OR UPDATE ON public.payroll_run_lop FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard()`
- `payroll_run_lop_kind`: `BEFORE INSERT ON public.payroll_run_lop FOR EACH ROW EXECUTE FUNCTION app.payroll_off_cycle_inputs()`
- `payroll_run_lop_updated_at`: `BEFORE UPDATE ON public.payroll_run_lop FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `payroll_run_variable`

One-time pay or deduction for one employee in one run (IMP-079).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (amount, component_id, employee_id, id, note, run_id, tenant_id); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column         | Type                       | Null | Default                 |
| -------------- | -------------------------- | ---- | ----------------------- |
| `id`           | `uuid`                     | no   | `uuidv7()`              |
| `tenant_id`    | `uuid`                     | no   |                         |
| `run_id`       | `uuid`                     | no   |                         |
| `employee_id`  | `uuid`                     | no   |                         |
| `component_id` | `uuid`                     | no   |                         |
| `amount`       | `numeric(12,2)`            | no   |                         |
| `note`         | `text`                     | yes  |                         |
| `created_by`   | `uuid`                     | yes  | `app.current_user_id()` |
| `created_at`   | `timestamp with time zone` | no   | `now()`                 |

Constraints and indexes:

- Primary key `payroll_run_variable_pkey`: `PRIMARY KEY (id)`
- Unique `payroll_run_variable_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `payroll_run_variable_tenant_id_component_id_fkey`: `FOREIGN KEY (tenant_id, component_id) REFERENCES salary_components(tenant_id, id)`
- Foreign key `payroll_run_variable_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `payroll_run_variable_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `payroll_run_variable_tenant_id_run_id_fkey`: `FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs(tenant_id, id)`
- Check `payroll_run_variable_amount_check`: `CHECK ((amount > (0)::numeric))`
- Check `payroll_run_variable_note_check`: `CHECK ((length(note) <= 200))`
- Index `payroll_run_variable_run_idx`: `btree (tenant_id, run_id)`

Row-level security policies:

- `payroll_run_variable_delete` (restrictive, DELETE, to acube_app); using `(app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))`
- `payroll_run_variable_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))`
- `payroll_run_variable_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_run_variable_guard`: `BEFORE INSERT OR DELETE OR UPDATE ON public.payroll_run_variable FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard()`
- `payroll_run_variable_settlement`: `BEFORE INSERT ON public.payroll_run_variable FOR EACH ROW EXECUTE FUNCTION app.payroll_settlement_inputs()`

### `payroll_run_arrears`

Arrears a monthly run pays one employee for one earlier month (IMP-093).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (amount, employee_id, excluded, for_period, paid_salary_id, prior, run_id, salary_id, taxable, tenant_id, wages); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column           | Type                       | Null | Default |
| ---------------- | -------------------------- | ---- | ------- |
| `tenant_id`      | `uuid`                     | no   |         |
| `run_id`         | `uuid`                     | no   |         |
| `employee_id`    | `uuid`                     | no   |         |
| `for_period`     | `date`                     | no   |         |
| `salary_id`      | `uuid`                     | no   |         |
| `paid_salary_id` | `uuid`                     | yes  |         |
| `effective_from` | `date`                     | no   |         |
| `recorded_at`    | `timestamp with time zone` | no   |         |
| `amount`         | `numeric(12,2)`            | no   |         |
| `taxable`        | `numeric(12,2)`            | no   |         |
| `wages`          | `numeric(12,2)`            | no   |         |
| `excluded`       | `numeric(12,2)`            | no   |         |
| `prior`          | `numeric(12,2)`            | no   | `0`     |

Constraints and indexes:

- Primary key `payroll_run_arrears_pkey`: `PRIMARY KEY (tenant_id, run_id, employee_id, for_period)`
- Foreign key `payroll_run_arrears_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `payroll_run_arrears_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `payroll_run_arrears_tenant_id_paid_salary_id_fkey`: `FOREIGN KEY (tenant_id, paid_salary_id) REFERENCES employee_salaries(tenant_id, id)`
- Foreign key `payroll_run_arrears_tenant_id_run_id_fkey`: `FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs(tenant_id, id)`
- Foreign key `payroll_run_arrears_tenant_id_salary_id_fkey`: `FOREIGN KEY (tenant_id, salary_id) REFERENCES employee_salaries(tenant_id, id)`
- Check `payroll_run_arrears_amount_check`: `CHECK ((amount > (0)::numeric))`
- Check `payroll_run_arrears_check`: `CHECK (((taxable >= (0)::numeric) AND (taxable <= amount)))`
- Check `payroll_run_arrears_check1`: `CHECK (((excluded >= (0)::numeric) AND ((wages + excluded) <= amount)))`
- Check `payroll_run_arrears_check2`: `CHECK ((paid_salary_id IS DISTINCT FROM salary_id))`
- Check `payroll_run_arrears_for_period_check`: `CHECK ((EXTRACT(day FROM for_period) = (1)::numeric))`
- Check `payroll_run_arrears_prior_check`: `CHECK ((prior >= (0)::numeric))`
- Check `payroll_run_arrears_wages_check`: `CHECK ((wages >= (0)::numeric))`
- Index `payroll_run_arrears_month_idx`: `btree (tenant_id, employee_id, for_period)`

Row-level security policies:

- `payroll_run_arrears_delete` (restrictive, DELETE, to acube_app); using `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `payroll_run_arrears_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `payroll_run_arrears_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_run_arrears_guard`: `BEFORE INSERT OR DELETE OR UPDATE ON public.payroll_run_arrears FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard()`
- `payroll_run_arrears_row`: `BEFORE INSERT ON public.payroll_run_arrears FOR EACH ROW EXECUTE FUNCTION app.payroll_arrears_row()`

### `payroll_run_holds`

A salary computed and taxed but not paid to the bank in this run (IMP-079).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (employee_id, reason, run_id, tenant_id); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column        | Type                       | Null | Default                 |
| ------------- | -------------------------- | ---- | ----------------------- |
| `tenant_id`   | `uuid`                     | no   |                         |
| `run_id`      | `uuid`                     | no   |                         |
| `employee_id` | `uuid`                     | no   |                         |
| `reason`      | `text`                     | no   |                         |
| `created_by`  | `uuid`                     | yes  | `app.current_user_id()` |
| `created_at`  | `timestamp with time zone` | no   | `now()`                 |

Constraints and indexes:

- Primary key `payroll_run_holds_pkey`: `PRIMARY KEY (tenant_id, run_id, employee_id)`
- Foreign key `payroll_run_holds_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `payroll_run_holds_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `payroll_run_holds_tenant_id_run_id_fkey`: `FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs(tenant_id, id)`
- Check `payroll_run_holds_reason_check`: `CHECK (((length(btrim(reason)) >= 3) AND (length(btrim(reason)) <= 300)))`

Row-level security policies:

- `payroll_run_holds_delete` (restrictive, DELETE, to acube_app); using `(app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))`
- `payroll_run_holds_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_all_scope('payroll.runs.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))`
- `payroll_run_holds_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_run_holds_guard`: `BEFORE INSERT OR DELETE OR UPDATE ON public.payroll_run_holds FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard()`
- `payroll_run_holds_settlement`: `BEFORE INSERT ON public.payroll_run_holds FOR EACH ROW EXECUTE FUNCTION app.payroll_settlement_inputs()`

### `payroll_hold_releases`

A held salary released after approval, paid in a later bank advice batch (IMP-090).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (employee_id, reason, run_id, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column        | Type                       | Null | Default                 |
| ------------- | -------------------------- | ---- | ----------------------- |
| `tenant_id`   | `uuid`                     | no   |                         |
| `run_id`      | `uuid`                     | no   |                         |
| `employee_id` | `uuid`                     | no   |                         |
| `reason`      | `text`                     | no   |                         |
| `released_by` | `uuid`                     | no   | `app.current_user_id()` |
| `released_at` | `timestamp with time zone` | no   | `now()`                 |

Constraints and indexes:

- Primary key `payroll_hold_releases_pkey`: `PRIMARY KEY (tenant_id, run_id, employee_id)`
- Foreign key `payroll_hold_releases_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `payroll_hold_releases_tenant_id_released_by_fkey`: `FOREIGN KEY (tenant_id, released_by) REFERENCES users(tenant_id, id)`
- Foreign key `payroll_hold_releases_tenant_id_run_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, run_id, employee_id) REFERENCES payroll_run_lines(tenant_id, run_id, employee_id)`
- Check `payroll_hold_releases_reason_check`: `CHECK (((length(btrim(reason)) >= 3) AND (length(btrim(reason)) <= 300)))`

Row-level security policies:

- `payroll_hold_releases_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_all_scope('payroll.runs.approve'::text) AND (NOT app.bound_user_is_employee(employee_id)) AND (EXISTS ( SELECT 1 FROM (payroll_run_lines l JOIN payroll_runs r ON (((r.tenant_id = l.tenant_id) AND (r.id = l.run_id)))) WHERE ((l.tenant_id = payroll_hold_releases.tenant_id) AND (l.run_id = payroll_hold_releases.run_id) AND (l.employee_id = payroll_hold_releases.employee_id) AND l.held AND (l.net > (0)::numeric) AND (r.status = ANY (ARRAY['approved'::text, 'disbursed'::text])) AND (r.computed_by IS DISTINCT FROM app.current_user_id())))) AND app.payroll_release_has_bank(employee_id))`
- `payroll_hold_releases_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_hold_releases_append_only`: `BEFORE DELETE OR UPDATE ON public.payroll_hold_releases FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `payroll_hold_releases_no_truncate`: `BEFORE TRUNCATE ON public.payroll_hold_releases FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `payroll_run_unlocks`

A request to unlock an approved payroll run, and its decision (IMP-098); never deleted.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (reason, run_id, tenant_id), UPDATE (decision_note, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default                 |
| -------------------- | -------------------------- | ---- | ----------------------- |
| `id`                 | `uuid`                     | no   | `uuidv7()`              |
| `tenant_id`          | `uuid`                     | no   |                         |
| `run_id`             | `uuid`                     | no   |                         |
| `reason`             | `text`                     | no   |                         |
| `requested_by`       | `uuid`                     | no   | `app.current_user_id()` |
| `requested_at`       | `timestamp with time zone` | no   | `now()`                 |
| `status`             | `text`                     | no   | `'pending'::text`       |
| `decided_by`         | `uuid`                     | yes  |                         |
| `decided_at`         | `timestamp with time zone` | yes  |                         |
| `decision_note`      | `text`                     | yes  |                         |
| `approved_by_before` | `uuid`                     | yes  |                         |
| `approved_at_before` | `timestamp with time zone` | yes  |                         |

Constraints and indexes:

- Primary key `payroll_run_unlocks_pkey`: `PRIMARY KEY (id)`
- Unique `payroll_run_unlocks_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `payroll_run_unlocks_tenant_id_approved_by_before_fkey`: `FOREIGN KEY (tenant_id, approved_by_before) REFERENCES users(tenant_id, id)`
- Foreign key `payroll_run_unlocks_tenant_id_decided_by_fkey`: `FOREIGN KEY (tenant_id, decided_by) REFERENCES users(tenant_id, id)`
- Foreign key `payroll_run_unlocks_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `payroll_run_unlocks_tenant_id_requested_by_fkey`: `FOREIGN KEY (tenant_id, requested_by) REFERENCES users(tenant_id, id)`
- Foreign key `payroll_run_unlocks_tenant_id_run_id_fkey`: `FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs(tenant_id, id)`
- Check `payroll_run_unlocks_check`: `CHECK (((status = 'pending'::text) = ((decided_by IS NULL) AND (decided_at IS NULL))))`
- Check `payroll_run_unlocks_check1`: `CHECK (((status <> 'declined'::text) OR (decision_note IS NOT NULL)))`
- Check `payroll_run_unlocks_check2`: `CHECK (((status = 'approved'::text) = ((approved_by_before IS NOT NULL) AND (approved_at_before IS NOT NULL))))`
- Check `payroll_run_unlocks_decision_note_check`: `CHECK (((length(btrim(decision_note)) >= 3) AND (length(btrim(decision_note)) <= 300)))`
- Check `payroll_run_unlocks_maker_checker`: `CHECK (((decided_by IS NULL) OR (decided_by <> requested_by)))`
- Check `payroll_run_unlocks_reason_check`: `CHECK (((length(btrim(reason)) >= 3) AND (length(btrim(reason)) <= 300)))`
- Check `payroll_run_unlocks_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'declined'::text])))`
- Index `payroll_run_unlocks_one_open`: `btree (tenant_id, run_id) WHERE (status = 'pending'::text)`

Row-level security policies:

- `payroll_run_unlocks_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `payroll_run_unlocks_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text))`
- `payroll_run_unlocks_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_all_scope('payroll.runs.approve'::text) AND (requested_by IS DISTINCT FROM app.current_user_id()))`; with check `app.bound_user_all_scope('payroll.runs.approve'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_run_unlocks_append_only`: `BEFORE DELETE ON public.payroll_run_unlocks FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `payroll_run_unlocks_apply`: `AFTER UPDATE ON public.payroll_run_unlocks FOR EACH ROW EXECUTE FUNCTION app.payroll_unlock_apply()`
- `payroll_run_unlocks_lifecycle_lock`: `BEFORE UPDATE ON public.payroll_run_unlocks FOR EACH STATEMENT EXECUTE FUNCTION app.payroll_lifecycle_statement_lock()`
- `payroll_run_unlocks_no_truncate`: `BEFORE TRUNCATE ON public.payroll_run_unlocks FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `payroll_run_unlocks_write`: `BEFORE INSERT OR UPDATE ON public.payroll_run_unlocks FOR EACH ROW EXECUTE FUNCTION app.payroll_unlock_write()`

### `payroll_bank_advices`

A payment batch of an approved payroll run: batch 1 from its first export, later ones for salaries released since (IMP-088, IMP-090).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (id, reference, run_id, sequence, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column       | Type                       | Null | Default                 |
| ------------ | -------------------------- | ---- | ----------------------- |
| `tenant_id`  | `uuid`                     | no   |                         |
| `id`         | `uuid`                     | no   |                         |
| `run_id`     | `uuid`                     | no   |                         |
| `reference`  | `text`                     | no   |                         |
| `created_by` | `uuid`                     | no   | `app.current_user_id()` |
| `created_at` | `timestamp with time zone` | no   | `now()`                 |
| `sequence`   | `smallint`                 | no   | `1`                     |

Constraints and indexes:

- Primary key `payroll_bank_advices_pkey`: `PRIMARY KEY (tenant_id, id)`
- Unique `payroll_bank_advices_run_sequence_key`: `UNIQUE (tenant_id, run_id, sequence)`
- Unique `payroll_bank_advices_tenant_id_reference_key`: `UNIQUE (tenant_id, reference)`
- Foreign key `payroll_bank_advices_tenant_id_created_by_fkey`: `FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)`
- Foreign key `payroll_bank_advices_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `payroll_bank_advices_tenant_id_run_id_fkey`: `FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs(tenant_id, id)`
- Check `payroll_bank_advices_reference_check`: `CHECK ((reference ~ '^SAL-[0-9]{6}-[0-9A-F]{8}$'::text))`
- Check `payroll_bank_advices_sequence_check`: `CHECK ((sequence >= 1))`

Row-level security policies:

- `payroll_bank_advices_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_all_scope('payroll.runs.manage'::text) AND (EXISTS ( SELECT 1 FROM payroll_runs r WHERE ((r.tenant_id = payroll_bank_advices.tenant_id) AND (r.id = payroll_bank_advices.run_id) AND (r.status = ANY (ARRAY['approved'::text, 'disbursed'::text]))))))`
- `payroll_bank_advices_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_bank_advices_append_only`: `BEFORE DELETE OR UPDATE ON public.payroll_bank_advices FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `payroll_bank_advices_no_truncate`: `BEFORE TRUNCATE ON public.payroll_bank_advices FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `payroll_bank_advices_order`: `BEFORE INSERT ON public.payroll_bank_advices FOR EACH ROW EXECUTE FUNCTION app.payroll_bank_advice_order()`

### `payroll_bank_advice_payments`

One salary payment in a bank advice: the account and the amount, never the account number (IMP-088).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (advice_id, amount, bank_account_id, employee_id, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type            | Null | Default |
| ----------------- | --------------- | ---- | ------- |
| `tenant_id`       | `uuid`          | no   |         |
| `advice_id`       | `uuid`          | no   |         |
| `employee_id`     | `uuid`          | no   |         |
| `bank_account_id` | `uuid`          | no   |         |
| `amount`          | `numeric(12,2)` | no   |         |

Constraints and indexes:

- Primary key `payroll_bank_advice_payments_pkey`: `PRIMARY KEY (tenant_id, advice_id, employee_id)`
- Foreign key `payroll_bank_advice_payments_tenant_id_advice_id_fkey`: `FOREIGN KEY (tenant_id, advice_id) REFERENCES payroll_bank_advices(tenant_id, id)`
- Foreign key `payroll_bank_advice_payments_tenant_id_bank_account_id_emp_fkey`: `FOREIGN KEY (tenant_id, bank_account_id, employee_id) REFERENCES employee_bank_accounts(tenant_id, id, employee_id)`
- Foreign key `payroll_bank_advice_payments_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `payroll_bank_advice_payments_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `payroll_bank_advice_payments_amount_check`: `CHECK ((amount > (0)::numeric))`

Row-level security policies:

- `payroll_bank_advice_payments_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_all_scope('payroll.runs.manage'::text) AND (EXISTS ( SELECT 1 FROM payroll_bank_advices a WHERE ((a.tenant_id = payroll_bank_advice_payments.tenant_id) AND (a.id = payroll_bank_advice_payments.advice_id) AND (a.created_at = now())))))`
- `payroll_bank_advice_payments_select` (restrictive, SELECT, to acube_app); using `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_bank_advice_payments_append_only`: `BEFORE DELETE OR UPDATE ON public.payroll_bank_advice_payments FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `payroll_bank_advice_payments_check`: `AFTER INSERT ON public.payroll_bank_advice_payments FOR EACH ROW EXECUTE FUNCTION app.payroll_bank_payment_check()`
- `payroll_bank_advice_payments_no_truncate`: `BEFORE TRUNCATE ON public.payroll_bank_advice_payments FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

## Tax declarations

### `tax_declaration_windows`

When employees may edit their tax declarations for a tax year (IMP-105, TAX-003).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (closes_on, opens_on, proofs_due, tax_year, tenant_id), UPDATE (closes_on, opens_on, proofs_due); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column       | Type                       | Null | Default                 |
| ------------ | -------------------------- | ---- | ----------------------- |
| `id`         | `uuid`                     | no   | `uuidv7()`              |
| `tenant_id`  | `uuid`                     | no   |                         |
| `tax_year`   | `integer`                  | no   |                         |
| `opens_on`   | `date`                     | no   |                         |
| `closes_on`  | `date`                     | no   |                         |
| `proofs_due` | `date`                     | no   |                         |
| `updated_by` | `uuid`                     | no   | `app.current_user_id()` |
| `updated_at` | `timestamp with time zone` | no   | `now()`                 |

Constraints and indexes:

- Primary key `tax_declaration_windows_pkey`: `PRIMARY KEY (id)`
- Unique `tax_declaration_windows_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `tax_declaration_windows_tenant_id_tax_year_key`: `UNIQUE (tenant_id, tax_year)`
- Foreign key `tax_declaration_windows_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `tax_declaration_windows_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `tax_declaration_windows_check`: `CHECK (((opens_on <= closes_on) AND (closes_on <= proofs_due)))`
- Check `tax_declaration_windows_check1`: `CHECK (((opens_on >= make_date(tax_year, 4, 1)) AND (proofs_due <= make_date((tax_year + 1), 3, 31))))`
- Check `tax_declaration_windows_tax_year_check`: `CHECK (((tax_year >= 2020) AND (tax_year <= 2100)))`

Row-level security policies:

- `tax_declaration_windows_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('payroll.settings.manage'::text)`; with check `app.bound_user_all_scope('payroll.settings.manage'::text)`
- `tax_declaration_windows_write` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.settings.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `tax_declaration_windows_no_delete`: `BEFORE DELETE ON public.tax_declaration_windows FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `tax_declaration_windows_write`: `BEFORE INSERT OR UPDATE ON public.tax_declaration_windows FOR EACH ROW EXECUTE FUNCTION app.tax_declaration_window_write()`

### `tax_declarations`

An employee's income-tax declaration for a tax year, the working copy (IMP-105, TAX-001); runs read tax_declaration_submissions.

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (c80_elss, c80_fixed_deposit, c80_home_principal, c80_infra_bonds, c80_life_insurance, c80_nhb, c80_nsc, c80_nsc_interest, c80_nss, c80_pension_80ccc, c80_post_office, c80_ppf, c80_tuition, d80dd, d80ddb, d80e, d80g, employee_id, home_loan_interest, income_deposits, income_other, income_rental, income_savings, landlord_name, lender, previous_employer, previous_income, previous_pf, previous_pt, previous_tds, regime, rent_metro, rent_monthly, status, tax_year, tenant_id), UPDATE (c80_elss, c80_fixed_deposit, c80_home_principal, c80_infra_bonds, c80_life_insurance, c80_nhb, c80_nsc, c80_nsc_interest, c80_nss, c80_pension_80ccc, c80_post_office, c80_ppf, c80_tuition, d80dd, d80ddb, d80e, d80g, home_loan_interest, income_deposits, income_other, income_rental, income_savings, landlord_name, lender, previous_employer, previous_income, previous_pf, previous_pt, previous_tds, regime, rent_metro, rent_monthly, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default         |
| -------------------- | -------------------------- | ---- | --------------- |
| `id`                 | `uuid`                     | no   | `uuidv7()`      |
| `tenant_id`          | `uuid`                     | no   |                 |
| `employee_id`        | `uuid`                     | no   |                 |
| `tax_year`           | `integer`                  | no   |                 |
| `regime`             | `text`                     | no   | `'new'::text`   |
| `status`             | `text`                     | no   | `'draft'::text` |
| `c80_fixed_deposit`  | `app.tax_amount`           | no   | `0`             |
| `c80_tuition`        | `app.tax_amount`           | no   | `0`             |
| `c80_nsc`            | `app.tax_amount`           | no   | `0`             |
| `c80_nss`            | `app.tax_amount`           | no   | `0`             |
| `c80_post_office`    | `app.tax_amount`           | no   | `0`             |
| `c80_infra_bonds`    | `app.tax_amount`           | no   | `0`             |
| `c80_nsc_interest`   | `app.tax_amount`           | no   | `0`             |
| `c80_life_insurance` | `app.tax_amount`           | no   | `0`             |
| `c80_elss`           | `app.tax_amount`           | no   | `0`             |
| `c80_nhb`            | `app.tax_amount`           | no   | `0`             |
| `c80_home_principal` | `app.tax_amount`           | no   | `0`             |
| `c80_ppf`            | `app.tax_amount`           | no   | `0`             |
| `c80_pension_80ccc`  | `app.tax_amount`           | no   | `0`             |
| `d80dd`              | `app.tax_amount`           | no   | `0`             |
| `d80ddb`             | `app.tax_amount`           | no   | `0`             |
| `d80e`               | `app.tax_amount`           | no   | `0`             |
| `d80g`               | `app.tax_amount`           | no   | `0`             |
| `rent_monthly`       | `app.tax_amount`           | no   | `0`             |
| `rent_metro`         | `boolean`                  | no   | `false`         |
| `landlord_name`      | `text`                     | yes  |                 |
| `home_loan_interest` | `app.tax_amount`           | no   | `0`             |
| `lender`             | `text`                     | yes  |                 |
| `income_savings`     | `app.tax_amount`           | no   | `0`             |
| `income_deposits`    | `app.tax_amount`           | no   | `0`             |
| `income_rental`      | `app.tax_amount`           | no   | `0`             |
| `income_other`       | `app.tax_amount`           | no   | `0`             |
| `previous_employer`  | `boolean`                  | no   | `false`         |
| `previous_income`    | `app.tax_amount`           | no   | `0`             |
| `previous_pf`        | `app.tax_amount`           | no   | `0`             |
| `previous_pt`        | `app.tax_amount`           | no   | `0`             |
| `previous_tds`       | `app.tax_amount`           | no   | `0`             |
| `updated_by`         | `uuid`                     | yes  |                 |
| `updated_at`         | `timestamp with time zone` | no   | `now()`         |
| `submitted_at`       | `timestamp with time zone` | yes  |                 |

Constraints and indexes:

- Primary key `tax_declarations_pkey`: `PRIMARY KEY (id)`
- Unique `tax_declarations_tenant_id_employee_id_tax_year_key`: `UNIQUE (tenant_id, employee_id, tax_year)`
- Unique `tax_declarations_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `tax_declarations_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `tax_declarations_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `tax_declarations_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `tax_declarations_check`: `CHECK ((previous_employer OR (((previous_income)::numeric = (0)::numeric) AND ((previous_pf)::numeric = (0)::numeric) AND ((previous_pt)::numeric = (0)::numeric) AND ((previous_tds)::numeric = (0)::numeric))))`
- Check `tax_declarations_check1`: `CHECK (((status = 'submitted'::text) = (submitted_at IS NOT NULL)))`
- Check `tax_declarations_landlord_name_check`: `CHECK (((length(btrim(landlord_name)) >= 1) AND (length(btrim(landlord_name)) <= 120)))`
- Check `tax_declarations_lender_check`: `CHECK (((length(btrim(lender)) >= 1) AND (length(btrim(lender)) <= 120)))`
- Check `tax_declarations_regime_check`: `CHECK ((regime = ANY (ARRAY['new'::text, 'old'::text])))`
- Check `tax_declarations_status_check`: `CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text])))`
- Check `tax_declarations_tax_year_check`: `CHECK (((tax_year >= 2020) AND (tax_year <= 2100)))`

Row-level security policies:

- `tax_declarations_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_is_employee(employee_id) OR (app.bound_user_all_scope('payroll.salary.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))))`
- `tax_declarations_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations())`
- `tax_declarations_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'::text))`; with check `(app.bound_user_is_employee(employee_id) OR (app.bound_user_all_scope('payroll.salary.manage'::text) AND (NOT app.bound_user_is_employee(employee_id))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `tax_declarations_no_delete`: `BEFORE DELETE ON public.tax_declarations FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `tax_declarations_no_truncate`: `BEFORE TRUNCATE ON public.tax_declarations FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `tax_declarations_snapshot`: `AFTER INSERT OR UPDATE ON public.tax_declarations FOR EACH ROW EXECUTE FUNCTION app.tax_declaration_snapshot()`
- `tax_declarations_write`: `BEFORE INSERT OR UPDATE ON public.tax_declarations FOR EACH ROW EXECUTE FUNCTION app.tax_declaration_write()`

### `tax_declaration_submissions`

A copy of a tax declaration as submitted, append-only; payroll runs use the latest (IMP-105).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default         |
| -------------------- | -------------------------- | ---- | --------------- |
| `id`                 | `uuid`                     | no   | `uuidv7()`      |
| `tenant_id`          | `uuid`                     | no   |                 |
| `employee_id`        | `uuid`                     | no   |                 |
| `tax_year`           | `integer`                  | no   |                 |
| `regime`             | `text`                     | no   | `'new'::text`   |
| `status`             | `text`                     | no   | `'draft'::text` |
| `c80_fixed_deposit`  | `app.tax_amount`           | no   | `0`             |
| `c80_tuition`        | `app.tax_amount`           | no   | `0`             |
| `c80_nsc`            | `app.tax_amount`           | no   | `0`             |
| `c80_nss`            | `app.tax_amount`           | no   | `0`             |
| `c80_post_office`    | `app.tax_amount`           | no   | `0`             |
| `c80_infra_bonds`    | `app.tax_amount`           | no   | `0`             |
| `c80_nsc_interest`   | `app.tax_amount`           | no   | `0`             |
| `c80_life_insurance` | `app.tax_amount`           | no   | `0`             |
| `c80_elss`           | `app.tax_amount`           | no   | `0`             |
| `c80_nhb`            | `app.tax_amount`           | no   | `0`             |
| `c80_home_principal` | `app.tax_amount`           | no   | `0`             |
| `c80_ppf`            | `app.tax_amount`           | no   | `0`             |
| `c80_pension_80ccc`  | `app.tax_amount`           | no   | `0`             |
| `d80dd`              | `app.tax_amount`           | no   | `0`             |
| `d80ddb`             | `app.tax_amount`           | no   | `0`             |
| `d80e`               | `app.tax_amount`           | no   | `0`             |
| `d80g`               | `app.tax_amount`           | no   | `0`             |
| `rent_monthly`       | `app.tax_amount`           | no   | `0`             |
| `rent_metro`         | `boolean`                  | no   | `false`         |
| `landlord_name`      | `text`                     | yes  |                 |
| `home_loan_interest` | `app.tax_amount`           | no   | `0`             |
| `lender`             | `text`                     | yes  |                 |
| `income_savings`     | `app.tax_amount`           | no   | `0`             |
| `income_deposits`    | `app.tax_amount`           | no   | `0`             |
| `income_rental`      | `app.tax_amount`           | no   | `0`             |
| `income_other`       | `app.tax_amount`           | no   | `0`             |
| `previous_employer`  | `boolean`                  | no   | `false`         |
| `previous_income`    | `app.tax_amount`           | no   | `0`             |
| `previous_pf`        | `app.tax_amount`           | no   | `0`             |
| `previous_pt`        | `app.tax_amount`           | no   | `0`             |
| `previous_tds`       | `app.tax_amount`           | no   | `0`             |
| `updated_by`         | `uuid`                     | yes  |                 |
| `updated_at`         | `timestamp with time zone` | no   | `now()`         |
| `submitted_at`       | `timestamp with time zone` | no   |                 |
| `declaration_id`     | `uuid`                     | no   |                 |
| `submitted_by`       | `uuid`                     | yes  |                 |

Constraints and indexes:

- Primary key `tax_declaration_submissions_pkey`: `PRIMARY KEY (id)`
- Unique `tax_declaration_submissions_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `tax_declaration_submissions_tenant_id_declaration_id_fkey`: `FOREIGN KEY (tenant_id, declaration_id) REFERENCES tax_declarations(tenant_id, id)`
- Foreign key `tax_declaration_submissions_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `tax_declaration_submissions_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `tax_declaration_submissions_tenant_id_submitted_by_fkey`: `FOREIGN KEY (tenant_id, submitted_by) REFERENCES users(tenant_id, id)`
- Check `tax_declarations_check`: `CHECK ((previous_employer OR (((previous_income)::numeric = (0)::numeric) AND ((previous_pf)::numeric = (0)::numeric) AND ((previous_pt)::numeric = (0)::numeric) AND ((previous_tds)::numeric = (0)::numeric))))`
- Check `tax_declarations_check1`: `CHECK (((status = 'submitted'::text) = (submitted_at IS NOT NULL)))`
- Check `tax_declarations_landlord_name_check`: `CHECK (((length(btrim(landlord_name)) >= 1) AND (length(btrim(landlord_name)) <= 120)))`
- Check `tax_declarations_lender_check`: `CHECK (((length(btrim(lender)) >= 1) AND (length(btrim(lender)) <= 120)))`
- Check `tax_declarations_regime_check`: `CHECK ((regime = ANY (ARRAY['new'::text, 'old'::text])))`
- Check `tax_declarations_status_check`: `CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text])))`
- Check `tax_declarations_tax_year_check`: `CHECK (((tax_year >= 2020) AND (tax_year <= 2100)))`
- Index `tax_declaration_submissions_latest`: `btree (tenant_id, employee_id, tax_year, submitted_at DESC)`

Row-level security policies:

- `tax_declaration_submissions_insert` (restrictive, INSERT, to acube_app); with check `false`
- `tax_declaration_submissions_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations())`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `tax_declaration_submissions_append_only`: `BEFORE DELETE OR UPDATE ON public.tax_declaration_submissions FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `tax_declaration_submissions_no_truncate`: `BEFORE TRUNCATE ON public.tax_declaration_submissions FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `tax_declaration_changes`

Payroll's reason for changing an employee's tax declaration (IMP-105, TAX-003); append-only.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (employee_id, reason, tax_year, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column        | Type                       | Null | Default                 |
| ------------- | -------------------------- | ---- | ----------------------- |
| `id`          | `uuid`                     | no   | `uuidv7()`              |
| `tenant_id`   | `uuid`                     | no   |                         |
| `employee_id` | `uuid`                     | no   |                         |
| `tax_year`    | `integer`                  | no   |                         |
| `reason`      | `text`                     | no   |                         |
| `created_by`  | `uuid`                     | no   | `app.current_user_id()` |
| `created_at`  | `timestamp with time zone` | no   | `now()`                 |

Constraints and indexes:

- Primary key `tax_declaration_changes_pkey`: `PRIMARY KEY (id)`
- Unique `tax_declaration_changes_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `tax_declaration_changes_tenant_id_created_by_fkey`: `FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)`
- Foreign key `tax_declaration_changes_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `tax_declaration_changes_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `tax_declaration_changes_reason_check`: `CHECK (((length(btrim(reason)) >= 3) AND (length(btrim(reason)) <= 300)))`
- Check `tax_declaration_changes_tax_year_check`: `CHECK (((tax_year >= 2020) AND (tax_year <= 2100)))`
- Index `tax_declaration_changes_by_year`: `btree (tenant_id, employee_id, tax_year)`

Row-level security policies:

- `tax_declaration_changes_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_all_scope('payroll.salary.manage'::text) AND (NOT app.bound_user_is_employee(employee_id)))`
- `tax_declaration_changes_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations())`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `tax_declaration_changes_append_only`: `BEFORE DELETE OR UPDATE ON public.tax_declaration_changes FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `tax_declaration_changes_no_truncate`: `BEFORE TRUNCATE ON public.tax_declaration_changes FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `tax_proofs`

An employee's proof for one declared section of a tax year (IMP-137, TAX-002): the amount it supports, payroll's decision and the verified amount TDS uses after proofs are due.

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (claimed_amount, employee_id, section, tax_year, tenant_id), UPDATE (claimed_amount, reason, status, verified_amount); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type                       | Null | Default             | Description                                                                                                                 |
| ----------------- | -------------------------- | ---- | ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `id`              | `uuid`                     | no   | `uuidv7()`          |                                                                                                                             |
| `tenant_id`       | `uuid`                     | no   |                     |                                                                                                                             |
| `employee_id`     | `uuid`                     | no   |                     |                                                                                                                             |
| `tax_year`        | `integer`                  | no   |                     |                                                                                                                             |
| `section`         | `text`                     | no   |                     | c80 (the 80C items as one), hra (rent for the year), home_loan (interest), d80dd, d80ddb, d80e or d80g.                     |
| `claimed_amount`  | `app.tax_amount`           | no   |                     |                                                                                                                             |
| `status`          | `text`                     | no   | `'submitted'::text` |                                                                                                                             |
| `verified_amount` | `app.tax_amount`           | yes  |                     |                                                                                                                             |
| `reason`          | `text`                     | yes  |                     | Why payroll asked for information or rejected, or why it verified less than the lower of the proof and the declared amount. |
| `round`           | `integer`                  | no   | `1`                 | Each submission is a round; the files of the current round are the proof's.                                                 |
| `version`         | `integer`                  | no   | `1`                 |                                                                                                                             |
| `submitted_by`    | `uuid`                     | yes  |                     |                                                                                                                             |
| `submitted_at`    | `timestamp with time zone` | no   | `now()`             |                                                                                                                             |
| `reviewed_by`     | `uuid`                     | yes  |                     |                                                                                                                             |
| `reviewed_at`     | `timestamp with time zone` | yes  |                     |                                                                                                                             |
| `updated_at`      | `timestamp with time zone` | no   | `now()`             |                                                                                                                             |

Constraints and indexes:

- Primary key `tax_proofs_pkey`: `PRIMARY KEY (id)`
- Unique `tax_proofs_tenant_id_employee_id_tax_year_section_key`: `UNIQUE (tenant_id, employee_id, tax_year, section)`
- Unique `tax_proofs_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `tax_proofs_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `tax_proofs_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `tax_proofs_tenant_id_reviewed_by_fkey`: `FOREIGN KEY (tenant_id, reviewed_by) REFERENCES users(tenant_id, id)`
- Foreign key `tax_proofs_tenant_id_submitted_by_fkey`: `FOREIGN KEY (tenant_id, submitted_by) REFERENCES users(tenant_id, id)`
- Check `tax_proofs_claimed_amount_check`: `CHECK (((claimed_amount)::numeric > (0)::numeric))`
- Check `tax_proofs_reason`: `CHECK ( CASE status WHEN 'submitted'::text THEN (reason IS NULL) WHEN 'verified'::text THEN true ELSE (reason IS NOT NULL) END)`
- Check `tax_proofs_reason_check`: `CHECK (((length(btrim(reason)) >= 3) AND (length(btrim(reason)) <= 500)))`
- Check `tax_proofs_reviewed`: `CHECK (((status = 'submitted'::text) = ((reviewed_by IS NULL) AND (reviewed_at IS NULL))))`
- Check `tax_proofs_round_check`: `CHECK ((round >= 1))`
- Check `tax_proofs_section_check`: `CHECK ((section = ANY (ARRAY['c80'::text, 'hra'::text, 'home_loan'::text, 'd80dd'::text, 'd80ddb'::text, 'd80e'::text, 'd80g'::text])))`
- Check `tax_proofs_status_check`: `CHECK ((status = ANY (ARRAY['submitted'::text, 'needs_info'::text, 'verified'::text, 'rejected'::text])))`
- Check `tax_proofs_tax_year_check`: `CHECK (((tax_year >= 2020) AND (tax_year <= 2100)))`
- Check `tax_proofs_verified`: `CHECK (((status = 'verified'::text) = (verified_amount IS NOT NULL)))`
- Check `tax_proofs_verified_amount`: `CHECK (((verified_amount IS NULL) OR (((verified_amount)::numeric > (0)::numeric) AND ((verified_amount)::numeric <= (claimed_amount)::numeric))))`
- Check `tax_proofs_version_check`: `CHECK ((version >= 1))`
- Index `tax_proofs_by_year`: `btree (tenant_id, tax_year, status)`

Row-level security policies:

- `tax_proofs_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_is_employee(employee_id)`
- `tax_proofs_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations())`
- `tax_proofs_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'::text))`; with check `(app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'::text))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `tax_proofs_guard`: `BEFORE INSERT OR UPDATE ON public.tax_proofs FOR EACH ROW EXECUTE FUNCTION app.tax_proof_guard()`
- `tax_proofs_log`: `AFTER INSERT OR UPDATE ON public.tax_proofs FOR EACH ROW EXECUTE FUNCTION app.tax_proof_log()`
- `tax_proofs_no_delete`: `BEFORE DELETE ON public.tax_proofs FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `tax_proofs_no_truncate`: `BEFORE TRUNCATE ON public.tax_proofs FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `tax_proofs_verify`: `BEFORE INSERT OR UPDATE ON public.tax_proofs FOR EACH ROW EXECUTE FUNCTION app.tax_proof_check()`

### `tax_proof_files`

The files of a tax proof, by round (IMP-137): files of purpose tax_proof, each attached once; append-only.

- **Row-level security:** yes
- **Data class:** Personal (contents may be Sensitive)
- **Grants:** `acube_app` INSERT (file_id, proof_id, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column        | Type                       | Null | Default    |
| ------------- | -------------------------- | ---- | ---------- |
| `id`          | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`   | `uuid`                     | no   |            |
| `proof_id`    | `uuid`                     | no   |            |
| `employee_id` | `uuid`                     | no   |            |
| `round`       | `integer`                  | no   |            |
| `file_id`     | `uuid`                     | no   |            |
| `created_at`  | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `tax_proof_files_pkey`: `PRIMARY KEY (id)`
- Unique `tax_proof_files_tenant_id_file_id_key`: `UNIQUE (tenant_id, file_id)`
- Unique `tax_proof_files_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `tax_proof_files_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `tax_proof_files_tenant_id_file_id_fkey`: `FOREIGN KEY (tenant_id, file_id) REFERENCES files(tenant_id, id)`
- Foreign key `tax_proof_files_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `tax_proof_files_tenant_id_proof_id_fkey`: `FOREIGN KEY (tenant_id, proof_id) REFERENCES tax_proofs(tenant_id, id)`
- Check `tax_proof_files_round_check`: `CHECK ((round >= 1))`
- Index `tax_proof_files_by_proof`: `btree (tenant_id, proof_id, round)`

Row-level security policies:

- `tax_proof_files_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_is_employee(employee_id)`
- `tax_proof_files_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.salary.manage'::text))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `tax_proof_files_append_only`: `BEFORE DELETE OR UPDATE ON public.tax_proof_files FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `tax_proof_files_guard`: `BEFORE INSERT OR UPDATE ON public.tax_proof_files FOR EACH ROW EXECUTE FUNCTION app.tax_proof_file_guard()`
- `tax_proof_files_no_truncate`: `BEFORE TRUNCATE ON public.tax_proof_files FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `tax_proof_events`

Every submission and decision on a tax proof, with its amounts and reason (IMP-137); append-only, written by a trigger.

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type                       | Null | Default    |
| ----------------- | -------------------------- | ---- | ---------- |
| `id`              | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`       | `uuid`                     | no   |            |
| `proof_id`        | `uuid`                     | no   |            |
| `employee_id`     | `uuid`                     | no   |            |
| `action`          | `text`                     | no   |            |
| `status`          | `text`                     | no   |            |
| `claimed_amount`  | `app.tax_amount`           | no   |            |
| `verified_amount` | `app.tax_amount`           | yes  |            |
| `reason`          | `text`                     | yes  |            |
| `round`           | `integer`                  | no   |            |
| `actor`           | `uuid`                     | yes  |            |
| `created_at`      | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `tax_proof_events_pkey`: `PRIMARY KEY (id)`
- Unique `tax_proof_events_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `tax_proof_events_tenant_id_actor_fkey`: `FOREIGN KEY (tenant_id, actor) REFERENCES users(tenant_id, id)`
- Foreign key `tax_proof_events_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `tax_proof_events_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `tax_proof_events_tenant_id_proof_id_fkey`: `FOREIGN KEY (tenant_id, proof_id) REFERENCES tax_proofs(tenant_id, id)`
- Check `tax_proof_events_action_check`: `CHECK ((action = ANY (ARRAY['submitted'::text, 'resubmitted'::text, 'verified'::text, 'needs_info'::text, 'rejected'::text, 'undone'::text])))`
- Index `tax_proof_events_by_proof`: `btree (tenant_id, proof_id, created_at)`

Row-level security policies:

- `tax_proof_events_insert` (restrictive, INSERT, to acube_app); with check `false`
- `tax_proof_events_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.view'::text) OR app.bound_user_all_scope('payroll.salary.manage'::text))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `tax_proof_events_append_only`: `BEFORE DELETE OR UPDATE ON public.tax_proof_events FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `tax_proof_events_no_truncate`: `BEFORE TRUNCATE ON public.tax_proof_events FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

## Loans and advances

### `employee_loans`

A salary advance or personal loan an employee requested, and payroll's decision (IMP-108, LOAN-001).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (annual_rate_bp, employee_id, instalment, kind, months, principal, purpose, rule_from, tenant_id, total_repayable), UPDATE (decision_reason, settle_reason, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default                 |
| --------------------- | -------------------------- | ---- | ----------------------- |
| `id`                  | `uuid`                     | no   | `uuidv7()`              |
| `tenant_id`           | `uuid`                     | no   |                         |
| `employee_id`         | `uuid`                     | no   |                         |
| `number`              | `text`                     | no   |                         |
| `kind`                | `text`                     | no   |                         |
| `principal`           | `numeric(12,2)`            | no   |                         |
| `months`              | `smallint`                 | no   |                         |
| `annual_rate_bp`      | `integer`                  | no   |                         |
| `instalment`          | `numeric(12,2)`            | no   |                         |
| `total_repayable`     | `numeric(12,2)`            | no   |                         |
| `purpose`             | `text`                     | no   |                         |
| `rule_from`           | `date`                     | no   |                         |
| `status`              | `text`                     | no   | `'pending'::text`       |
| `requested_by`        | `uuid`                     | no   | `app.current_user_id()` |
| `requested_at`        | `timestamp with time zone` | no   | `now()`                 |
| `decided_by`          | `uuid`                     | yes  |                         |
| `decided_at`          | `timestamp with time zone` | yes  |                         |
| `decision_reason`     | `text`                     | yes  |                         |
| `start_period`        | `date`                     | yes  |                         |
| `settle_reason`       | `text`                     | yes  |                         |
| `settle_requested_by` | `uuid`                     | yes  |                         |
| `settle_requested_at` | `timestamp with time zone` | yes  |                         |

Constraints and indexes:

- Primary key `employee_loans_pkey`: `PRIMARY KEY (id)`
- Unique `employee_loans_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `employee_loans_tenant_id_number_key`: `UNIQUE (tenant_id, number)`
- Foreign key `employee_loans_tenant_id_decided_by_fkey`: `FOREIGN KEY (tenant_id, decided_by) REFERENCES users(tenant_id, id)`
- Foreign key `employee_loans_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `employee_loans_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `employee_loans_tenant_id_requested_by_fkey`: `FOREIGN KEY (tenant_id, requested_by) REFERENCES users(tenant_id, id)`
- Foreign key `employee_loans_tenant_id_settle_requested_by_fkey`: `FOREIGN KEY (tenant_id, settle_requested_by) REFERENCES users(tenant_id, id)`
- Check `employee_loans_annual_rate_bp_check`: `CHECK (((annual_rate_bp >= 0) AND (annual_rate_bp <= 10000)))`
- Check `employee_loans_check`: `CHECK ((total_repayable >= principal))`
- Check `employee_loans_check1`: `CHECK (((status = ANY (ARRAY['approved'::text, 'rejected'::text, 'cancelled'::text])) = ((decided_at IS NOT NULL) AND (decided_by IS NOT NULL))))`
- Check `employee_loans_check2`: `CHECK (((status = 'approved'::text) = (start_period IS NOT NULL)))`
- Check `employee_loans_check3`: `CHECK (((status <> 'rejected'::text) OR (decision_reason IS NOT NULL)))`
- Check `employee_loans_check4`: `CHECK (((settle_reason IS NULL) OR (status = 'approved'::text)))`
- Check `employee_loans_check5`: `CHECK (((settle_reason IS NULL) = ((settle_requested_at IS NULL) AND (settle_requested_by IS NULL))))`
- Check `employee_loans_decision_reason_check`: `CHECK (((length(btrim(decision_reason)) >= 3) AND (length(btrim(decision_reason)) <= 300)))`
- Check `employee_loans_instalment_check`: `CHECK ((instalment > (0)::numeric))`
- Check `employee_loans_kind_check`: `CHECK ((kind = ANY (ARRAY['advance'::text, 'loan'::text])))`
- Check `employee_loans_months_check`: `CHECK (((months >= 1) AND (months <= 60)))`
- Check `employee_loans_number_check`: `CHECK ((number ~ '^LN-[0-9]{4}-[0-9]{3,}$'::text))`
- Check `employee_loans_principal_check`: `CHECK ((principal > (0)::numeric))`
- Check `employee_loans_purpose_check`: `CHECK (((length(btrim(purpose)) >= 3) AND (length(btrim(purpose)) <= 300)))`
- Check `employee_loans_settle_reason_check`: `CHECK (((length(btrim(settle_reason)) >= 3) AND (length(btrim(settle_reason)) <= 300)))`
- Check `employee_loans_start_period_check`: `CHECK ((EXTRACT(day FROM start_period) = (1)::numeric))`
- Check `employee_loans_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))`
- Index `employee_loans_by_employee`: `btree (tenant_id, employee_id, status)`

Row-level security policies:

- `employee_loans_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_is_employee(employee_id)`
- `employee_loans_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_reads_declarations())`
- `employee_loans_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'::text))`; with check `(app.bound_user_is_employee(employee_id) OR app.bound_user_all_scope('payroll.salary.manage'::text))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `employee_loans_no_delete`: `BEFORE DELETE ON public.employee_loans FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `employee_loans_no_truncate`: `BEFORE TRUNCATE ON public.employee_loans FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `employee_loans_write`: `BEFORE INSERT OR UPDATE ON public.employee_loans FOR EACH ROW EXECUTE FUNCTION app.employee_loan_write()`

### `payroll_run_loan_recoveries`

What a payroll run line recovers for a loan or advance (IMP-108, LOAN-002); replaced with the line.

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (amount, employee_id, line_id, loan_id, run_id, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column        | Type            | Null | Default    |
| ------------- | --------------- | ---- | ---------- |
| `id`          | `uuid`          | no   | `uuidv7()` |
| `tenant_id`   | `uuid`          | no   |            |
| `run_id`      | `uuid`          | no   |            |
| `line_id`     | `uuid`          | no   |            |
| `loan_id`     | `uuid`          | no   |            |
| `employee_id` | `uuid`          | no   |            |
| `amount`      | `numeric(12,2)` | no   |            |

Constraints and indexes:

- Primary key `payroll_run_loan_recoveries_pkey`: `PRIMARY KEY (id)`
- Unique `payroll_run_loan_recoveries_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `payroll_run_loan_recoveries_tenant_id_line_id_loan_id_key`: `UNIQUE (tenant_id, line_id, loan_id)`
- Foreign key `payroll_run_loan_recoveries_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `payroll_run_loan_recoveries_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `payroll_run_loan_recoveries_tenant_id_line_id_fkey`: `FOREIGN KEY (tenant_id, line_id) REFERENCES payroll_run_lines(tenant_id, id) ON DELETE CASCADE`
- Foreign key `payroll_run_loan_recoveries_tenant_id_loan_id_fkey`: `FOREIGN KEY (tenant_id, loan_id) REFERENCES employee_loans(tenant_id, id)`
- Foreign key `payroll_run_loan_recoveries_tenant_id_run_id_fkey`: `FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs(tenant_id, id)`
- Check `payroll_run_loan_recoveries_amount_check`: `CHECK ((amount > (0)::numeric))`
- Index `payroll_run_loan_recoveries_by_loan`: `btree (tenant_id, loan_id)`

Row-level security policies:

- `payroll_run_loan_recoveries_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `payroll_run_loan_recoveries_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text) OR app.bound_user_reads_declarations() OR (app.bound_user_is_employee(employee_id) AND (EXISTS ( SELECT 1 FROM payroll_runs p WHERE ((p.tenant_id = payroll_run_loan_recoveries.tenant_id) AND (p.id = payroll_run_loan_recoveries.run_id) AND (p.status = 'disbursed'::text))))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_run_loan_recoveries_check`: `BEFORE INSERT ON public.payroll_run_loan_recoveries FOR EACH ROW EXECUTE FUNCTION app.loan_recovery_check()`
- `payroll_run_loan_recoveries_guard`: `BEFORE INSERT ON public.payroll_run_loan_recoveries FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard()`
- `payroll_run_loan_recoveries_no_truncate`: `BEFORE TRUNCATE ON public.payroll_run_loan_recoveries FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `payroll_run_loan_recoveries_no_update`: `BEFORE UPDATE ON public.payroll_run_loan_recoveries FOR EACH ROW EXECUTE FUNCTION app.reject_change()`

## Reimbursements

### `claim_types`

A company's reimbursement claim types: limit, proof, approval step and tax treatment (IMP-111, CLM-001; provisional, BR-CLM-001).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (active, bill_required, claim_group, code, limit_amount, limit_note, limit_period, manager_step, name, proof, sort_order, source, tax_treatment, tenant_id), UPDATE (active, bill_required, claim_group, limit_amount, limit_note, limit_period, manager_step, name, proof, sort_order, source, tax_treatment); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column          | Type                       | Null | Default    |
| --------------- | -------------------------- | ---- | ---------- |
| `id`            | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`     | `uuid`                     | no   |            |
| `code`          | `text`                     | no   |            |
| `name`          | `text`                     | no   |            |
| `claim_group`   | `text`                     | no   |            |
| `limit_amount`  | `numeric(12,2)`            | yes  |            |
| `limit_period`  | `text`                     | no   |            |
| `limit_note`    | `text`                     | no   | `''::text` |
| `proof`         | `text`                     | no   | `''::text` |
| `bill_required` | `boolean`                  | no   | `false`    |
| `manager_step`  | `boolean`                  | no   | `false`    |
| `tax_treatment` | `text`                     | no   |            |
| `active`        | `boolean`                  | no   | `true`     |
| `sort_order`    | `integer`                  | no   | `0`        |
| `source`        | `text`                     | no   | `''::text` |
| `created_at`    | `timestamp with time zone` | no   | `now()`    |
| `updated_at`    | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `claim_types_pkey`: `PRIMARY KEY (id)`
- Unique `claim_types_tenant_id_code_key`: `UNIQUE (tenant_id, code)`
- Unique `claim_types_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `claim_types_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `claim_types_check`: `CHECK (((limit_period = 'none'::text) = (limit_amount IS NULL)))`
- Check `claim_types_claim_group_check`: `CHECK ((claim_group = ANY (ARRAY['benefit'::text, 'business'::text])))`
- Check `claim_types_code_check`: `CHECK ((code ~ '^[A-Z][A-Z0-9_]{1,16}$'::text))`
- Check `claim_types_limit_amount_check`: `CHECK ((limit_amount > (0)::numeric))`
- Check `claim_types_limit_note_check`: `CHECK ((length(limit_note) <= 120))`
- Check `claim_types_limit_period_check`: `CHECK ((limit_period = ANY (ARRAY['month'::text, 'year'::text, 'none'::text])))`
- Check `claim_types_name_check`: `CHECK (((length(btrim(name)) >= 2) AND (length(btrim(name)) <= 80)))`
- Check `claim_types_proof_check`: `CHECK ((length(proof) <= 120))`
- Check `claim_types_source_check`: `CHECK ((length(source) <= 600))`
- Check `claim_types_tax_treatment_check`: `CHECK ((tax_treatment = ANY (ARRAY['exempt'::text, 'old_regime'::text, 'taxable'::text])))`

Row-level security policies:

- `claim_types_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.settings.manage'::text)`
- `claim_types_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('payroll.settings.manage'::text)`; with check `app.bound_user_all_scope('payroll.settings.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `claim_types_no_delete`: `BEFORE DELETE ON public.claim_types FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `claim_types_no_truncate`: `BEFORE TRUNCATE ON public.claim_types FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `claim_types_write`: `BEFORE INSERT OR UPDATE ON public.claim_types FOR EACH ROW EXECUTE FUNCTION app.claim_type_write()`

### `reimbursement_claims`

An employee's reimbursement claim, the manager's and payroll's decisions (IMP-111, CLM-001).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (amount, approval_request_id, bill_kept, claim_type_id, employee_id, expense_date, id, project_id, purpose, tenant_id), UPDATE (reject_reason, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default                 |
| --------------------- | -------------------------- | ---- | ----------------------- |
| `id`                  | `uuid`                     | no   | `uuidv7()`              |
| `tenant_id`           | `uuid`                     | no   |                         |
| `employee_id`         | `uuid`                     | no   |                         |
| `number`              | `text`                     | no   |                         |
| `claim_type_id`       | `uuid`                     | no   |                         |
| `claim_group`         | `text`                     | no   |                         |
| `tax_treatment`       | `text`                     | no   |                         |
| `expense_date`        | `date`                     | no   |                         |
| `amount`              | `numeric(12,2)`            | no   |                         |
| `purpose`             | `text`                     | no   |                         |
| `project_id`          | `uuid`                     | yes  |                         |
| `bill_kept`           | `boolean`                  | no   |                         |
| `approval_request_id` | `uuid`                     | yes  |                         |
| `approver_user_id`    | `uuid`                     | yes  |                         |
| `status`              | `text`                     | no   | `'submitted'::text`     |
| `submitted_by`        | `uuid`                     | no   | `app.current_user_id()` |
| `submitted_at`        | `timestamp with time zone` | no   | `now()`                 |
| `manager_decided_by`  | `uuid`                     | yes  |                         |
| `manager_decided_at`  | `timestamp with time zone` | yes  |                         |
| `verified_by`         | `uuid`                     | yes  |                         |
| `verified_at`         | `timestamp with time zone` | yes  |                         |
| `rejected_by`         | `uuid`                     | yes  |                         |
| `rejected_at`         | `timestamp with time zone` | yes  |                         |
| `reject_reason`       | `text`                     | yes  |                         |
| `withdrawn_at`        | `timestamp with time zone` | yes  |                         |

Constraints and indexes:

- Primary key `reimbursement_claims_pkey`: `PRIMARY KEY (id)`
- Unique `reimbursement_claims_tenant_id_approval_request_id_key`: `UNIQUE (tenant_id, approval_request_id)`
- Unique `reimbursement_claims_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `reimbursement_claims_tenant_id_number_key`: `UNIQUE (tenant_id, number)`
- Foreign key `reimbursement_claims_tenant_id_approval_request_id_fkey`: `FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests(tenant_id, id)`
- Foreign key `reimbursement_claims_tenant_id_approver_user_id_fkey`: `FOREIGN KEY (tenant_id, approver_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `reimbursement_claims_tenant_id_claim_type_id_fkey`: `FOREIGN KEY (tenant_id, claim_type_id) REFERENCES claim_types(tenant_id, id)`
- Foreign key `reimbursement_claims_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `reimbursement_claims_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `reimbursement_claims_tenant_id_manager_decided_by_fkey`: `FOREIGN KEY (tenant_id, manager_decided_by) REFERENCES users(tenant_id, id)`
- Foreign key `reimbursement_claims_tenant_id_project_id_fkey`: `FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)`
- Foreign key `reimbursement_claims_tenant_id_rejected_by_fkey`: `FOREIGN KEY (tenant_id, rejected_by) REFERENCES users(tenant_id, id)`
- Foreign key `reimbursement_claims_tenant_id_submitted_by_fkey`: `FOREIGN KEY (tenant_id, submitted_by) REFERENCES users(tenant_id, id)`
- Foreign key `reimbursement_claims_tenant_id_verified_by_fkey`: `FOREIGN KEY (tenant_id, verified_by) REFERENCES users(tenant_id, id)`
- Check `reimbursement_claims_amount_check`: `CHECK (((amount >= (1)::numeric) AND (amount <= (1000000)::numeric)))`
- Check `reimbursement_claims_check`: `CHECK (((status = 'verified'::text) = ((verified_at IS NOT NULL) AND (verified_by IS NOT NULL))))`
- Check `reimbursement_claims_check1`: `CHECK (((status = 'rejected'::text) = ((rejected_at IS NOT NULL) AND (rejected_by IS NOT NULL) AND (reject_reason IS NOT NULL))))`
- Check `reimbursement_claims_check2`: `CHECK (((status = 'withdrawn'::text) = (withdrawn_at IS NOT NULL)))`
- Check `reimbursement_claims_check3`: `CHECK (((manager_decided_at IS NULL) = (manager_decided_by IS NULL)))`
- Check `reimbursement_claims_check4`: `CHECK (((approval_request_id IS NULL) = (approver_user_id IS NULL)))`
- Check `reimbursement_claims_claim_group_check`: `CHECK ((claim_group = ANY (ARRAY['benefit'::text, 'business'::text])))`
- Check `reimbursement_claims_number_check`: `CHECK ((number ~ '^RC-[0-9]{4}-[0-9]{3,}$'::text))`
- Check `reimbursement_claims_purpose_check`: `CHECK (((length(btrim(purpose)) >= 3) AND (length(btrim(purpose)) <= 300)))`
- Check `reimbursement_claims_reject_reason_check`: `CHECK (((length(btrim(reject_reason)) >= 1) AND (length(btrim(reject_reason)) <= 2000)))`
- Check `reimbursement_claims_status_check`: `CHECK ((status = ANY (ARRAY['submitted'::text, 'approved'::text, 'verified'::text, 'rejected'::text, 'withdrawn'::text])))`
- Check `reimbursement_claims_tax_treatment_check`: `CHECK ((tax_treatment = ANY (ARRAY['exempt'::text, 'old_regime'::text, 'taxable'::text])))`
- Index `reimbursement_claims_by_employee`: `btree (tenant_id, employee_id, status)`
- Index `reimbursement_claims_by_status`: `btree (tenant_id, status)`

Row-level security policies:

- `reimbursement_claims_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_is_employee(employee_id)`
- `reimbursement_claims_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR app.bound_user_reads_declarations())`
- `reimbursement_claims_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR app.bound_user_all_scope('payroll.salary.manage'::text))`; with check `(app.bound_user_is_employee(employee_id) OR ((approval_request_id IS NOT NULL) AND app.bound_user_approves(approval_request_id)) OR app.bound_user_all_scope('payroll.salary.manage'::text))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `reimbursement_claims_no_delete`: `BEFORE DELETE ON public.reimbursement_claims FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `reimbursement_claims_no_truncate`: `BEFORE TRUNCATE ON public.reimbursement_claims FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `reimbursement_claims_write`: `BEFORE INSERT OR UPDATE ON public.reimbursement_claims FOR EACH ROW EXECUTE FUNCTION app.reimbursement_claim_write()`

### `payroll_run_claim_payments`

What a payroll run line pays for a verified reimbursement claim (IMP-112, CLM-001); replaced with the line.

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (amount, claim_id, employee_id, line_id, run_id, taxed, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column        | Type            | Null | Default    |
| ------------- | --------------- | ---- | ---------- |
| `id`          | `uuid`          | no   | `uuidv7()` |
| `tenant_id`   | `uuid`          | no   |            |
| `run_id`      | `uuid`          | no   |            |
| `line_id`     | `uuid`          | no   |            |
| `claim_id`    | `uuid`          | no   |            |
| `employee_id` | `uuid`          | no   |            |
| `amount`      | `numeric(12,2)` | no   |            |
| `taxed`       | `boolean`       | no   |            |

Constraints and indexes:

- Primary key `payroll_run_claim_payments_pkey`: `PRIMARY KEY (id)`
- Unique `payroll_run_claim_payments_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `payroll_run_claim_payments_tenant_id_line_id_claim_id_key`: `UNIQUE (tenant_id, line_id, claim_id)`
- Foreign key `payroll_run_claim_payments_tenant_id_claim_id_fkey`: `FOREIGN KEY (tenant_id, claim_id) REFERENCES reimbursement_claims(tenant_id, id)`
- Foreign key `payroll_run_claim_payments_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `payroll_run_claim_payments_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `payroll_run_claim_payments_tenant_id_line_id_fkey`: `FOREIGN KEY (tenant_id, line_id) REFERENCES payroll_run_lines(tenant_id, id) ON DELETE CASCADE`
- Foreign key `payroll_run_claim_payments_tenant_id_run_id_fkey`: `FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs(tenant_id, id)`
- Check `payroll_run_claim_payments_amount_check`: `CHECK ((amount > (0)::numeric))`
- Index `payroll_run_claim_payments_by_claim`: `btree (tenant_id, claim_id)`

Row-level security policies:

- `payroll_run_claim_payments_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `payroll_run_claim_payments_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text) OR app.bound_user_reads_declarations() OR (app.bound_user_is_employee(employee_id) AND (EXISTS ( SELECT 1 FROM payroll_runs p WHERE ((p.tenant_id = payroll_run_claim_payments.tenant_id) AND (p.id = payroll_run_claim_payments.run_id) AND (p.status = 'disbursed'::text))))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `payroll_run_claim_payments_guard`: `BEFORE INSERT ON public.payroll_run_claim_payments FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard()`
- `payroll_run_claim_payments_no_truncate`: `BEFORE TRUNCATE ON public.payroll_run_claim_payments FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `payroll_run_claim_payments_no_update`: `BEFORE UPDATE ON public.payroll_run_claim_payments FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `payroll_run_claim_payments_verify`: `BEFORE INSERT ON public.payroll_run_claim_payments FOR EACH ROW EXECUTE FUNCTION app.claim_payment_check()`

## Approvals and projects

### `approval_requests`

Generic approval requests. subject_id points to the owning module's record; that module checks it.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (request_type, requested_by_user_id, subject_id, tenant_id), UPDATE (decided_at, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                 | Type                       | Null | Default           |
| ---------------------- | -------------------------- | ---- | ----------------- |
| `id`                   | `uuid`                     | no   | `uuidv7()`        |
| `tenant_id`            | `uuid`                     | no   |                   |
| `request_type`         | `text`                     | no   |                   |
| `subject_id`           | `uuid`                     | no   |                   |
| `requested_by_user_id` | `uuid`                     | no   |                   |
| `status`               | `text`                     | no   | `'pending'::text` |
| `submitted_at`         | `timestamp with time zone` | no   | `now()`           |
| `decided_at`           | `timestamp with time zone` | yes  |                   |

Constraints and indexes:

- Primary key `approval_requests_pkey`: `PRIMARY KEY (id)`
- Unique `approval_requests_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `approval_requests_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `approval_requests_tenant_id_requested_by_user_id_fkey`: `FOREIGN KEY (tenant_id, requested_by_user_id) REFERENCES users(tenant_id, id)`
- Check `approval_requests_check`: `CHECK (((status = 'pending'::text) = (decided_at IS NULL)))`
- Check `approval_requests_request_type_check`: `CHECK ((request_type ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'::text))`
- Check `approval_requests_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))`
- Index `approval_requests_one_pending_key`: `btree (tenant_id, request_type, subject_id) WHERE (status = 'pending'::text)`
- Index `approval_requests_requester_idx`: `btree (tenant_id, requested_by_user_id, submitted_at DESC)`

Row-level security policies:

- `approval_requests_insert` (restrictive, INSERT, to acube_app); with check `((requested_by_user_id = ( SELECT app.current_user_id() AS current_user_id)) AND (status = 'pending'::text))`
- `approval_requests_select` (restrictive, SELECT, to acube_app); using `((requested_by_user_id = ( SELECT app.current_user_id() AS current_user_id)) OR app.bound_user_approves(id))`
- `approval_requests_update` (restrictive, UPDATE, to acube_app); using `((requested_by_user_id = ( SELECT app.current_user_id() AS current_user_id)) OR app.bound_user_approves(id))`; with check `(((requested_by_user_id = ( SELECT app.current_user_id() AS current_user_id)) AND (status = 'cancelled'::text)) OR (app.bound_user_approves(id) AND (requested_by_user_id <> ( SELECT app.current_user_id() AS current_user_id))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `approval_steps`

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (approval_request_id, approver_user_id, step_number, tenant_id), UPDATE (comment, decided_at, decided_by_user_id, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default           |
| --------------------- | -------------------------- | ---- | ----------------- |
| `id`                  | `uuid`                     | no   | `uuidv7()`        |
| `tenant_id`           | `uuid`                     | no   |                   |
| `approval_request_id` | `uuid`                     | no   |                   |
| `step_number`         | `integer`                  | no   |                   |
| `approver_user_id`    | `uuid`                     | no   |                   |
| `status`              | `text`                     | no   | `'pending'::text` |
| `decided_by_user_id`  | `uuid`                     | yes  |                   |
| `decided_at`          | `timestamp with time zone` | yes  |                   |
| `comment`             | `text`                     | yes  |                   |

Constraints and indexes:

- Primary key `approval_steps_pkey`: `PRIMARY KEY (id)`
- Unique `approval_steps_approval_request_id_step_number_key`: `UNIQUE (approval_request_id, step_number)`
- Unique `approval_steps_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `approval_steps_tenant_id_approval_request_id_fkey`: `FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests(tenant_id, id)`
- Foreign key `approval_steps_tenant_id_approver_user_id_fkey`: `FOREIGN KEY (tenant_id, approver_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `approval_steps_tenant_id_decided_by_user_id_fkey`: `FOREIGN KEY (tenant_id, decided_by_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `approval_steps_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `approval_steps_check`: `CHECK (((status = 'pending'::text) = (decided_at IS NULL)))`
- Check `approval_steps_check1`: `CHECK (((status = ANY (ARRAY['pending'::text, 'skipped'::text])) OR (decided_by_user_id IS NOT NULL)))`
- Check `approval_steps_comment_check`: `CHECK ((length(comment) <= 2000))`
- Check `approval_steps_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'skipped'::text])))`
- Check `approval_steps_step_number_check`: `CHECK (((step_number >= 1) AND (step_number <= 20)))`
- Index `approval_steps_decider_idx`: `btree (tenant_id, decided_by_user_id) WHERE (decided_by_user_id IS NOT NULL)`
- Index `approval_steps_inbox_idx`: `btree (tenant_id, approver_user_id) WHERE (status = 'pending'::text)`
- Index `approval_steps_request_idx`: `btree (tenant_id, approval_request_id)`

Row-level security policies:

- `approval_steps_insert` (restrictive, INSERT, to acube_app); with check `((approver_user_id <> ( SELECT app.current_user_id() AS current_user_id)) AND (EXISTS ( SELECT 1 FROM approval_requests r WHERE ((r.id = approval_steps.approval_request_id) AND (r.requested_by_user_id = ( SELECT app.current_user_id() AS current_user_id))))))`
- `approval_steps_select` (restrictive, SELECT, to acube_app); using `((approver_user_id = ( SELECT app.current_user_id() AS current_user_id)) OR app.bound_user_approves(approval_request_id) OR (EXISTS ( SELECT 1 FROM approval_requests r WHERE ((r.id = approval_steps.approval_request_id) AND (r.requested_by_user_id = ( SELECT app.current_user_id() AS current_user_id))))))`
- `approval_steps_update` (restrictive, UPDATE, to acube_app); using `((status = 'pending'::text) AND (app.approval_step_role(id) IS NOT NULL))`; with check `(decided_by_user_id = ( SELECT app.current_user_id() AS current_user_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `approval_settings`

Per company: approval reminders, escalation and delegation (IMP-158; owner decision 2026-12-16 item 14, BR-APR-001). Provisional defaults: a reminder after 2 working days, escalation to HR after 5, delegation on. 0 days turns a reminder or an escalation off.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` SELECT; `acube_app` UPDATE (delegation_enabled, escalation_working_days, reminder_working_days); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                    | Type                       | Null | Default | Description                                                                                                                                   |
| ------------------------- | -------------------------- | ---- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `tenant_id`               | `uuid`                     | no   |         |                                                                                                                                               |
| `reminder_working_days`   | `smallint`                 | no   | `2`     | Working days after the submission day before the approver is reminded once (0: never).                                                        |
| `escalation_working_days` | `smallint`                 | no   | `5`     | Working days after the submission day before the step is escalated once to an all-branch HR holder (0: never); the approver can still decide. |
| `delegation_enabled`      | `boolean`                  | no   | `true`  | Whether approvers may delegate their pending steps for a date range.                                                                          |
| `updated_at`              | `timestamp with time zone` | no   | `now()` |                                                                                                                                               |

Constraints and indexes:

- Primary key `approval_settings_pkey`: `PRIMARY KEY (tenant_id)`
- Foreign key `approval_settings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `approval_settings_escalation_after_reminder`: `CHECK (((reminder_working_days = 0) OR (escalation_working_days = 0) OR (escalation_working_days > reminder_working_days)))`
- Check `approval_settings_escalation_working_days_check`: `CHECK (((escalation_working_days >= 0) AND (escalation_working_days <= 60)))`
- Check `approval_settings_reminder_working_days_check`: `CHECK (((reminder_working_days >= 0) AND (reminder_working_days <= 30)))`

Row-level security policies:

- `approval_settings_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_all_scope('organization.settings.manage'::text) OR app.bound_user_all_scope('leave.manage'::text))`; with check `(app.bound_user_all_scope('organization.settings.manage'::text) OR app.bound_user_all_scope('leave.manage'::text))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.approval_settings FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('approvals')`
- `approval_settings_no_delete`: `BEFORE DELETE ON public.approval_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `approval_settings_updated_at`: `BEFORE UPDATE ON public.approval_settings FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.approval_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('approvals')`

### `approval_delegations`

An approver's delegation of their pending approval steps to another person holding approvals.decide, for a date range with a reason (IMP-158; owner decision 2026-12-16 item 14). Never to oneself; one person's ranges never overlap; cancelled only before it starts; never deleted. Bank and PAN change requests are never delegated.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (end_date, from_user_id, reason, start_date, tenant_id, to_user_id), UPDATE (cancelled_at); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column         | Type                       | Null | Default    |
| -------------- | -------------------------- | ---- | ---------- |
| `id`           | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`    | `uuid`                     | no   |            |
| `from_user_id` | `uuid`                     | no   |            |
| `to_user_id`   | `uuid`                     | no   |            |
| `start_date`   | `date`                     | no   |            |
| `end_date`     | `date`                     | no   |            |
| `reason`       | `text`                     | no   |            |
| `created_at`   | `timestamp with time zone` | no   | `now()`    |
| `cancelled_at` | `timestamp with time zone` | yes  |            |

Constraints and indexes:

- Primary key `approval_delegations_pkey`: `PRIMARY KEY (id)`
- Unique `approval_delegations_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `approval_delegations_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `approval_delegations_tenant_id_from_user_id_fkey`: `FOREIGN KEY (tenant_id, from_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `approval_delegations_tenant_id_to_user_id_fkey`: `FOREIGN KEY (tenant_id, to_user_id) REFERENCES users(tenant_id, id)`
- Exclusion `approval_delegations_no_overlap`: `EXCLUDE USING gist (tenant_id WITH =, from_user_id WITH =, daterange(start_date, end_date, '[]'::text) WITH &&) WHERE ((cancelled_at IS NULL))`
- Check `approval_delegations_dates`: `CHECK ((end_date >= start_date))`
- Check `approval_delegations_not_self`: `CHECK ((from_user_id <> to_user_id))`
- Check `approval_delegations_reason_check`: `CHECK (((length(btrim(reason)) >= 3) AND (length(btrim(reason)) <= 500)))`
- Index `approval_delegations_to_idx`: `btree (tenant_id, to_user_id, start_date) WHERE (cancelled_at IS NULL)`

Row-level security policies:

- `approval_delegations_insert` (restrictive, INSERT, to acube_app); with check `((from_user_id = ( SELECT app.current_user_id() AS current_user_id)) AND (app.current_user_has_permission('approvals.decide'::text) OR app.current_user_has_permission('leave.manage'::text)))`
- `approval_delegations_select` (restrictive, SELECT, to acube_app); using `((from_user_id = ( SELECT app.current_user_id() AS current_user_id)) OR (to_user_id = ( SELECT app.current_user_id() AS current_user_id)))`
- `approval_delegations_update` (restrictive, UPDATE, to acube_app); using `(from_user_id = ( SELECT app.current_user_id() AS current_user_id))`; with check `(from_user_id = ( SELECT app.current_user_id() AS current_user_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `approval_delegations_guard`: `BEFORE INSERT OR UPDATE ON public.approval_delegations FOR EACH ROW EXECUTE FUNCTION app.approval_delegation_guard()`
- `approval_delegations_no_delete`: `BEFORE DELETE ON public.approval_delegations FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `approval_delegations_no_truncate`: `BEFORE TRUNCATE ON public.approval_delegations FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `approval_step_events`

A pending approval step's reminder (to its approver) or escalation (to an all-branch HR holder), each at most once per step, with the working days counted (IMP-158). Written by the worker's job only; append-only.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column             | Type                       | Null | Default    | Description                                                                                                  |
| ------------------ | -------------------------- | ---- | ---------- | ------------------------------------------------------------------------------------------------------------ |
| `id`               | `uuid`                     | no   | `uuidv7()` |                                                                                                              |
| `tenant_id`        | `uuid`                     | no   |            |                                                                                                              |
| `approval_step_id` | `uuid`                     | no   |            |                                                                                                              |
| `kind`             | `text`                     | no   |            |                                                                                                              |
| `user_id`          | `uuid`                     | no   |            | reminded: the approver reminded; escalated: the HR holder the step was escalated to, who may then decide it. |
| `working_days`     | `smallint`                 | no   |            |                                                                                                              |
| `created_at`       | `timestamp with time zone` | no   | `now()`    |                                                                                                              |

Constraints and indexes:

- Primary key `approval_step_events_pkey`: `PRIMARY KEY (id)`
- Unique `approval_step_events_approval_step_id_kind_key`: `UNIQUE (approval_step_id, kind)`
- Unique `approval_step_events_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `approval_step_events_tenant_id_approval_step_id_fkey`: `FOREIGN KEY (tenant_id, approval_step_id) REFERENCES approval_steps(tenant_id, id)`
- Foreign key `approval_step_events_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `approval_step_events_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id)`
- Check `approval_step_events_kind_check`: `CHECK ((kind = ANY (ARRAY['reminded'::text, 'escalated'::text])))`
- Check `approval_step_events_working_days_check`: `CHECK ((working_days >= 0))`
- Index `approval_step_events_user_idx`: `btree (tenant_id, user_id, kind)`

Row-level security policies:

- `approval_step_events_select` (restrictive, SELECT, to acube_app); using `((user_id = ( SELECT app.current_user_id() AS current_user_id)) OR (EXISTS ( SELECT 1 FROM approval_steps s WHERE ((s.tenant_id = approval_step_events.tenant_id) AND (s.id = approval_step_events.approval_step_id)))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `approval_step_events_append_only`: `BEFORE DELETE OR UPDATE ON public.approval_step_events FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `approval_step_events_no_truncate`: `BEFORE TRUNCATE ON public.approval_step_events FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `clients`

- **Row-level security:** yes
- **Data class:** Personal (the primary contact's name, role, email and phone; the rest is Internal)
- **Grants:** `acube_app` INSERT, SELECT; `acube_app` UPDATE (billing_address, city, contact_email, contact_name, contact_phone, contact_role, industry, name, status); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type                       | Null | Default          | Description                                             |
| ----------------- | -------------------------- | ---- | ---------------- | ------------------------------------------------------- |
| `id`              | `uuid`                     | no   | `uuidv7()`       |                                                         |
| `tenant_id`       | `uuid`                     | no   |                  |                                                         |
| `code`            | `text`                     | no   |                  |                                                         |
| `name`            | `text`                     | no   |                  |                                                         |
| `status`          | `text`                     | no   | `'active'::text` |                                                         |
| `created_at`      | `timestamp with time zone` | no   | `now()`          |                                                         |
| `updated_at`      | `timestamp with time zone` | no   | `now()`          |                                                         |
| `industry`        | `text`                     | yes  |                  |                                                         |
| `city`            | `text`                     | yes  |                  |                                                         |
| `contact_name`    | `text`                     | yes  |                  | Primary contact at the client: personal data (IMP-133). |
| `contact_role`    | `text`                     | yes  |                  |                                                         |
| `contact_email`   | `text`                     | yes  |                  | Primary contact's email: personal data (IMP-133).       |
| `contact_phone`   | `text`                     | yes  |                  | Primary contact's phone: personal data (IMP-133).       |
| `billing_address` | `text`                     | yes  |                  |                                                         |

Constraints and indexes:

- Primary key `clients_pkey`: `PRIMARY KEY (id)`
- Unique `clients_tenant_id_code_key`: `UNIQUE (tenant_id, code)`
- Unique `clients_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `clients_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `clients_billing_address_check`: `CHECK (((length(btrim(billing_address)) >= 1) AND (length(btrim(billing_address)) <= 1000)))`
- Check `clients_city_check`: `CHECK (((length(btrim(city)) >= 1) AND (length(btrim(city)) <= 100)))`
- Check `clients_code_check`: `CHECK ((code ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'::text))`
- Check `clients_contact_email_check`: `CHECK (((length(contact_email) <= 254) AND (contact_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'::text)))`
- Check `clients_contact_name_check`: `CHECK (((length(btrim(contact_name)) >= 1) AND (length(btrim(contact_name)) <= 200)))`
- Check `clients_contact_phone_check`: `CHECK ((contact_phone ~ '^\+?[0-9][0-9 ()-]{5,23}$'::text))`
- Check `clients_contact_role_check`: `CHECK (((length(btrim(contact_role)) >= 1) AND (length(btrim(contact_role)) <= 100)))`
- Check `clients_industry_check`: `CHECK (((length(btrim(industry)) >= 1) AND (length(btrim(industry)) <= 100)))`
- Check `clients_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Check `clients_status_check`: `CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))`

Row-level security policies:

- `client_scope_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('projects.master.manage'::text)`
- `client_scope_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('projects.master.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `clients_updated_at`: `BEFORE UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `projects`

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT, SELECT; `acube_app` UPDATE (billable, description, end_date, estimated_hours, external_key, manager_employee_id, name, status, warn_at_percent); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default          | Description                                                                                              |
| --------------------- | -------------------------- | ---- | ---------------- | -------------------------------------------------------------------------------------------------------- |
| `id`                  | `uuid`                     | no   | `uuidv7()`       |                                                                                                          |
| `tenant_id`           | `uuid`                     | no   |                  |                                                                                                          |
| `client_id`           | `uuid`                     | no   |                  |                                                                                                          |
| `code`                | `text`                     | no   |                  |                                                                                                          |
| `name`                | `text`                     | no   |                  |                                                                                                          |
| `description`         | `text`                     | yes  |                  |                                                                                                          |
| `manager_employee_id` | `uuid`                     | yes  |                  |                                                                                                          |
| `billable`            | `boolean`                  | no   | `false`          |                                                                                                          |
| `estimated_hours`     | `numeric(10,2)`            | yes  |                  |                                                                                                          |
| `start_date`          | `date`                     | no   |                  |                                                                                                          |
| `end_date`            | `date`                     | yes  |                  |                                                                                                          |
| `status`              | `text`                     | no   | `'active'::text` |                                                                                                          |
| `created_at`          | `timestamp with time zone` | no   | `now()`          |                                                                                                          |
| `updated_at`          | `timestamp with time zone` | no   | `now()`          |                                                                                                          |
| `warn_at_percent`     | `smallint`                 | no   | `80`             | Warn when approved hours reach this percentage of the estimate (IMP-133; 80 is a provisional default).   |
| `external_key`        | `text`                     | yes  |                  | An optional typed reference such as a Jira project key, unique in the company (IMP-133). No integration. |

Constraints and indexes:

- Primary key `projects_pkey`: `PRIMARY KEY (id)`
- Unique `projects_tenant_id_code_key`: `UNIQUE (tenant_id, code)`
- Unique `projects_tenant_id_external_key_key`: `UNIQUE (tenant_id, external_key)`
- Unique `projects_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `projects_tenant_id_client_id_fkey`: `FOREIGN KEY (tenant_id, client_id) REFERENCES clients(tenant_id, id)`
- Foreign key `projects_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `projects_tenant_id_manager_employee_id_fkey`: `FOREIGN KEY (tenant_id, manager_employee_id) REFERENCES employees(tenant_id, id)`
- Check `projects_check`: `CHECK (((end_date IS NULL) OR (end_date >= start_date)))`
- Check `projects_code_check`: `CHECK ((code ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'::text))`
- Check `projects_description_check`: `CHECK ((length(description) <= 4000))`
- Check `projects_estimated_hours_check`: `CHECK ((estimated_hours >= (0)::numeric))`
- Check `projects_external_key_check`: `CHECK ((external_key ~ '^[A-Z][A-Z0-9_]{1,9}$'::text))`
- Check `projects_name_check`: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Check `projects_status_check`: `CHECK ((status = ANY (ARRAY['active'::text, 'on_hold'::text, 'closed'::text])))`
- Check `projects_warn_at_percent_check`: `CHECK (((warn_at_percent >= 1) AND (warn_at_percent <= 100)))`
- Index `projects_client_idx`: `btree (tenant_id, client_id)`
- Index `projects_manager_idx`: `btree (tenant_id, manager_employee_id)`

Row-level security policies:

- `project_scope_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_covers_project('projects.master.manage'::text, manager_employee_id)`
- `project_scope_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_covers_project('projects.master.manage'::text, manager_employee_id)`; with check `app.bound_user_covers_project('projects.master.manage'::text, manager_employee_id)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `projects_updated_at`: `BEFORE UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `project_assignments`

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT, SELECT; `acube_app` UPDATE (allocation_percent, billable, end_date, role_on_project); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default    |
| -------------------- | -------------------------- | ---- | ---------- |
| `id`                 | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`          | `uuid`                     | no   |            |
| `project_id`         | `uuid`                     | no   |            |
| `employee_id`        | `uuid`                     | no   |            |
| `start_date`         | `date`                     | no   |            |
| `end_date`           | `date`                     | yes  |            |
| `allocation_percent` | `numeric(5,2)`             | no   |            |
| `billable`           | `boolean`                  | no   |            |
| `role_on_project`    | `text`                     | yes  |            |
| `created_at`         | `timestamp with time zone` | no   | `now()`    |
| `updated_at`         | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `project_assignments_pkey`: `PRIMARY KEY (id)`
- Unique `project_assignments_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `project_assignments_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `project_assignments_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `project_assignments_tenant_id_project_id_fkey`: `FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)`
- Exclusion `project_assignments_tenant_id_project_id_employee_id_dater_excl`: `EXCLUDE USING gist (tenant_id WITH =, project_id WITH =, employee_id WITH =, daterange(start_date, end_date, '[]'::text) WITH &&)`
- Check `project_assignments_allocation_percent_check`: `CHECK (((allocation_percent > (0)::numeric) AND (allocation_percent <= (100)::numeric)))`
- Check `project_assignments_check`: `CHECK (((end_date IS NULL) OR (end_date >= start_date)))`
- Check `project_assignments_role_on_project_check`: `CHECK ((length(role_on_project) <= 100))`
- Index `project_assignments_employee_idx`: `btree (tenant_id, employee_id)`

Row-level security policies:

- `assignment_scope_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_covers_project('projects.assignments.manage'::text, ( SELECT p.manager_employee_id FROM projects p WHERE ((p.tenant_id = project_assignments.tenant_id) AND (p.id = project_assignments.project_id))))`
- `assignment_scope_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_covers_project('projects.assignments.manage'::text, ( SELECT p.manager_employee_id FROM projects p WHERE ((p.tenant_id = project_assignments.tenant_id) AND (p.id = project_assignments.project_id))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `project_assignments_updated_at`: `BEFORE UPDATE ON public.project_assignments FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `project_assignment_rates`

Billing rates. Restricted: read and write only behind projects.billing.view / projects.billing.manage.

- **Row-level security:** yes
- **Data class:** Sensitive (business-confidential)
- **Grants:** `acube_app` INSERT, SELECT; `acube_app` UPDATE (effective_to); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                  | Type                       | Null | Default    |
| ----------------------- | -------------------------- | ---- | ---------- |
| `id`                    | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`             | `uuid`                     | no   |            |
| `project_assignment_id` | `uuid`                     | no   |            |
| `effective_from`        | `date`                     | no   |            |
| `effective_to`          | `date`                     | yes  |            |
| `hourly_rate`           | `numeric(12,2)`            | no   |            |
| `currency`              | `text`                     | no   |            |
| `created_by_user_id`    | `uuid`                     | yes  |            |
| `created_at`            | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `project_assignment_rates_pkey`: `PRIMARY KEY (id)`
- Unique `project_assignment_rates_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `project_assignment_rates_tenant_id_created_by_user_id_fkey`: `FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `project_assignment_rates_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `project_assignment_rates_tenant_id_project_assignment_id_fkey`: `FOREIGN KEY (tenant_id, project_assignment_id) REFERENCES project_assignments(tenant_id, id) ON DELETE CASCADE`
- Exclusion `project_assignment_rates_tenant_id_project_assignment_id_d_excl`: `EXCLUDE USING gist (tenant_id WITH =, project_assignment_id WITH =, daterange(effective_from, effective_to, '[)'::text) WITH &&)`
- Check `project_assignment_rates_check`: `CHECK (((effective_to IS NULL) OR (effective_to > effective_from)))`
- Check `project_assignment_rates_currency_check`: `CHECK ((currency ~ '^[A-Z]{3}$'::text))`
- Check `project_assignment_rates_hourly_rate_check`: `CHECK ((hourly_rate > (0)::numeric))`
- Index `project_assignment_rates_creator_idx`: `btree (tenant_id, created_by_user_id)`

Row-level security policies:

- `rate_scope_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('projects.billing.manage'::text)`
- `rate_scope_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('projects.billing.view'::text) OR app.bound_user_all_scope('projects.billing.manage'::text))`
- `rate_scope_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('projects.billing.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `project_settings`

A company's project settings: the working week and leave day in hours, the utilisation bands and the approval wait (IMP-131; provisional defaults in app.project_policy when absent).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (approval_wait_days, leave_day_hours, over_percent, planner_bench_percent, planner_over_percent, planner_target_percent, tenant_id, under_percent, weekly_hours), UPDATE (approval_wait_days, leave_day_hours, over_percent, planner_bench_percent, planner_over_percent, planner_target_percent, under_percent, weekly_hours); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                   | Type                       | Null | Default | Description                                                                                                       |
| ------------------------ | -------------------------- | ---- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| `tenant_id`              | `uuid`                     | no   |         |                                                                                                                   |
| `weekly_hours`           | `numeric(4,1)`             | no   |         |                                                                                                                   |
| `leave_day_hours`        | `numeric(3,1)`             | no   |         |                                                                                                                   |
| `under_percent`          | `smallint`                 | no   |         |                                                                                                                   |
| `over_percent`           | `smallint`                 | no   |         |                                                                                                                   |
| `approval_wait_days`     | `smallint`                 | no   |         |                                                                                                                   |
| `updated_by`             | `uuid`                     | no   |         |                                                                                                                   |
| `version`                | `integer`                  | no   | `1`     |                                                                                                                   |
| `updated_at`             | `timestamp with time zone` | no   | `now()` |                                                                                                                   |
| `planner_target_percent` | `smallint`                 | yes  |         | Resource planner: the planned utilisation target (IMP-140); null means the provisional default, 85.               |
| `planner_over_percent`   | `smallint`                 | yes  |         | Resource planner: a person is over-allocated above this total (IMP-140); null means the provisional default, 100. |
| `planner_bench_percent`  | `smallint`                 | yes  |         | Resource planner: a person is on the bench below this total (IMP-140); null means the provisional default, 50.    |

Constraints and indexes:

- Primary key `project_settings_pkey`: `PRIMARY KEY (tenant_id)`
- Foreign key `project_settings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `project_settings_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `project_settings_approval_wait_days_check`: `CHECK (((approval_wait_days >= 1) AND (approval_wait_days <= 30)))`
- Check `project_settings_check`: `CHECK ((under_percent < over_percent))`
- Check `project_settings_leave_day_hours_check`: `CHECK ((((leave_day_hours >= 0.5) AND (leave_day_hours <= (24)::numeric)) AND ((leave_day_hours * (2)::numeric) = trunc((leave_day_hours * (2)::numeric)))))`
- Check `project_settings_over_percent_check`: `CHECK (((over_percent >= 101) AND (over_percent <= 300)))`
- Check `project_settings_planner_bench_percent_check`: `CHECK (((planner_bench_percent >= 1) AND (planner_bench_percent <= 99)))`
- Check `project_settings_planner_over_percent_check`: `CHECK (((planner_over_percent >= 100) AND (planner_over_percent <= 300)))`
- Check `project_settings_planner_target_percent_check`: `CHECK (((planner_target_percent >= 1) AND (planner_target_percent <= 100)))`
- Check `project_settings_under_percent_check`: `CHECK (((under_percent >= 1) AND (under_percent <= 99)))`
- Check `project_settings_version_check`: `CHECK ((version >= 1))`
- Check `project_settings_weekly_hours_check`: `CHECK ((((weekly_hours >= (1)::numeric) AND (weekly_hours <= (100)::numeric)) AND ((weekly_hours * (2)::numeric) = trunc((weekly_hours * (2)::numeric)))))`

Row-level security policies:

- `project_settings_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('projects.master.manage'::text)`
- `project_settings_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('projects.master.manage'::text)`; with check `app.bound_user_all_scope('projects.master.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.project_settings FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('projects')`
- `project_settings_guard`: `BEFORE INSERT OR UPDATE ON public.project_settings FOR EACH ROW EXECUTE FUNCTION app.project_settings_guard()`
- `project_settings_no_delete`: `BEFORE DELETE ON public.project_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `project_settings_no_truncate`: `BEFORE TRUNCATE ON public.project_settings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.project_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('projects')`

## Announcements

### `announcements`

A company announcement to everyone, a branch or a department: draft, scheduled, published or archived, pinned or not (IMP-115, HR-013).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (audience_kind, body, branch_id, department_id, email_requested, id, pinned, publish_at, status, tenant_id, title), UPDATE (audience_kind, body, branch_id, department_id, email_requested, pinned, publish_at, status, title); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type                       | Null | Default    |
| ----------------- | -------------------------- | ---- | ---------- |
| `id`              | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`       | `uuid`                     | no   |            |
| `title`           | `text`                     | no   |            |
| `body`            | `text`                     | no   |            |
| `audience_kind`   | `text`                     | no   |            |
| `branch_id`       | `uuid`                     | yes  |            |
| `department_id`   | `uuid`                     | yes  |            |
| `pinned`          | `boolean`                  | no   | `false`    |
| `email_requested` | `boolean`                  | no   | `false`    |
| `status`          | `text`                     | no   |            |
| `publish_at`      | `timestamp with time zone` | yes  |            |
| `published_at`    | `timestamp with time zone` | yes  |            |
| `archived_at`     | `timestamp with time zone` | yes  |            |
| `archived_from`   | `text`                     | yes  |            |
| `created_by`      | `uuid`                     | no   |            |
| `updated_by`      | `uuid`                     | no   |            |
| `version`         | `integer`                  | no   | `1`        |
| `created_at`      | `timestamp with time zone` | no   | `now()`    |
| `updated_at`      | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `announcements_pkey`: `PRIMARY KEY (id)`
- Unique `announcements_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `announcements_tenant_id_branch_id_fkey`: `FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)`
- Foreign key `announcements_tenant_id_created_by_fkey`: `FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)`
- Foreign key `announcements_tenant_id_department_id_fkey`: `FOREIGN KEY (tenant_id, department_id) REFERENCES departments(tenant_id, id)`
- Foreign key `announcements_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `announcements_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `announcements_archived_from_check`: `CHECK ((archived_from = ANY (ARRAY['draft'::text, 'scheduled'::text, 'published'::text])))`
- Check `announcements_audience_kind_check`: `CHECK ((audience_kind = ANY (ARRAY['all'::text, 'branch'::text, 'department'::text])))`
- Check `announcements_body_check`: `CHECK (((length(btrim(body)) >= 1) AND (length(btrim(body)) <= 5000)))`
- Check `announcements_check`: `CHECK (((audience_kind = 'branch'::text) = (branch_id IS NOT NULL)))`
- Check `announcements_check1`: `CHECK (((audience_kind = 'department'::text) = (department_id IS NOT NULL)))`
- Check `announcements_check2`: `CHECK (((status <> 'scheduled'::text) OR (publish_at IS NOT NULL)))`
- Check `announcements_check3`: `CHECK (((status <> 'published'::text) OR (published_at IS NOT NULL)))`
- Check `announcements_check4`: `CHECK (((status = 'archived'::text) = ((archived_at IS NOT NULL) AND (archived_from IS NOT NULL))))`
- Check `announcements_check5`: `CHECK (((archived_from IS DISTINCT FROM 'published'::text) OR (published_at IS NOT NULL) OR (publish_at IS NOT NULL)))`
- Check `announcements_status_check`: `CHECK ((status = ANY (ARRAY['draft'::text, 'scheduled'::text, 'published'::text, 'archived'::text])))`
- Check `announcements_title_check`: `CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 120)))`
- Check `announcements_version_check`: `CHECK ((version >= 1))`
- Index `announcements_by_status`: `btree (tenant_id, status, publish_at)`

Row-level security policies:

- `announcements_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('announcements.manage'::text)`
- `announcements_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('announcements.manage'::text) OR ((app.announcement_state(status, publish_at) = 'published'::text) AND app.bound_user_in_audience(audience_kind, branch_id, department_id)))`
- `announcements_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('announcements.manage'::text)`; with check `app.bound_user_all_scope('announcements.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `announcements_guard`: `BEFORE INSERT OR UPDATE ON public.announcements FOR EACH ROW EXECUTE FUNCTION app.announcement_guard()`
- `announcements_no_delete`: `BEFORE DELETE ON public.announcements FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `announcements_no_truncate`: `BEFORE TRUNCATE ON public.announcements FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `announcements_verify`: `BEFORE INSERT OR UPDATE ON public.announcements FOR EACH ROW EXECUTE FUNCTION app.announcement_check()`

### `announcement_reads`

Who has read an announcement, and when (IMP-115, HR-013); once per user and post.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (announcement_id, tenant_id, user_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type                       | Null | Default    |
| ----------------- | -------------------------- | ---- | ---------- |
| `id`              | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`       | `uuid`                     | no   |            |
| `announcement_id` | `uuid`                     | no   |            |
| `user_id`         | `uuid`                     | no   |            |
| `read_at`         | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `announcement_reads_pkey`: `PRIMARY KEY (id)`
- Unique `announcement_reads_tenant_id_announcement_id_user_id_key`: `UNIQUE (tenant_id, announcement_id, user_id)`
- Unique `announcement_reads_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `announcement_reads_tenant_id_announcement_id_fkey`: `FOREIGN KEY (tenant_id, announcement_id) REFERENCES announcements(tenant_id, id)`
- Foreign key `announcement_reads_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `announcement_reads_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id)`

Row-level security policies:

- `announcement_reads_insert` (restrictive, INSERT, to acube_app); with check `((user_id = app.current_user_id()) AND (EXISTS ( SELECT 1 FROM announcements a WHERE ((a.tenant_id = announcement_reads.tenant_id) AND (a.id = announcement_reads.announcement_id) AND (app.announcement_state(a.status, a.publish_at) = 'published'::text) AND app.bound_user_in_audience(a.audience_kind, a.branch_id, a.department_id)))))`
- `announcement_reads_select` (restrictive, SELECT, to acube_app); using `((user_id = app.current_user_id()) OR app.bound_user_all_scope('announcements.manage'::text))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `announcement_reads_append_only`: `BEFORE DELETE OR UPDATE ON public.announcement_reads FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `announcement_reads_no_truncate`: `BEFORE TRUNCATE ON public.announcement_reads FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

## Onboarding

### `onboardings`

A new joiner's onboarding: stage, personal email, buddy, blocker and reminders (IMP-121, HR-006; BR-ONB-001 provisional).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (blocker_note, buddy_employee_id, employee_id, id, personal_email, stage, tenant_id, welcome_requested_at), UPDATE (blocker_note, buddy_employee_id, reminder_count, stage, withdrawn_reason); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                 | Type                       | Null | Default                  |
| ---------------------- | -------------------------- | ---- | ------------------------ |
| `id`                   | `uuid`                     | no   | `uuidv7()`               |
| `tenant_id`            | `uuid`                     | no   |                          |
| `employee_id`          | `uuid`                     | no   |                          |
| `stage`                | `text`                     | no   | `'offer_accepted'::text` |
| `personal_email`       | `text`                     | no   |                          |
| `buddy_employee_id`    | `uuid`                     | yes  |                          |
| `blocker_note`         | `text`                     | yes  |                          |
| `welcome_requested_at` | `timestamp with time zone` | yes  |                          |
| `reminder_count`       | `integer`                  | no   | `0`                      |
| `last_reminded_at`     | `timestamp with time zone` | yes  |                          |
| `joined_at`            | `timestamp with time zone` | yes  |                          |
| `withdrawn_at`         | `timestamp with time zone` | yes  |                          |
| `withdrawn_reason`     | `text`                     | yes  |                          |
| `created_by`           | `uuid`                     | no   |                          |
| `updated_by`           | `uuid`                     | no   |                          |
| `version`              | `integer`                  | no   | `1`                      |
| `created_at`           | `timestamp with time zone` | no   | `now()`                  |
| `updated_at`           | `timestamp with time zone` | no   | `now()`                  |

Constraints and indexes:

- Primary key `onboardings_pkey`: `PRIMARY KEY (id)`
- Unique `onboardings_tenant_id_employee_id_key`: `UNIQUE (tenant_id, employee_id)`
- Unique `onboardings_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `onboardings_tenant_id_buddy_employee_id_fkey`: `FOREIGN KEY (tenant_id, buddy_employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `onboardings_tenant_id_created_by_fkey`: `FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)`
- Foreign key `onboardings_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `onboardings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `onboardings_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `onboardings_blocker_note_check`: `CHECK (((length(btrim(blocker_note)) >= 1) AND (length(btrim(blocker_note)) <= 200)))`
- Check `onboardings_check`: `CHECK ((buddy_employee_id IS DISTINCT FROM employee_id))`
- Check `onboardings_check1`: `CHECK (((stage = 'joined'::text) = (joined_at IS NOT NULL)))`
- Check `onboardings_check2`: `CHECK (((stage = 'withdrawn'::text) = ((withdrawn_at IS NOT NULL) AND (withdrawn_reason IS NOT NULL))))`
- Check `onboardings_check3`: `CHECK (((reminder_count = 0) = (last_reminded_at IS NULL)))`
- Check `onboardings_personal_email_check`: `CHECK (((personal_email ~~ '%_@_%'::text) AND (length(personal_email) <= 320)))`
- Check `onboardings_reminder_count_check`: `CHECK ((reminder_count >= 0))`
- Check `onboardings_stage_check`: `CHECK ((stage = ANY (ARRAY['offer_accepted'::text, 'documents'::text, 'it_setup'::text, 'joined'::text, 'withdrawn'::text])))`
- Check `onboardings_version_check`: `CHECK ((version >= 1))`
- Check `onboardings_withdrawn_reason_check`: `CHECK (((length(btrim(withdrawn_reason)) >= 1) AND (length(btrim(withdrawn_reason)) <= 500)))`
- Index `onboardings_by_stage`: `btree (tenant_id, stage)`

Row-level security policies:

- `onboardings_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_covers_joiner('onboarding.manage'::text, employee_id)`
- `onboardings_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_covers_joiner('onboarding.manage'::text, employee_id) OR app.bound_user_covers_joiner('onboarding.it'::text, employee_id) OR app.bound_user_covers_joiner('onboarding.view'::text, employee_id) OR app.bound_user_is_employee(employee_id))`
- `onboardings_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_covers_joiner('onboarding.manage'::text, employee_id)`; with check `app.bound_user_covers_joiner('onboarding.manage'::text, employee_id)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `onboardings_employee_status`: `AFTER UPDATE OF stage ON public.onboardings FOR EACH ROW EXECUTE FUNCTION app.onboarding_employee_status()`
- `onboardings_guard`: `BEFORE INSERT OR UPDATE ON public.onboardings FOR EACH ROW EXECUTE FUNCTION app.onboarding_guard()`
- `onboardings_no_delete`: `BEFORE DELETE ON public.onboardings FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `onboardings_no_truncate`: `BEFORE TRUNCATE ON public.onboardings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `onboardings_verify`: `BEFORE INSERT OR UPDATE ON public.onboardings FOR EACH ROW EXECUTE FUNCTION app.onboarding_check()`

### `onboarding_offers`

The annual CTC offered to a joiner (IMP-121): sensitive pay data, read by onboarding managers and salary readers. Not a salary revision.

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (ctc_offered, onboarding_id, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column          | Type                       | Null | Default    |
| --------------- | -------------------------- | ---- | ---------- |
| `id`            | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`     | `uuid`                     | no   |            |
| `onboarding_id` | `uuid`                     | no   |            |
| `ctc_offered`   | `numeric(12,2)`            | no   |            |
| `created_at`    | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `onboarding_offers_pkey`: `PRIMARY KEY (id)`
- Unique `onboarding_offers_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `onboarding_offers_tenant_id_onboarding_id_key`: `UNIQUE (tenant_id, onboarding_id)`
- Foreign key `onboarding_offers_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `onboarding_offers_tenant_id_onboarding_id_fkey`: `FOREIGN KEY (tenant_id, onboarding_id) REFERENCES onboardings(tenant_id, id)`
- Check `onboarding_offers_ctc_offered_check`: `CHECK ((ctc_offered > (0)::numeric))`

Row-level security policies:

- `onboarding_offers_insert` (restrictive, INSERT, to acube_app); with check `(EXISTS ( SELECT 1 FROM onboardings o WHERE ((o.tenant_id = onboarding_offers.tenant_id) AND (o.id = onboarding_offers.onboarding_id) AND app.bound_user_covers_joiner('onboarding.manage'::text, o.employee_id))))`
- `onboarding_offers_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_all_scope('payroll.salary.manage'::text) OR app.bound_user_all_scope('payroll.salary.view'::text) OR (EXISTS ( SELECT 1 FROM onboardings o WHERE ((o.tenant_id = onboarding_offers.tenant_id) AND (o.id = onboarding_offers.onboarding_id) AND app.bound_user_covers_joiner('onboarding.manage'::text, o.employee_id)))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `onboarding_offers_append_only`: `BEFORE DELETE OR UPDATE ON public.onboarding_offers FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `onboarding_offers_no_truncate`: `BEFORE TRUNCATE ON public.onboarding_offers FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `onboarding_checklist_templates`

The company's onboarding checklist, copied to each new joiner (IMP-121; BR-ONB-001: the design's 13 items are the suggested set).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (detail, item_group, key, needs_verification, owner, position, tenant_id, title); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type      | Null | Default    |
| -------------------- | --------- | ---- | ---------- |
| `id`                 | `uuid`    | no   | `uuidv7()` |
| `tenant_id`          | `uuid`    | no   |            |
| `key`                | `text`    | no   |            |
| `item_group`         | `text`    | no   |            |
| `title`              | `text`    | no   |            |
| `detail`             | `text`    | no   | `''::text` |
| `owner`              | `text`    | no   |            |
| `needs_verification` | `boolean` | no   | `false`    |
| `position`           | `integer` | no   |            |

Constraints and indexes:

- Primary key `onboarding_checklist_templates_pkey`: `PRIMARY KEY (id)`
- Unique `onboarding_checklist_templates_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `onboarding_checklist_templates_tenant_id_key_key`: `UNIQUE (tenant_id, key)`
- Foreign key `onboarding_checklist_templates_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `onboarding_checklist_templates_detail_check`: `CHECK ((length(detail) <= 300))`
- Check `onboarding_checklist_templates_item_group_check`: `CHECK ((item_group = ANY (ARRAY['documents'::text, 'payroll'::text, 'day_one'::text])))`
- Check `onboarding_checklist_templates_key_check`: `CHECK ((key ~ '^[a-z][a-z0-9_]{0,39}$'::text))`
- Check `onboarding_checklist_templates_owner_check`: `CHECK ((owner = ANY (ARRAY['joiner'::text, 'hr'::text, 'it'::text])))`
- Check `onboarding_checklist_templates_position_check`: `CHECK ((("position" >= 1) AND ("position" <= 100)))`
- Check `onboarding_checklist_templates_title_check`: `CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 120)))`

Row-level security policies:

- `onboarding_templates_delete` (restrictive, DELETE, to acube_app); using `app.bound_user_all_scope('onboarding.manage'::text)`
- `onboarding_templates_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('onboarding.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `onboarding_items`

A joiner's checklist item, copied from the template: pending, done or verified, and by whom (IMP-121).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (detail, item_group, key, needs_verification, onboarding_id, owner, position, tenant_id, title), UPDATE (state); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column               | Type                       | Null | Default           |
| -------------------- | -------------------------- | ---- | ----------------- |
| `id`                 | `uuid`                     | no   | `uuidv7()`        |
| `tenant_id`          | `uuid`                     | no   |                   |
| `onboarding_id`      | `uuid`                     | no   |                   |
| `key`                | `text`                     | no   |                   |
| `item_group`         | `text`                     | no   |                   |
| `title`              | `text`                     | no   |                   |
| `detail`             | `text`                     | no   | `''::text`        |
| `owner`              | `text`                     | no   |                   |
| `needs_verification` | `boolean`                  | no   | `false`           |
| `position`           | `integer`                  | no   |                   |
| `state`              | `text`                     | no   | `'pending'::text` |
| `done_by`            | `uuid`                     | yes  |                   |
| `done_at`            | `timestamp with time zone` | yes  |                   |
| `verified_by`        | `uuid`                     | yes  |                   |
| `verified_at`        | `timestamp with time zone` | yes  |                   |
| `updated_at`         | `timestamp with time zone` | no   | `now()`           |

Constraints and indexes:

- Primary key `onboarding_items_pkey`: `PRIMARY KEY (id)`
- Unique `onboarding_items_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `onboarding_items_tenant_id_onboarding_id_key_key`: `UNIQUE (tenant_id, onboarding_id, key)`
- Foreign key `onboarding_items_tenant_id_done_by_fkey`: `FOREIGN KEY (tenant_id, done_by) REFERENCES users(tenant_id, id)`
- Foreign key `onboarding_items_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `onboarding_items_tenant_id_onboarding_id_fkey`: `FOREIGN KEY (tenant_id, onboarding_id) REFERENCES onboardings(tenant_id, id)`
- Foreign key `onboarding_items_tenant_id_verified_by_fkey`: `FOREIGN KEY (tenant_id, verified_by) REFERENCES users(tenant_id, id)`
- Check `onboarding_items_check`: `CHECK (((state = 'pending'::text) = (done_at IS NULL)))`
- Check `onboarding_items_check1`: `CHECK (((state <> 'pending'::text) OR (done_by IS NULL)))`
- Check `onboarding_items_check2`: `CHECK (((state = 'verified'::text) = (verified_at IS NOT NULL)))`
- Check `onboarding_items_check3`: `CHECK (((state = 'verified'::text) OR (verified_by IS NULL)))`
- Check `onboarding_items_check4`: `CHECK (((state <> 'verified'::text) OR needs_verification))`
- Check `onboarding_items_detail_check`: `CHECK ((length(detail) <= 300))`
- Check `onboarding_items_item_group_check`: `CHECK ((item_group = ANY (ARRAY['documents'::text, 'payroll'::text, 'day_one'::text])))`
- Check `onboarding_items_key_check`: `CHECK ((key ~ '^[a-z][a-z0-9_]{0,39}$'::text))`
- Check `onboarding_items_owner_check`: `CHECK ((owner = ANY (ARRAY['joiner'::text, 'hr'::text, 'it'::text])))`
- Check `onboarding_items_position_check`: `CHECK ((("position" >= 1) AND ("position" <= 100)))`
- Check `onboarding_items_state_check`: `CHECK ((state = ANY (ARRAY['pending'::text, 'done'::text, 'verified'::text])))`
- Check `onboarding_items_title_check`: `CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 120)))`
- Index `onboarding_items_by_onboarding`: `btree (tenant_id, onboarding_id, "position")`

Row-level security policies:

- `onboarding_items_insert` (restrictive, INSERT, to acube_app); with check `(EXISTS ( SELECT 1 FROM onboardings o WHERE ((o.tenant_id = onboarding_items.tenant_id) AND (o.id = onboarding_items.onboarding_id) AND app.bound_user_covers_joiner('onboarding.manage'::text, o.employee_id))))`
- `onboarding_items_select` (restrictive, SELECT, to acube_app); using `(EXISTS ( SELECT 1 FROM onboardings o WHERE ((o.tenant_id = onboarding_items.tenant_id) AND (o.id = onboarding_items.onboarding_id) AND (app.bound_user_covers_joiner('onboarding.manage'::text, o.employee_id) OR app.bound_user_is_employee(o.employee_id) OR ((onboarding_items.owner = 'it'::text) AND app.bound_user_covers_joiner('onboarding.it'::text, o.employee_id)) OR ((onboarding_items.item_group = 'payroll'::text) AND app.bound_user_covers_joiner('onboarding.view'::text, o.employee_id))))))`
- `onboarding_items_update` (restrictive, UPDATE, to acube_app); using `(EXISTS ( SELECT 1 FROM onboardings o WHERE ((o.tenant_id = onboarding_items.tenant_id) AND (o.id = onboarding_items.onboarding_id) AND (app.bound_user_covers_joiner('onboarding.manage'::text, o.employee_id) OR app.bound_user_is_employee(o.employee_id) OR ((onboarding_items.owner = 'it'::text) AND app.bound_user_covers_joiner('onboarding.it'::text, o.employee_id))))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `onboarding_items_guard`: `BEFORE INSERT OR UPDATE ON public.onboarding_items FOR EACH ROW EXECUTE FUNCTION app.onboarding_item_guard()`
- `onboarding_items_no_delete`: `BEFORE DELETE ON public.onboarding_items FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `onboarding_items_no_truncate`: `BEFORE TRUNCATE ON public.onboarding_items FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `onboarding_items_verify`: `BEFORE INSERT OR UPDATE ON public.onboarding_items FOR EACH ROW EXECUTE FUNCTION app.onboarding_item_check()`

### `onboarding_settings`

A company's onboarding settings: readiness thresholds, windows, the joining status and the day-one agenda (IMP-121; BR-ONB-001 provisional defaults when absent).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (agenda, at_risk_days, at_risk_percent, attention_days, behind_days, behind_percent, calendar_weeks, it_due_days, joined_status, tenant_id), UPDATE (agenda, at_risk_days, at_risk_percent, attention_days, behind_days, behind_percent, calendar_weeks, it_due_days, joined_status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column            | Type                       | Null | Default       |
| ----------------- | -------------------------- | ---- | ------------- |
| `tenant_id`       | `uuid`                     | no   |               |
| `at_risk_days`    | `integer`                  | no   |               |
| `at_risk_percent` | `integer`                  | no   |               |
| `behind_days`     | `integer`                  | no   |               |
| `behind_percent`  | `integer`                  | no   |               |
| `attention_days`  | `integer`                  | no   |               |
| `it_due_days`     | `integer`                  | no   |               |
| `calendar_weeks`  | `integer`                  | no   |               |
| `joined_status`   | `text`                     | no   |               |
| `agenda`          | `jsonb`                    | no   | `'[]'::jsonb` |
| `updated_by`      | `uuid`                     | no   |               |
| `version`         | `integer`                  | no   | `1`           |
| `updated_at`      | `timestamp with time zone` | no   | `now()`       |

Constraints and indexes:

- Primary key `onboarding_settings_pkey`: `PRIMARY KEY (tenant_id)`
- Foreign key `onboarding_settings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `onboarding_settings_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `onboarding_settings_agenda_check`: `CHECK (((jsonb_typeof(agenda) = 'array'::text) AND (jsonb_array_length(agenda) <= 12)))`
- Check `onboarding_settings_at_risk_days_check`: `CHECK (((at_risk_days >= 1) AND (at_risk_days <= 90)))`
- Check `onboarding_settings_at_risk_percent_check`: `CHECK (((at_risk_percent >= 1) AND (at_risk_percent <= 100)))`
- Check `onboarding_settings_attention_days_check`: `CHECK (((attention_days >= 1) AND (attention_days <= 90)))`
- Check `onboarding_settings_behind_days_check`: `CHECK (((behind_days >= 1) AND (behind_days <= 180)))`
- Check `onboarding_settings_behind_percent_check`: `CHECK (((behind_percent >= 1) AND (behind_percent <= 100)))`
- Check `onboarding_settings_calendar_weeks_check`: `CHECK (((calendar_weeks >= 1) AND (calendar_weeks <= 26)))`
- Check `onboarding_settings_check`: `CHECK ((at_risk_days <= behind_days))`
- Check `onboarding_settings_it_due_days_check`: `CHECK (((it_due_days >= 0) AND (it_due_days <= 90)))`
- Check `onboarding_settings_joined_status_check`: `CHECK ((joined_status = ANY (ARRAY['probation'::text, 'active'::text])))`
- Check `onboarding_settings_version_check`: `CHECK ((version >= 1))`

Row-level security policies:

- `onboarding_settings_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('onboarding.manage'::text)`
- `onboarding_settings_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('onboarding.manage'::text)`; with check `app.bound_user_all_scope('onboarding.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.onboarding_settings FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('onboarding')`
- `onboarding_settings_guard`: `BEFORE INSERT OR UPDATE ON public.onboarding_settings FOR EACH ROW EXECUTE FUNCTION app.onboarding_settings_guard()`
- `onboarding_settings_no_delete`: `BEFORE DELETE ON public.onboarding_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `onboarding_settings_no_truncate`: `BEFORE TRUNCATE ON public.onboarding_settings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.onboarding_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('onboarding')`

## Help desk

### `helpdesk_tickets`

A help desk ticket to IT, HR, Payroll or Facilities: requester, assignee, status and SLA times (IMP-117, HELP-001; BR-HELP-001 provisional).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (category, details, priority, subject, tenant_id), UPDATE (assignee_user_id, status); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                  | Type                       | Null | Default        |
| ----------------------- | -------------------------- | ---- | -------------- |
| `id`                    | `uuid`                     | no   | `uuidv7()`     |
| `tenant_id`             | `uuid`                     | no   |                |
| `ticket_number`         | `text`                     | no   |                |
| `category`              | `text`                     | no   |                |
| `priority`              | `text`                     | no   |                |
| `subject`               | `text`                     | no   |                |
| `details`               | `text`                     | no   |                |
| `requester_user_id`     | `uuid`                     | no   |                |
| `requester_employee_id` | `uuid`                     | yes  |                |
| `branch_id`             | `uuid`                     | yes  |                |
| `assignee_user_id`      | `uuid`                     | yes  |                |
| `status`                | `text`                     | no   | `'open'::text` |
| `first_response_at`     | `timestamp with time zone` | yes  |                |
| `resolved_at`           | `timestamp with time zone` | yes  |                |
| `closed_at`             | `timestamp with time zone` | yes  |                |
| `closed_from`           | `text`                     | yes  |                |
| `reopened_count`        | `integer`                  | no   | `0`            |
| `version`               | `integer`                  | no   | `1`            |
| `created_at`            | `timestamp with time zone` | no   | `now()`        |
| `updated_at`            | `timestamp with time zone` | no   | `now()`        |

Constraints and indexes:

- Primary key `helpdesk_tickets_pkey`: `PRIMARY KEY (id)`
- Unique `helpdesk_tickets_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Unique `helpdesk_tickets_tenant_id_ticket_number_key`: `UNIQUE (tenant_id, ticket_number)`
- Foreign key `helpdesk_tickets_tenant_id_assignee_user_id_fkey`: `FOREIGN KEY (tenant_id, assignee_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `helpdesk_tickets_tenant_id_branch_id_fkey`: `FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)`
- Foreign key `helpdesk_tickets_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `helpdesk_tickets_tenant_id_requester_employee_id_fkey`: `FOREIGN KEY (tenant_id, requester_employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `helpdesk_tickets_tenant_id_requester_user_id_fkey`: `FOREIGN KEY (tenant_id, requester_user_id) REFERENCES users(tenant_id, id)`
- Check `helpdesk_tickets_category_check`: `CHECK ((category = ANY (ARRAY['it'::text, 'hr'::text, 'payroll'::text, 'facilities'::text])))`
- Check `helpdesk_tickets_check`: `CHECK ((assignee_user_id IS DISTINCT FROM requester_user_id))`
- Check `helpdesk_tickets_check1`: `CHECK (((status <> ALL (ARRAY['in_progress'::text, 'waiting'::text])) OR (assignee_user_id IS NOT NULL)))`
- Check `helpdesk_tickets_check2`: `CHECK (((status <> 'resolved'::text) OR (resolved_at IS NOT NULL)))`
- Check `helpdesk_tickets_check3`: `CHECK (((status = ANY (ARRAY['resolved'::text, 'closed'::text])) OR (resolved_at IS NULL)))`
- Check `helpdesk_tickets_check4`: `CHECK (((status = 'closed'::text) = ((closed_at IS NOT NULL) AND (closed_from IS NOT NULL))))`
- Check `helpdesk_tickets_check5`: `CHECK (((closed_from IS DISTINCT FROM 'resolved'::text) OR (resolved_at IS NOT NULL)))`
- Check `helpdesk_tickets_closed_from_check`: `CHECK ((closed_from = ANY (ARRAY['open'::text, 'in_progress'::text, 'waiting'::text, 'resolved'::text])))`
- Check `helpdesk_tickets_details_check`: `CHECK (((length(btrim(details)) >= 1) AND (length(btrim(details)) <= 5000)))`
- Check `helpdesk_tickets_priority_check`: `CHECK ((priority = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text, 'urgent'::text])))`
- Check `helpdesk_tickets_reopened_count_check`: `CHECK ((reopened_count >= 0))`
- Check `helpdesk_tickets_status_check`: `CHECK ((status = ANY (ARRAY['open'::text, 'in_progress'::text, 'waiting'::text, 'resolved'::text, 'closed'::text])))`
- Check `helpdesk_tickets_subject_check`: `CHECK (((length(btrim(subject)) >= 3) AND (length(btrim(subject)) <= 150)))`
- Check `helpdesk_tickets_ticket_number_check`: `CHECK ((ticket_number ~ '^HD-[0-9]{4}-[0-9]{4,}$'::text))`
- Check `helpdesk_tickets_version_check`: `CHECK ((version >= 1))`
- Index `helpdesk_tickets_by_queue`: `btree (tenant_id, category, status)`
- Index `helpdesk_tickets_by_requester`: `btree (tenant_id, requester_user_id, created_at)`

Row-level security policies:

- `helpdesk_tickets_insert` (restrictive, INSERT, to acube_app); with check `(requester_user_id = app.current_user_id())`
- `helpdesk_tickets_select` (restrictive, SELECT, to acube_app); using `((requester_user_id = app.current_user_id()) OR app.bound_user_handles_ticket(category, branch_id))`
- `helpdesk_tickets_update` (restrictive, UPDATE, to acube_app); using `((requester_user_id = app.current_user_id()) OR app.bound_user_handles_ticket(category, branch_id))`; with check `((requester_user_id = app.current_user_id()) OR app.bound_user_handles_ticket(category, branch_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `helpdesk_tickets_guard`: `BEFORE INSERT OR UPDATE ON public.helpdesk_tickets FOR EACH ROW EXECUTE FUNCTION app.helpdesk_ticket_guard()`
- `helpdesk_tickets_log`: `AFTER INSERT OR UPDATE OF status, assignee_user_id ON public.helpdesk_tickets FOR EACH ROW EXECUTE FUNCTION app.helpdesk_ticket_log()`
- `helpdesk_tickets_no_delete`: `BEFORE DELETE ON public.helpdesk_tickets FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `helpdesk_tickets_no_truncate`: `BEFORE TRUNCATE ON public.helpdesk_tickets FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `helpdesk_tickets_number`: `BEFORE INSERT ON public.helpdesk_tickets FOR EACH ROW EXECUTE FUNCTION app.helpdesk_ticket_number()`
- `helpdesk_tickets_verify`: `BEFORE INSERT OR UPDATE ON public.helpdesk_tickets FOR EACH ROW EXECUTE FUNCTION app.helpdesk_ticket_check()`

### `helpdesk_messages`

A ticket's conversation: replies, the handlers' questions and resolution notes (IMP-117; a project addition to the design).

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (body, kind, tenant_id, ticket_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column           | Type                       | Null | Default    |
| ---------------- | -------------------------- | ---- | ---------- |
| `id`             | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`      | `uuid`                     | no   |            |
| `ticket_id`      | `uuid`                     | no   |            |
| `author_user_id` | `uuid`                     | no   |            |
| `kind`           | `text`                     | no   |            |
| `body`           | `text`                     | no   |            |
| `created_at`     | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `helpdesk_messages_pkey`: `PRIMARY KEY (id)`
- Unique `helpdesk_messages_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `helpdesk_messages_tenant_id_author_user_id_fkey`: `FOREIGN KEY (tenant_id, author_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `helpdesk_messages_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `helpdesk_messages_tenant_id_ticket_id_fkey`: `FOREIGN KEY (tenant_id, ticket_id) REFERENCES helpdesk_tickets(tenant_id, id)`
- Check `helpdesk_messages_body_check`: `CHECK (((length(btrim(body)) >= 1) AND (length(btrim(body)) <= 5000)))`
- Check `helpdesk_messages_kind_check`: `CHECK ((kind = ANY (ARRAY['reply'::text, 'question'::text, 'resolution'::text])))`
- Index `helpdesk_messages_by_ticket`: `btree (tenant_id, ticket_id, created_at)`

Row-level security policies:

- `helpdesk_messages_insert` (restrictive, INSERT, to acube_app); with check `((author_user_id = app.current_user_id()) AND (EXISTS ( SELECT 1 FROM helpdesk_tickets t WHERE ((t.tenant_id = helpdesk_messages.tenant_id) AND (t.id = helpdesk_messages.ticket_id)))))`
- `helpdesk_messages_select` (restrictive, SELECT, to acube_app); using `(EXISTS ( SELECT 1 FROM helpdesk_tickets t WHERE ((t.tenant_id = helpdesk_messages.tenant_id) AND (t.id = helpdesk_messages.ticket_id))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `helpdesk_messages_guard`: `BEFORE INSERT ON public.helpdesk_messages FOR EACH ROW EXECUTE FUNCTION app.helpdesk_message_guard()`
- `helpdesk_messages_no_delete`: `BEFORE DELETE ON public.helpdesk_messages FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `helpdesk_messages_no_truncate`: `BEFORE TRUNCATE ON public.helpdesk_messages FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `helpdesk_ticket_events`

What happened to a ticket, by whom and when: raised, taken, taken over and status changes (IMP-117); written by the database only.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column             | Type                       | Null | Default    |
| ------------------ | -------------------------- | ---- | ---------- |
| `id`               | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`        | `uuid`                     | no   |            |
| `ticket_id`        | `uuid`                     | no   |            |
| `actor_user_id`    | `uuid`                     | yes  |            |
| `kind`             | `text`                     | no   |            |
| `from_status`      | `text`                     | yes  |            |
| `to_status`        | `text`                     | yes  |            |
| `assignee_user_id` | `uuid`                     | yes  |            |
| `created_at`       | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `helpdesk_ticket_events_pkey`: `PRIMARY KEY (id)`
- Unique `helpdesk_ticket_events_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `helpdesk_ticket_events_tenant_id_actor_user_id_fkey`: `FOREIGN KEY (tenant_id, actor_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `helpdesk_ticket_events_tenant_id_assignee_user_id_fkey`: `FOREIGN KEY (tenant_id, assignee_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `helpdesk_ticket_events_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `helpdesk_ticket_events_tenant_id_ticket_id_fkey`: `FOREIGN KEY (tenant_id, ticket_id) REFERENCES helpdesk_tickets(tenant_id, id)`
- Check `helpdesk_ticket_events_check`: `CHECK (((kind = ANY (ARRAY['assigned'::text, 'taken_over'::text])) = (assignee_user_id IS NOT NULL)))`
- Check `helpdesk_ticket_events_check1`: `CHECK (((kind <> 'status'::text) OR ((from_status IS NOT NULL) AND (to_status IS NOT NULL))))`
- Check `helpdesk_ticket_events_from_status_check`: `CHECK ((from_status = ANY (ARRAY['open'::text, 'in_progress'::text, 'waiting'::text, 'resolved'::text, 'closed'::text])))`
- Check `helpdesk_ticket_events_kind_check`: `CHECK ((kind = ANY (ARRAY['raised'::text, 'assigned'::text, 'taken_over'::text, 'status'::text])))`
- Check `helpdesk_ticket_events_to_status_check`: `CHECK ((to_status = ANY (ARRAY['open'::text, 'in_progress'::text, 'waiting'::text, 'resolved'::text, 'closed'::text])))`
- Index `helpdesk_ticket_events_by_ticket`: `btree (tenant_id, ticket_id, created_at)`

Row-level security policies:

- `helpdesk_ticket_events_select` (restrictive, SELECT, to acube_app); using `(EXISTS ( SELECT 1 FROM helpdesk_tickets t WHERE ((t.tenant_id = helpdesk_ticket_events.tenant_id) AND (t.id = helpdesk_ticket_events.ticket_id))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `helpdesk_ticket_events_no_delete`: `BEFORE DELETE ON public.helpdesk_ticket_events FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `helpdesk_ticket_events_no_truncate`: `BEFORE TRUNCATE ON public.helpdesk_ticket_events FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `helpdesk_ticket_sequences`

The next help desk ticket number of each company and year (IMP-117); written by the database only.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column       | Type      | Null | Default |
| ------------ | --------- | ---- | ------- |
| `tenant_id`  | `uuid`    | no   |         |
| `year`       | `integer` | no   |         |
| `next_value` | `integer` | no   |         |

Constraints and indexes:

- Primary key `helpdesk_ticket_sequences_pkey`: `PRIMARY KEY (tenant_id, year)`
- Foreign key `helpdesk_ticket_sequences_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `helpdesk_ticket_sequences_next_value_check`: `CHECK ((next_value >= 1))`
- Check `helpdesk_ticket_sequences_year_check`: `CHECK (((year >= 2000) AND (year <= 9999)))`

Row-level security policies:

- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `helpdesk_settings`

A company's help desk settings: SLA targets per priority (calendar hours), the reopen window and the due-soon threshold (IMP-117; BR-HELP-001 provisional defaults when absent).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (due_soon_percent, high_hours, low_hours, normal_hours, reopen_days, tenant_id, urgent_hours), UPDATE (due_soon_percent, high_hours, low_hours, normal_hours, reopen_days, urgent_hours); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column             | Type                       | Null | Default |
| ------------------ | -------------------------- | ---- | ------- |
| `tenant_id`        | `uuid`                     | no   |         |
| `urgent_hours`     | `integer`                  | no   |         |
| `high_hours`       | `integer`                  | no   |         |
| `normal_hours`     | `integer`                  | no   |         |
| `low_hours`        | `integer`                  | no   |         |
| `reopen_days`      | `integer`                  | no   |         |
| `due_soon_percent` | `integer`                  | no   |         |
| `updated_by`       | `uuid`                     | no   |         |
| `version`          | `integer`                  | no   | `1`     |
| `updated_at`       | `timestamp with time zone` | no   | `now()` |

Constraints and indexes:

- Primary key `helpdesk_settings_pkey`: `PRIMARY KEY (tenant_id)`
- Foreign key `helpdesk_settings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `helpdesk_settings_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `helpdesk_settings_due_soon_percent_check`: `CHECK (((due_soon_percent >= 1) AND (due_soon_percent <= 100)))`
- Check `helpdesk_settings_high_hours_check`: `CHECK (((high_hours >= 1) AND (high_hours <= 720)))`
- Check `helpdesk_settings_low_hours_check`: `CHECK (((low_hours >= 1) AND (low_hours <= 720)))`
- Check `helpdesk_settings_normal_hours_check`: `CHECK (((normal_hours >= 1) AND (normal_hours <= 720)))`
- Check `helpdesk_settings_reopen_days_check`: `CHECK (((reopen_days >= 1) AND (reopen_days <= 90)))`
- Check `helpdesk_settings_urgent_hours_check`: `CHECK (((urgent_hours >= 1) AND (urgent_hours <= 720)))`
- Check `helpdesk_settings_version_check`: `CHECK ((version >= 1))`

Row-level security policies:

- `helpdesk_settings_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('organization.settings.manage'::text)`
- `helpdesk_settings_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('organization.settings.manage'::text)`; with check `app.bound_user_all_scope('organization.settings.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.helpdesk_settings FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('helpdesk')`
- `helpdesk_settings_guard`: `BEFORE INSERT OR UPDATE ON public.helpdesk_settings FOR EACH ROW EXECUTE FUNCTION app.helpdesk_settings_guard()`
- `helpdesk_settings_no_delete`: `BEFORE DELETE ON public.helpdesk_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `helpdesk_settings_no_truncate`: `BEFORE TRUNCATE ON public.helpdesk_settings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.helpdesk_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('helpdesk')`

## Exits

### `exit_cases`

An employee's exit: type, dates, notice, waiver, consent and status (IMP-124, HR-010; BR-EXT-001 provisional). Confidential: HR, the employee, their manager and the clearing teams.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (approval_request_id, buyout_requested, employee_id, final_lwd, id, note, notice_days, policy_lwd, reason, recovery_consent, requested_lwd, separation_type, shortfall_days, status, submitted_on, tenant_id, waived_days, waiver_reason), SELECT (accepted_at, accepted_by, approval_request_id, cancelled_at, cancelled_by, confirmed_at, confirmed_by, created_at, created_by, employee_id, final_lwd, id, manager_lwd, notice_days, policy_lwd, prior_status, requested_lwd, separation_type, status, submitted_on, tenant_id, updated_at, updated_by, version, withdrawn_at), UPDATE (cancel_reason, final_lwd, manager_lwd, separation_type, shortfall_days, status, waived_days, waiver_reason); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default             |
| --------------------- | -------------------------- | ---- | ------------------- |
| `id`                  | `uuid`                     | no   | `uuidv7()`          |
| `tenant_id`           | `uuid`                     | no   |                     |
| `employee_id`         | `uuid`                     | no   |                     |
| `separation_type`     | `text`                     | no   |                     |
| `reason`              | `text`                     | no   |                     |
| `note`                | `text`                     | yes  |                     |
| `submitted_on`        | `date`                     | no   |                     |
| `requested_lwd`       | `date`                     | no   |                     |
| `notice_days`         | `integer`                  | no   |                     |
| `policy_lwd`          | `date`                     | no   |                     |
| `manager_lwd`         | `date`                     | yes  |                     |
| `final_lwd`           | `date`                     | yes  |                     |
| `shortfall_days`      | `integer`                  | yes  |                     |
| `waived_days`         | `integer`                  | no   | `0`                 |
| `waiver_reason`       | `text`                     | yes  |                     |
| `recovery_consent`    | `boolean`                  | no   | `false`             |
| `buyout_requested`    | `boolean`                  | no   | `false`             |
| `status`              | `text`                     | no   | `'submitted'::text` |
| `approval_request_id` | `uuid`                     | yes  |                     |
| `created_by`          | `uuid`                     | no   |                     |
| `accepted_by`         | `uuid`                     | yes  |                     |
| `accepted_at`         | `timestamp with time zone` | yes  |                     |
| `confirmed_by`        | `uuid`                     | yes  |                     |
| `confirmed_at`        | `timestamp with time zone` | yes  |                     |
| `withdrawn_at`        | `timestamp with time zone` | yes  |                     |
| `prior_status`        | `text`                     | yes  |                     |
| `cancelled_by`        | `uuid`                     | yes  |                     |
| `cancelled_at`        | `timestamp with time zone` | yes  |                     |
| `cancel_reason`       | `text`                     | yes  |                     |
| `updated_by`          | `uuid`                     | no   |                     |
| `version`             | `integer`                  | no   | `1`                 |
| `created_at`          | `timestamp with time zone` | no   | `now()`             |
| `updated_at`          | `timestamp with time zone` | no   | `now()`             |

Constraints and indexes:

- Primary key `exit_cases_pkey`: `PRIMARY KEY (id)`
- Unique `exit_cases_tenant_id_approval_request_id_key`: `UNIQUE (tenant_id, approval_request_id)`
- Unique `exit_cases_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `exit_cases_tenant_id_accepted_by_fkey`: `FOREIGN KEY (tenant_id, accepted_by) REFERENCES users(tenant_id, id)`
- Foreign key `exit_cases_tenant_id_approval_request_id_fkey`: `FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests(tenant_id, id)`
- Foreign key `exit_cases_tenant_id_cancelled_by_fkey`: `FOREIGN KEY (tenant_id, cancelled_by) REFERENCES users(tenant_id, id)`
- Foreign key `exit_cases_tenant_id_confirmed_by_fkey`: `FOREIGN KEY (tenant_id, confirmed_by) REFERENCES users(tenant_id, id)`
- Foreign key `exit_cases_tenant_id_created_by_fkey`: `FOREIGN KEY (tenant_id, created_by) REFERENCES users(tenant_id, id)`
- Foreign key `exit_cases_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `exit_cases_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `exit_cases_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `exit_cases_cancel_reason_check`: `CHECK (((length(btrim(cancel_reason)) >= 1) AND (length(btrim(cancel_reason)) <= 500)))`
- Check `exit_cases_check`: `CHECK ((policy_lwd = (submitted_on + notice_days)))`
- Check `exit_cases_check1`: `CHECK (((accepted_at IS NULL) = (accepted_by IS NULL)))`
- Check `exit_cases_check10`: `CHECK (((waived_days = 0) OR (waiver_reason IS NOT NULL)))`
- Check `exit_cases_check11`: `CHECK ((waived_days <= COALESCE(shortfall_days, 0)))`
- Check `exit_cases_check2`: `CHECK (((confirmed_at IS NULL) = (confirmed_by IS NULL)))`
- Check `exit_cases_check3`: `CHECK (((status <> 'accepted'::text) OR (accepted_at IS NOT NULL)))`
- Check `exit_cases_check4`: `CHECK (((status <> ALL (ARRAY['confirmed'::text, 'clearing'::text, 'settling'::text, 'settled'::text, 'closed'::text])) OR ((final_lwd IS NOT NULL) AND (confirmed_at IS NOT NULL) AND (shortfall_days IS NOT NULL))))`
- Check `exit_cases_check5`: `CHECK (((status = ANY (ARRAY['confirmed'::text, 'clearing'::text, 'settling'::text, 'settled'::text, 'closed'::text, 'cancelled'::text])) OR ((final_lwd IS NULL) AND (confirmed_at IS NULL) AND (shortfall_days IS NULL))))`
- Check `exit_cases_check6`: `CHECK (((cancelled_at IS NULL) = (cancelled_by IS NULL)))`
- Check `exit_cases_check7`: `CHECK (((status = 'cancelled'::text) = (cancelled_at IS NOT NULL)))`
- Check `exit_cases_check8`: `CHECK (((status <> 'cancelled'::text) OR (cancel_reason IS NOT NULL)))`
- Check `exit_cases_check9`: `CHECK (((status = 'withdrawn'::text) = (withdrawn_at IS NOT NULL)))`
- Check `exit_cases_note_check`: `CHECK (((length(btrim(note)) >= 1) AND (length(btrim(note)) <= 2000)))`
- Check `exit_cases_notice_days_check`: `CHECK (((notice_days >= 0) AND (notice_days <= 365)))`
- Check `exit_cases_prior_status_check`: `CHECK ((prior_status = ANY (ARRAY['probation'::text, 'active'::text])))`
- Check `exit_cases_reason_check`: `CHECK (((length(btrim(reason)) >= 1) AND (length(btrim(reason)) <= 200)))`
- Check `exit_cases_separation_type_check`: `CHECK ((separation_type = ANY (ARRAY['resignation'::text, 'termination'::text, 'retirement'::text, 'end_of_contract'::text, 'absconding'::text, 'medical'::text, 'death'::text])))`
- Check `exit_cases_shortfall_days_check`: `CHECK ((shortfall_days >= 0))`
- Check `exit_cases_status_check`: `CHECK ((status = ANY (ARRAY['submitted'::text, 'accepted'::text, 'confirmed'::text, 'clearing'::text, 'settling'::text, 'settled'::text, 'closed'::text, 'withdrawn'::text, 'cancelled'::text])))`
- Check `exit_cases_version_check`: `CHECK ((version >= 1))`
- Check `exit_cases_waived_days_check`: `CHECK ((waived_days >= 0))`
- Check `exit_cases_waiver_reason_check`: `CHECK (((length(btrim(waiver_reason)) >= 1) AND (length(btrim(waiver_reason)) <= 500)))`
- Index `exit_cases_by_status`: `btree (tenant_id, status)`
- Index `exit_cases_one_open`: `btree (tenant_id, employee_id) WHERE (status <> ALL (ARRAY['withdrawn'::text, 'cancelled'::text]))`

Row-level security policies:

- `exit_cases_insert` (restrictive, INSERT, to acube_app); with check `(app.bound_user_covers_employee('exits.manage'::text, employee_id) OR (app.bound_user_is_employee(employee_id) AND (status = 'submitted'::text)))`
- `exit_cases_select` (restrictive, SELECT, to acube_app); using `(app.bound_user_covers_employee('exits.manage'::text, employee_id) OR app.bound_user_is_employee(employee_id) OR app.bound_user_manages_employee(employee_id) OR app.bound_user_approves(approval_request_id) OR ((confirmed_at IS NOT NULL) AND (app.bound_user_covers_employee('exits.clear.it'::text, employee_id) OR app.bound_user_covers_employee('exits.clear.finance'::text, employee_id) OR app.bound_user_all_scope('payroll.runs.view'::text) OR app.bound_user_all_scope('payroll.runs.manage'::text) OR app.bound_user_all_scope('payroll.runs.approve'::text))))`
- `exit_cases_update` (restrictive, UPDATE, to acube_app); using `(app.bound_user_covers_employee('exits.manage'::text, employee_id) OR app.bound_user_is_employee(employee_id) OR app.bound_user_approves(approval_request_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `exit_cases_employee_status`: `AFTER INSERT OR UPDATE OF status, final_lwd ON public.exit_cases FOR EACH ROW EXECUTE FUNCTION app.exit_case_employee_status()`
- `exit_cases_guard`: `BEFORE INSERT OR UPDATE ON public.exit_cases FOR EACH ROW EXECUTE FUNCTION app.exit_case_guard()`
- `exit_cases_no_delete`: `BEFORE DELETE ON public.exit_cases FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `exit_cases_no_truncate`: `BEFORE TRUNCATE ON public.exit_cases FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `exit_cases_verify`: `BEFORE INSERT OR UPDATE ON public.exit_cases FOR EACH ROW EXECUTE FUNCTION app.exit_case_check()`

### `exit_clearance_items`

A team's exit clearance (IT, finance, manager, HR): pending, cleared or flagged with a note (IMP-124). Never holds the settlement.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (case_id, team, tenant_id), UPDATE (note, state); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column       | Type                       | Null | Default           |
| ------------ | -------------------------- | ---- | ----------------- |
| `id`         | `uuid`                     | no   | `uuidv7()`        |
| `tenant_id`  | `uuid`                     | no   |                   |
| `case_id`    | `uuid`                     | no   |                   |
| `team`       | `text`                     | no   |                   |
| `state`      | `text`                     | no   | `'pending'::text` |
| `note`       | `text`                     | yes  |                   |
| `updated_by` | `uuid`                     | yes  |                   |
| `updated_at` | `timestamp with time zone` | no   | `now()`           |

Constraints and indexes:

- Primary key `exit_clearance_items_pkey`: `PRIMARY KEY (id)`
- Unique `exit_clearance_items_tenant_id_case_id_team_key`: `UNIQUE (tenant_id, case_id, team)`
- Unique `exit_clearance_items_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `exit_clearance_items_tenant_id_case_id_fkey`: `FOREIGN KEY (tenant_id, case_id) REFERENCES exit_cases(tenant_id, id)`
- Foreign key `exit_clearance_items_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `exit_clearance_items_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `exit_clearance_items_check`: `CHECK (((state <> 'flagged'::text) OR (note IS NOT NULL)))`
- Check `exit_clearance_items_note_check`: `CHECK (((length(btrim(note)) >= 1) AND (length(btrim(note)) <= 500)))`
- Check `exit_clearance_items_state_check`: `CHECK ((state = ANY (ARRAY['pending'::text, 'cleared'::text, 'flagged'::text])))`
- Check `exit_clearance_items_team_check`: `CHECK ((team = ANY (ARRAY['it'::text, 'finance'::text, 'manager'::text, 'hr'::text])))`

Row-level security policies:

- `exit_clearance_items_insert` (restrictive, INSERT, to acube_app); with check `(EXISTS ( SELECT 1 FROM exit_cases c WHERE ((c.tenant_id = exit_clearance_items.tenant_id) AND (c.id = exit_clearance_items.case_id) AND app.bound_user_covers_employee('exits.manage'::text, c.employee_id))))`
- `exit_clearance_items_select` (restrictive, SELECT, to acube_app); using `(EXISTS ( SELECT 1 FROM exit_cases c WHERE ((c.tenant_id = exit_clearance_items.tenant_id) AND (c.id = exit_clearance_items.case_id) AND ((exit_clearance_items.team = 'manager'::text) OR app.bound_user_is_employee(c.employee_id) OR app.bound_user_covers_employee('exits.manage'::text, c.employee_id) OR app.bound_user_covers_employee('exits.clear.it'::text, c.employee_id) OR app.bound_user_covers_employee('exits.clear.finance'::text, c.employee_id)))))`
- `exit_clearance_items_update` (restrictive, UPDATE, to acube_app); using `(EXISTS ( SELECT 1 FROM exit_cases c WHERE ((c.tenant_id = exit_clearance_items.tenant_id) AND (c.id = exit_clearance_items.case_id) AND (exit_clearance_items.team = ANY (app.bound_user_exit_teams(c.employee_id))))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `exit_clearance_items_guard`: `BEFORE INSERT OR UPDATE ON public.exit_clearance_items FOR EACH ROW EXECUTE FUNCTION app.exit_clearance_guard()`
- `exit_clearance_items_no_delete`: `BEFORE DELETE ON public.exit_clearance_items FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `exit_clearance_items_no_truncate`: `BEFORE TRUNCATE ON public.exit_clearance_items FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `exit_clearance_items_progress`: `AFTER UPDATE ON public.exit_clearance_items FOR EACH ROW EXECUTE FUNCTION app.exit_clearance_progress()`

### `exit_interviews`

The exit interview: date, notes (sensitive) and fit to rehire, for exit managers only (IMP-124).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (case_id, interview_on, notes, rehire, tenant_id), UPDATE (interview_on, notes, rehire); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column         | Type                       | Null | Default    |
| -------------- | -------------------------- | ---- | ---------- |
| `id`           | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`    | `uuid`                     | no   |            |
| `case_id`      | `uuid`                     | no   |            |
| `interview_on` | `date`                     | yes  |            |
| `notes`        | `text`                     | yes  |            |
| `rehire`       | `text`                     | yes  |            |
| `updated_by`   | `uuid`                     | no   |            |
| `version`      | `integer`                  | no   | `1`        |
| `created_at`   | `timestamp with time zone` | no   | `now()`    |
| `updated_at`   | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Primary key `exit_interviews_pkey`: `PRIMARY KEY (id)`
- Unique `exit_interviews_tenant_id_case_id_key`: `UNIQUE (tenant_id, case_id)`
- Unique `exit_interviews_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `exit_interviews_tenant_id_case_id_fkey`: `FOREIGN KEY (tenant_id, case_id) REFERENCES exit_cases(tenant_id, id)`
- Foreign key `exit_interviews_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `exit_interviews_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `exit_interviews_notes_check`: `CHECK (((length(btrim(notes)) >= 1) AND (length(btrim(notes)) <= 4000)))`
- Check `exit_interviews_rehire_check`: `CHECK ((rehire = ANY (ARRAY['yes'::text, 'no'::text, 'review'::text])))`
- Check `exit_interviews_version_check`: `CHECK ((version >= 1))`

Row-level security policies:

- `exit_interviews_insert` (restrictive, INSERT, to acube_app); with check `(EXISTS ( SELECT 1 FROM exit_cases c WHERE ((c.tenant_id = exit_interviews.tenant_id) AND (c.id = exit_interviews.case_id) AND app.bound_user_covers_employee('exits.manage'::text, c.employee_id) AND (NOT app.bound_user_is_employee(c.employee_id)))))`
- `exit_interviews_select` (restrictive, SELECT, to acube_app); using `(EXISTS ( SELECT 1 FROM exit_cases c WHERE ((c.tenant_id = exit_interviews.tenant_id) AND (c.id = exit_interviews.case_id) AND app.bound_user_covers_employee('exits.manage'::text, c.employee_id) AND (NOT app.bound_user_is_employee(c.employee_id)))))`
- `exit_interviews_update` (restrictive, UPDATE, to acube_app); using `(EXISTS ( SELECT 1 FROM exit_cases c WHERE ((c.tenant_id = exit_interviews.tenant_id) AND (c.id = exit_interviews.case_id) AND app.bound_user_covers_employee('exits.manage'::text, c.employee_id) AND (NOT app.bound_user_is_employee(c.employee_id)))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `exit_interviews_guard`: `BEFORE INSERT OR UPDATE ON public.exit_interviews FOR EACH ROW EXECUTE FUNCTION app.exit_interview_guard()`
- `exit_interviews_no_delete`: `BEFORE DELETE ON public.exit_interviews FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `exit_interviews_no_truncate`: `BEFORE TRUNCATE ON public.exit_interviews FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `exit_settings`

A company's exit settings: notice per tier and the types a shortfall counts on (IMP-124; BR-EXT-001 provisional defaults, held by the API, when absent).

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (notice_days_confirmed, notice_days_probation, notice_recovery_types, tenant_id), UPDATE (notice_days_confirmed, notice_days_probation, notice_recovery_types); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                  | Type                       | Null | Default        |
| ----------------------- | -------------------------- | ---- | -------------- |
| `tenant_id`             | `uuid`                     | no   |                |
| `notice_days_probation` | `integer`                  | no   |                |
| `notice_days_confirmed` | `integer`                  | no   |                |
| `notice_recovery_types` | `text[]`                   | no   | `'{}'::text[]` |
| `updated_by`            | `uuid`                     | no   |                |
| `version`               | `integer`                  | no   | `1`            |
| `updated_at`            | `timestamp with time zone` | no   | `now()`        |

Constraints and indexes:

- Primary key `exit_settings_pkey`: `PRIMARY KEY (tenant_id)`
- Foreign key `exit_settings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `exit_settings_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `exit_settings_notice_days_confirmed_check`: `CHECK (((notice_days_confirmed >= 0) AND (notice_days_confirmed <= 365)))`
- Check `exit_settings_notice_days_probation_check`: `CHECK (((notice_days_probation >= 0) AND (notice_days_probation <= 365)))`
- Check `exit_settings_notice_recovery_types_check`: `CHECK (((notice_recovery_types <@ ARRAY['resignation'::text, 'termination'::text, 'retirement'::text, 'end_of_contract'::text, 'absconding'::text, 'medical'::text, 'death'::text]) AND (array_position(notice_recovery_types, NULL::text) IS NULL)))`
- Check `exit_settings_version_check`: `CHECK ((version >= 1))`

Row-level security policies:

- `exit_settings_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('exits.manage'::text)`
- `exit_settings_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('exits.manage'::text)`; with check `app.bound_user_all_scope('exits.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.exit_settings FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('exits')`
- `exit_settings_guard`: `BEFORE INSERT OR UPDATE ON public.exit_settings FOR EACH ROW EXECUTE FUNCTION app.exit_settings_guard()`
- `exit_settings_no_delete`: `BEFORE DELETE ON public.exit_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `exit_settings_no_truncate`: `BEFORE TRUNCATE ON public.exit_settings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.exit_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('exits')`

### `settlements`

A settlement run's statement (IMP-125, HR-011): totals, the notice shortfall, the set-off cap, the due dates and the monthly run that already paid the final month; replaced on each compute.

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` DELETE, SELECT; `acube_app` INSERT (cap, cap_base, deductions, earned_leave_days, earned_leave_entered, exit_case_id, fixed_gross, gratuity_due, gratuity_review, gratuity_review_reason, gross, last_working_day, letters_due, month_paid_run, net, notice_pay_days, notice_pay_in_lieu_days, receivable, run_id, settlement_due, shortfall_days, shortfall_value, tenant_id); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                    | Type                       | Null | Default                 |
| ------------------------- | -------------------------- | ---- | ----------------------- |
| `tenant_id`               | `uuid`                     | no   |                         |
| `run_id`                  | `uuid`                     | no   |                         |
| `exit_case_id`            | `uuid`                     | no   |                         |
| `employee_id`             | `uuid`                     | no   |                         |
| `last_working_day`        | `date`                     | no   |                         |
| `fixed_gross`             | `numeric(12,2)`            | no   |                         |
| `gross`                   | `numeric(12,2)`            | no   |                         |
| `deductions`              | `numeric(12,2)`            | no   |                         |
| `net`                     | `numeric(12,2)`            | no   |                         |
| `receivable`              | `numeric(12,2)`            | no   |                         |
| `shortfall_days`          | `integer`                  | no   |                         |
| `shortfall_value`         | `numeric(12,2)`            | no   |                         |
| `notice_pay_days`         | `integer`                  | no   |                         |
| `notice_pay_in_lieu_days` | `integer`                  | yes  |                         |
| `earned_leave_days`       | `numeric(6,2)`             | no   |                         |
| `earned_leave_entered`    | `numeric(6,2)`             | yes  |                         |
| `cap_base`                | `numeric(12,2)`            | no   |                         |
| `cap`                     | `numeric(12,2)`            | no   |                         |
| `settlement_due`          | `date`                     | no   |                         |
| `gratuity_due`            | `date`                     | no   |                         |
| `letters_due`             | `date`                     | no   |                         |
| `gratuity_review`         | `boolean`                  | no   |                         |
| `gratuity_review_reason`  | `text`                     | yes  |                         |
| `month_paid_run`          | `uuid`                     | yes  |                         |
| `created_by`              | `uuid`                     | yes  | `app.current_user_id()` |
| `created_at`              | `timestamp with time zone` | no   | `now()`                 |

Constraints and indexes:

- Primary key `settlements_pkey`: `PRIMARY KEY (tenant_id, run_id)`
- Unique `settlements_tenant_id_exit_case_id_key`: `UNIQUE (tenant_id, exit_case_id)`
- Foreign key `settlements_tenant_id_employee_id_fkey`: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key `settlements_tenant_id_exit_case_id_fkey`: `FOREIGN KEY (tenant_id, exit_case_id) REFERENCES exit_cases(tenant_id, id)`
- Foreign key `settlements_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `settlements_tenant_id_month_paid_run_fkey`: `FOREIGN KEY (tenant_id, month_paid_run) REFERENCES payroll_runs(tenant_id, id)`
- Foreign key `settlements_tenant_id_run_id_fkey`: `FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs(tenant_id, id)`
- Check `settlements_cap_base_check`: `CHECK ((cap_base >= (0)::numeric))`
- Check `settlements_cap_check`: `CHECK ((cap >= (0)::numeric))`
- Check `settlements_check`: `CHECK ((net = GREATEST((gross - deductions), (0)::numeric)))`
- Check `settlements_check1`: `CHECK ((receivable >= GREATEST((deductions - gross), (0)::numeric)))`
- Check `settlements_deductions_check`: `CHECK ((deductions >= (0)::numeric))`
- Check `settlements_earned_leave_days_check`: `CHECK ((earned_leave_days >= (0)::numeric))`
- Check `settlements_earned_leave_entered_check`: `CHECK ((earned_leave_entered >= (0)::numeric))`
- Check `settlements_fixed_gross_check`: `CHECK ((fixed_gross >= (0)::numeric))`
- Check `settlements_gratuity_review_reason_check`: `CHECK ((length(gratuity_review_reason) <= 300))`
- Check `settlements_gross_check`: `CHECK ((gross >= (0)::numeric))`
- Check `settlements_net_check`: `CHECK ((net >= (0)::numeric))`
- Check `settlements_notice_pay_days_check`: `CHECK ((notice_pay_days >= 0))`
- Check `settlements_notice_pay_in_lieu_days_check`: `CHECK (((notice_pay_in_lieu_days >= 0) AND (notice_pay_in_lieu_days <= 365)))`
- Check `settlements_receivable_check`: `CHECK ((receivable >= (0)::numeric))`
- Check `settlements_shortfall_days_check`: `CHECK ((shortfall_days >= 0))`
- Check `settlements_shortfall_value_check`: `CHECK ((shortfall_value >= (0)::numeric))`

Row-level security policies:

- `settlements_delete` (restrictive, DELETE, to acube_app); using `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `settlements_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `settlements_select` (restrictive, SELECT, to acube_app); using `app.bound_user_reads_settlement(run_id, employee_id)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `settlements_guard`: `BEFORE INSERT OR DELETE OR UPDATE ON public.settlements FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard()`
- `settlements_no_truncate`: `BEFORE TRUNCATE ON public.settlements FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `settlements_no_update`: `BEFORE UPDATE ON public.settlements FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `settlements_verify`: `BEFORE INSERT ON public.settlements FOR EACH ROW EXECUTE FUNCTION app.settlement_row()`

### `settlement_lines`

A settlement statement's lines, each with how it was worked out (IMP-125).

- **Row-level security:** yes
- **Data class:** Sensitive
- **Grants:** `acube_app` INSERT (basis, code, kind, label, position, run_id, tenant_id, value, wage); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column      | Type            | Null | Default |
| ----------- | --------------- | ---- | ------- |
| `tenant_id` | `uuid`          | no   |         |
| `run_id`    | `uuid`          | no   |         |
| `position`  | `integer`       | no   |         |
| `code`      | `text`          | no   |         |
| `label`     | `text`          | no   |         |
| `kind`      | `text`          | no   |         |
| `value`     | `numeric(12,2)` | no   |         |
| `wage`      | `boolean`       | no   |         |
| `basis`     | `text`          | no   |         |

Constraints and indexes:

- Primary key `settlement_lines_pkey`: `PRIMARY KEY (tenant_id, run_id, "position")`
- Foreign key `settlement_lines_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `settlement_lines_tenant_id_run_id_fkey`: `FOREIGN KEY (tenant_id, run_id) REFERENCES settlements(tenant_id, run_id) ON DELETE CASCADE`
- Check `settlement_lines_basis_check`: `CHECK ((length(basis) <= 500))`
- Check `settlement_lines_code_check`: `CHECK ((code ~ '^[A-Z][A-Z0-9_]{1,29}$'::text))`
- Check `settlement_lines_kind_check`: `CHECK ((kind = ANY (ARRAY['earning'::text, 'deduction'::text, 'recovery'::text, 'info'::text])))`
- Check `settlement_lines_label_check`: `CHECK (((length(btrim(label)) >= 1) AND (length(btrim(label)) <= 120)))`
- Check `settlement_lines_position_check`: `CHECK (("position" >= 1))`
- Check `settlement_lines_value_check`: `CHECK ((value >= (0)::numeric))`

Row-level security policies:

- `settlement_lines_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('payroll.runs.manage'::text)`
- `settlement_lines_select` (restrictive, SELECT, to acube_app); using `(EXISTS ( SELECT 1 FROM settlements s WHERE ((s.tenant_id = settlement_lines.tenant_id) AND (s.run_id = settlement_lines.run_id))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `settlement_lines_guard`: `BEFORE INSERT OR DELETE OR UPDATE ON public.settlement_lines FOR EACH ROW EXECUTE FUNCTION app.payroll_run_guard()`
- `settlement_lines_no_truncate`: `BEFORE TRUNCATE ON public.settlement_lines FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `settlement_lines_no_update`: `BEFORE UPDATE ON public.settlement_lines FOR EACH ROW EXECUTE FUNCTION app.reject_change()`

## Notifications and audit

### `notifications`

Notification intent and in-app inbox. Content must not include salary, bank or identity numbers.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_app` UPDATE (read_at); `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column              | Type                       | Null | Default          | Description                                                                                             |
| ------------------- | -------------------------- | ---- | ---------------- | ------------------------------------------------------------------------------------------------------- |
| `id`                | `uuid`                     | no   | `uuidv7()`       |                                                                                                         |
| `tenant_id`         | `uuid`                     | no   |                  |                                                                                                         |
| `recipient_user_id` | `uuid`                     | no   |                  |                                                                                                         |
| `notification_type` | `text`                     | no   |                  |                                                                                                         |
| `title`             | `text`                     | no   |                  |                                                                                                         |
| `body`              | `text`                     | yes  |                  |                                                                                                         |
| `link_path`         | `text`                     | yes  |                  |                                                                                                         |
| `dedupe_key`        | `text`                     | yes  |                  |                                                                                                         |
| `created_at`        | `timestamp with time zone` | no   | `now()`          |                                                                                                         |
| `read_at`           | `timestamp with time zone` | yes  |                  |                                                                                                         |
| `category`          | `text`                     | no   | `'system'::text` | approvals, payroll, system, announcements or helpdesk (IMP-135); the security notifications are system. |

Constraints and indexes:

- Primary key `notifications_pkey`: `PRIMARY KEY (id)`
- Unique `notifications_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `notifications_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `notifications_tenant_id_recipient_user_id_fkey`: `FOREIGN KEY (tenant_id, recipient_user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check `notifications_body_check`: `CHECK ((length(body) <= 2000))`
- Check `notifications_category_check`: `CHECK ((category = ANY (ARRAY['approvals'::text, 'payroll'::text, 'system'::text, 'announcements'::text, 'helpdesk'::text])))`
- Check `notifications_dedupe_key_check`: `CHECK ((length(dedupe_key) <= 200))`
- Check `notifications_link_path_check`: `CHECK (((link_path ~~ '/%'::text) AND (length(link_path) <= 500)))`
- Check `notifications_notification_type_check`: `CHECK ((notification_type ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'::text))`
- Check `notifications_title_check`: `CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 200)))`
- Index `notifications_category_idx`: `btree (tenant_id, recipient_user_id, category, created_at DESC)`
- Index `notifications_dedupe_key`: `btree (tenant_id, recipient_user_id, dedupe_key) WHERE (dedupe_key IS NOT NULL)`
- Index `notifications_inbox_idx`: `btree (tenant_id, recipient_user_id, created_at DESC)`
- Index `notifications_unread_idx`: `btree (tenant_id, recipient_user_id) WHERE (read_at IS NULL)`

Row-level security policies:

- `notification_recipient_select` (restrictive, SELECT, to acube_app); using `(recipient_user_id = ( SELECT app.current_user_id() AS current_user_id))`
- `notification_recipient_update` (restrictive, UPDATE, to acube_app); using `(recipient_user_id = ( SELECT app.current_user_id() AS current_user_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

### `notification_deliveries`

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default          |
| --------------------- | -------------------------- | ---- | ---------------- |
| `id`                  | `uuid`                     | no   | `uuidv7()`       |
| `tenant_id`           | `uuid`                     | no   |                  |
| `notification_id`     | `uuid`                     | no   |                  |
| `channel`             | `text`                     | no   |                  |
| `status`              | `text`                     | no   | `'queued'::text` |
| `provider`            | `text`                     | yes  |                  |
| `provider_message_id` | `text`                     | yes  |                  |
| `attempt_count`       | `integer`                  | no   | `0`              |
| `last_error`          | `text`                     | yes  |                  |
| `created_at`          | `timestamp with time zone` | no   | `now()`          |
| `updated_at`          | `timestamp with time zone` | no   | `now()`          |

Constraints and indexes:

- Primary key `notification_deliveries_pkey`: `PRIMARY KEY (id)`
- Unique `notification_deliveries_notification_id_channel_key`: `UNIQUE (notification_id, channel)`
- Unique `notification_deliveries_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `notification_deliveries_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `notification_deliveries_tenant_id_notification_id_fkey`: `FOREIGN KEY (tenant_id, notification_id) REFERENCES notifications(tenant_id, id) ON DELETE CASCADE`
- Check `notification_deliveries_attempt_count_check`: `CHECK ((attempt_count >= 0))`
- Check `notification_deliveries_channel_check`: `CHECK ((channel = 'email'::text))`
- Check `notification_deliveries_last_error_check`: `CHECK ((length(last_error) <= 1000))`
- Check `notification_deliveries_provider_check`: `CHECK ((provider = ANY (ARRAY['ses'::text, 'resend'::text, 'fake'::text])))`
- Check `notification_deliveries_provider_message_id_check`: `CHECK ((length(provider_message_id) <= 255))`
- Check `notification_deliveries_status_check`: `CHECK ((status = ANY (ARRAY['queued'::text, 'accepted'::text, 'delivered'::text, 'bounced'::text, 'failed'::text, 'suppressed'::text])))`
- Index `notification_deliveries_provider_msg_idx`: `btree (provider, provider_message_id) WHERE (provider_message_id IS NOT NULL)`

Row-level security policies:

- `delivery_recipient_select` (restrictive, SELECT, to acube_app); using `(EXISTS ( SELECT 1 FROM notifications n WHERE ((n.tenant_id = notification_deliveries.tenant_id) AND (n.id = notification_deliveries.notification_id) AND (n.recipient_user_id = ( SELECT app.current_user_id() AS current_user_id)))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `notification_deliveries_updated_at`: `BEFORE UPDATE ON public.notification_deliveries FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `notification_preferences`

A person's email choice per notification category (IMP-135). In-app notifications are always on; mandatory emails ignore it. Email is on without a row.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (category, email_enabled, tenant_id, user_id), UPDATE (email_enabled); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column          | Type                       | Null | Default |
| --------------- | -------------------------- | ---- | ------- |
| `tenant_id`     | `uuid`                     | no   |         |
| `user_id`       | `uuid`                     | no   |         |
| `category`      | `text`                     | no   |         |
| `email_enabled` | `boolean`                  | no   |         |
| `updated_at`    | `timestamp with time zone` | no   | `now()` |

Constraints and indexes:

- Primary key `notification_preferences_pkey`: `PRIMARY KEY (tenant_id, user_id, category)`
- Foreign key `notification_preferences_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `notification_preferences_tenant_id_user_id_fkey`: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check `notification_preferences_category_check`: `CHECK ((category = ANY (ARRAY['approvals'::text, 'payroll'::text, 'system'::text, 'announcements'::text, 'helpdesk'::text])))`

Row-level security policies:

- `notification_preferences_own` (restrictive, ALL, to acube_app); using `(user_id = ( SELECT app.current_user_id() AS current_user_id))`; with check `(user_id = ( SELECT app.current_user_id() AS current_user_id))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `notification_preferences_updated_at`: `BEFORE UPDATE ON public.notification_preferences FOR EACH ROW EXECUTE FUNCTION app.set_updated_at()`

### `notification_settings`

A company's email switch per notification category (IMP-135). Off stops that category's emails for everyone, except mandatory ones. Every switch is on without a row.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (announcements_email, approvals_email, helpdesk_email, payroll_email, system_email, tenant_id), UPDATE (announcements_email, approvals_email, helpdesk_email, payroll_email, system_email); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column                | Type                       | Null | Default |
| --------------------- | -------------------------- | ---- | ------- |
| `tenant_id`           | `uuid`                     | no   |         |
| `approvals_email`     | `boolean`                  | no   | `true`  |
| `payroll_email`       | `boolean`                  | no   | `true`  |
| `system_email`        | `boolean`                  | no   | `true`  |
| `announcements_email` | `boolean`                  | no   | `true`  |
| `helpdesk_email`      | `boolean`                  | no   | `true`  |
| `updated_by`          | `uuid`                     | no   |         |
| `version`             | `integer`                  | no   | `1`     |
| `updated_at`          | `timestamp with time zone` | no   | `now()` |

Constraints and indexes:

- Primary key `notification_settings_pkey`: `PRIMARY KEY (tenant_id)`
- Foreign key `notification_settings_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `notification_settings_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `notification_settings_version_check`: `CHECK ((version >= 1))`

Row-level security policies:

- `notification_settings_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('organization.settings.manage'::text)`
- `notification_settings_select` (restrictive, SELECT, to acube_app); using `app.bound_user_all_scope('organization.settings.manage'::text)`
- `notification_settings_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('organization.settings.manage'::text)`; with check `app.bound_user_all_scope('organization.settings.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_policy_setting_lock`: `BEFORE INSERT OR DELETE OR UPDATE ON public.notification_settings FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('notifications')`
- `notification_settings_guard`: `BEFORE INSERT OR UPDATE ON public.notification_settings FOR EACH ROW EXECUTE FUNCTION app.notification_settings_guard()`
- `notification_settings_no_delete`: `BEFORE DELETE ON public.notification_settings FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `notification_settings_no_truncate`: `BEFORE TRUNCATE ON public.notification_settings FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`
- `zz_policy_setting_version`: `AFTER INSERT OR DELETE OR UPDATE ON public.notification_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('notifications')`

### `notification_templates`

A company's email template for a notification type (IMP-135): the subject and intro over a fixed body, and whether it is sent. Placeholders {first_name}, {company} and {link} only; a mandatory email cannot be turned off. The catalogue defaults apply without a row.

- **Row-level security:** yes
- **Data class:** Internal
- **Grants:** `acube_app` INSERT (enabled, intro, notification_type, subject, tenant_id), UPDATE (enabled, intro, subject); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column              | Type                       | Null | Default |
| ------------------- | -------------------------- | ---- | ------- |
| `tenant_id`         | `uuid`                     | no   |         |
| `notification_type` | `text`                     | no   |         |
| `subject`           | `text`                     | no   |         |
| `intro`             | `text`                     | no   |         |
| `enabled`           | `boolean`                  | no   | `true`  |
| `updated_by`        | `uuid`                     | no   |         |
| `version`           | `integer`                  | no   | `1`     |
| `updated_at`        | `timestamp with time zone` | no   | `now()` |

Constraints and indexes:

- Primary key `notification_templates_pkey`: `PRIMARY KEY (tenant_id, notification_type)`
- Foreign key `notification_templates_notification_type_fkey`: `FOREIGN KEY (notification_type) REFERENCES app.notification_types(notification_type)`
- Foreign key `notification_templates_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key `notification_templates_tenant_id_updated_by_fkey`: `FOREIGN KEY (tenant_id, updated_by) REFERENCES users(tenant_id, id)`
- Check `notification_templates_intro_check`: `CHECK ((((length(btrim(intro)) >= 1) AND (length(btrim(intro)) <= 1000)) AND (regexp_replace(intro, '\{(first_name\|company\|link)\}'::text, ''::text, 'g'::text) !~ '[{}\r\t]'::text)))`
- Check `notification_templates_subject_check`: `CHECK ((((length(btrim(subject)) >= 1) AND (length(btrim(subject)) <= 150)) AND (regexp_replace(subject, '\{(first_name\|company\|link)\}'::text, ''::text, 'g'::text) !~ '[{}\r\n\t]'::text)))`
- Check `notification_templates_version_check`: `CHECK ((version >= 1))`

Row-level security policies:

- `notification_templates_insert` (restrictive, INSERT, to acube_app); with check `app.bound_user_all_scope('organization.settings.manage'::text)`
- `notification_templates_select` (restrictive, SELECT, to acube_app); using `app.bound_user_all_scope('organization.settings.manage'::text)`
- `notification_templates_update` (restrictive, UPDATE, to acube_app); using `app.bound_user_all_scope('organization.settings.manage'::text)`; with check `app.bound_user_all_scope('organization.settings.manage'::text)`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `notification_template_guard`: `BEFORE INSERT OR UPDATE ON public.notification_templates FOR EACH ROW EXECUTE FUNCTION app.notification_template_guard()`
- `notification_templates_no_delete`: `BEFORE DELETE ON public.notification_templates FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `notification_templates_no_truncate`: `BEFORE TRUNCATE ON public.notification_templates FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

### `audit_events`

Append-only tenant audit log. Written in the same transaction as the action. No secrets or sensitive values in details.

- **Row-level security:** yes
- **Data class:** Personal
- **Grants:** `acube_app` INSERT (action, actor_type, actor_user_id, details, entity_id, entity_type, request_id, tenant_id); `acube_app` SELECT; `acube_owner` DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE

| Column          | Type                       | Null | Default       |
| --------------- | -------------------------- | ---- | ------------- |
| `id`            | `uuid`                     | no   | `uuidv7()`    |
| `tenant_id`     | `uuid`                     | no   |               |
| `occurred_at`   | `timestamp with time zone` | no   | `now()`       |
| `actor_type`    | `text`                     | no   |               |
| `actor_user_id` | `uuid`                     | yes  |               |
| `action`        | `text`                     | no   |               |
| `entity_type`   | `text`                     | no   |               |
| `entity_id`     | `uuid`                     | yes  |               |
| `request_id`    | `text`                     | yes  |               |
| `ip`            | `inet`                     | yes  |               |
| `details`       | `jsonb`                    | no   | `'{}'::jsonb` |

Constraints and indexes:

- Primary key `audit_events_pkey`: `PRIMARY KEY (id)`
- Unique `audit_events_tenant_id_id_key`: `UNIQUE (tenant_id, id)`
- Foreign key `audit_events_tenant_id_actor_user_id_fkey`: `FOREIGN KEY (tenant_id, actor_user_id) REFERENCES users(tenant_id, id)`
- Foreign key `audit_events_tenant_id_fkey`: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check `audit_events_action_check`: `CHECK ((action ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'::text))`
- Check `audit_events_actor_type_check`: `CHECK ((actor_type = ANY (ARRAY['user'::text, 'system'::text, 'platform'::text, 'unauthenticated'::text])))`
- Check `audit_events_check`: `CHECK (((actor_type = 'user'::text) = (actor_user_id IS NOT NULL)))`
- Check `audit_events_entity_type_check`: `CHECK ((entity_type ~ '^[a-z][a-z_]{1,49}$'::text))`
- Check `audit_events_request_id_check`: `CHECK ((length(request_id) <= 100))`
- Check `audit_events_request_id_opaque`: `CHECK ((request_id ~ '^[A-Za-z0-9_-]{1,100}$'::text))`
- Check `audit_events_unauthenticated_actions`: `CHECK (((actor_type = 'unauthenticated'::text) = (action = ANY (ARRAY['auth.sign_in_failed'::text, 'auth.two_step_failed'::text, 'auth.oidc_sign_in_failed'::text, 'auth.password_reset_requested'::text, 'auth.sign_in_refused_exited'::text]))))`
- Index `audit_events_actor_idx`: `btree (tenant_id, actor_user_id, occurred_at DESC) WHERE (actor_user_id IS NOT NULL)`
- Index `audit_events_entity_idx`: `btree (tenant_id, entity_type, entity_id, occurred_at DESC)`
- Index `audit_events_time_idx`: `btree (tenant_id, occurred_at DESC)`

Row-level security policies:

- `audit_actor` (restrictive, INSERT, to acube_app); with check `((actor_type = 'user'::text) AND (actor_user_id = ( SELECT app.current_user_id() AS current_user_id)))`
- `audit_application_actions` (restrictive, INSERT, to acube_app); with check `(EXISTS ( SELECT 1 FROM app.application_audit_actions a WHERE (a.action = audit_events.action)))`
- `audit_containment_hidden` (restrictive, SELECT, to acube_app); using `((entity_id IS NULL) OR (entity_id IS DISTINCT FROM app.current_user_id()) OR (NOT (((action = 'account_action.requested'::text) AND ((details ->> 'action'::text) ~~ 'contain\_%'::text)) OR ((action = 'user.action_refused'::text) AND ((details ->> 'reason_code'::text) = 'no_eligible_approver'::text)) OR (action ~~ 'company\_suspension.%'::text))))`
- `audit_reader` (restrictive, SELECT, to acube_app); using `app.bound_user_all_scope('audit.view'::text)`
- `audit_reserved_actions` (restrictive, INSERT, to acube_app); with check `(NOT (EXISTS ( SELECT 1 FROM app.database_audit_actions r WHERE (r.action = audit_events.action))))`
- `tenant_isolation` (permissive, ALL, to acube_app); using `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`; with check `(tenant_id = ( SELECT app.current_tenant_id() AS current_tenant_id))`

Triggers:

- `a_bound_context`: `BEFORE INSERT ON public.audit_events FOR EACH ROW EXECUTE FUNCTION app.audit_bound_context()`
- `audit_events_append_only`: `BEFORE DELETE OR UPDATE ON public.audit_events FOR EACH ROW EXECUTE FUNCTION app.reject_change()`
- `audit_events_no_truncate`: `BEFORE TRUNCATE ON public.audit_events FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change()`

## Functions of schema `app`

Definer functions run with their owner's rights and a fixed `search_path`; each checks the caller's permission itself.

| Function                                                                                                                                                                                                                                                                                         | Returns                                                                                                                                                                                                                                                                                                                                                     | Security | Execute                     | Description                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `account_action_code(p_action text)`                                                                                                                                                                                                                                                             | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `account_digest(p_tenant uuid, p_user uuid, p_full boolean)`                                                                                                                                                                                                                                     | `bytea`                                                                                                                                                                                                                                                                                                                                                     | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `active_admin_remains(p_tenant uuid, p_skip_user uuid, p_skip_grant uuid)`                                                                                                                                                                                                                       | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `active_admin_remains_after_edit(p_tenant uuid, p_role uuid, p_set jsonb)`                                                                                                                                                                                                                       | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `active_admins(p_tenant uuid)`                                                                                                                                                                                                                                                                   | `uuid[]`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `add_approval_settings()`                                                                                                                                                                                                                                                                        | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `add_attendance_defaults()`                                                                                                                                                                                                                                                                      | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `add_leave_policy_settings()`                                                                                                                                                                                                                                                                    | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `add_leave_settings()`                                                                                                                                                                                                                                                                           | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `add_recovery_restriction(p_tenant uuid, p_actor uuid, p_target uuid, p_request uuid, p_action text)`                                                                                                                                                                                            | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `admin_approve_account_action(p_request_id uuid, p_target_rights_digest bytea)`                                                                                                                                                                                                                  | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_approve_role_change(p_request_id uuid, p_base_permission_version bigint)`                                                                                                                                                                                                                 | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_approve_role_grant(p_request_id uuid, p_role_version bigint)`                                                                                                                                                                                                                             | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_cancel_account_action(p_request_id uuid)`                                                                                                                                                                                                                                                 | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_cancel_company_suspension_request(p_request_id uuid)`                                                                                                                                                                                                                                     | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_cancel_role_change(p_request_id uuid)`                                                                                                                                                                                                                                                    | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_cancel_role_grant(p_request_id uuid)`                                                                                                                                                                                                                                                     | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_cancel_second_admin_request()`                                                                                                                                                                                                                                                            | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_equivalent_change(p_user uuid, p_skip_grant uuid, p_add_role uuid, p_add_all_branches boolean, p_edit_role uuid, p_edit_set jsonb)`                                                                                                                                                       | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `admin_grant_user_role(p_user_id uuid, p_role_id uuid, p_all_branches boolean, p_branch_ids uuid[])`                                                                                                                                                                                             | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_issue_invitation(p_user_id uuid, p_email text, p_display_name text, p_expires_at timestamp with time zone)`                                                                                                                                                                               | `uuid`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_link_employee_user(p_employee_id uuid, p_user_id uuid)`                                                                                                                                                                                                                                   | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_reject_account_action(p_request_id uuid, p_reason text)`                                                                                                                                                                                                                                  | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_reject_role_change(p_request_id uuid, p_reason text)`                                                                                                                                                                                                                                     | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_reject_role_grant(p_request_id uuid, p_reason text)`                                                                                                                                                                                                                                      | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_request_account_action(p_target_user_id uuid, p_action text, p_change jsonb)`                                                                                                                                                                                                             | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_request_company_suspension(p_target_user_id uuid, p_reason_code text)`                                                                                                                                                                                                                    | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_request_role_change(p_role_id uuid, p_expected_version bigint, p_proposed jsonb)`                                                                                                                                                                                                         | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_request_second_admin(p_email text, p_display_name text)`                                                                                                                                                                                                                                  | `uuid`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_revoke_invitation(p_user_id uuid)`                                                                                                                                                                                                                                                        | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_revoke_user_role(p_user_role_id uuid)`                                                                                                                                                                                                                                                    | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_revoke_user_sessions(p_user_id uuid)`                                                                                                                                                                                                                                                     | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `admin_set_user_status(p_user_id uuid, p_status text)`                                                                                                                                                                                                                                           | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `announcement_audience_size(p_announcement uuid)`                                                                                                                                                                                                                                                | `integer`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `announcement_check()`                                                                                                                                                                                                                                                                           | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `announcement_guard()`                                                                                                                                                                                                                                                                           | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `announcement_state(p_status text, p_publish_at timestamp with time zone)`                                                                                                                                                                                                                       | `text`                                                                                                                                                                                                                                                                                                                                                      | invoker  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_cancel_clearance_attempt()`                                                                                                                                                                                                                                                                 | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_change_employee_position(p_employee_id uuid, p_effective_from date, p_branch_id uuid, p_department_id uuid, p_designation_id uuid, p_reporting_manager_id uuid)`                                                                                                                            | `SETOF employee_positions`                                                                                                                                                                                                                                                                                                                                  | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_change_password(p_new_hash text, p_reauth app.assertion)`                                                                                                                                                                                                                                   | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_confirm_email(p_token text)`                                                                                                                                                                                                                                                                | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_confirm_email_change(p_token text)`                                                                                                                                                                                                                                                         | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_confirm_totp_enrolment(p_assertion app.assertion)`                                                                                                                                                                                                                                          | `text[]`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_create_branch(p_code text, p_name text, p_city text, p_state text)`                                                                                                                                                                                                                         | `SETOF branches`                                                                                                                                                                                                                                                                                                                                            | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_create_employee(p_first_name text, p_middle_name text, p_last_name text, p_preferred_name text, p_work_email text, p_mobile_phone text, p_birth_date date, p_joining_date date, p_status text, p_branch_id uuid, p_department_id uuid, p_designation_id uuid, p_reporting_manager_id uuid)` | `TABLE(employee_id uuid, employee_code text)`                                                                                                                                                                                                                                                                                                               | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_create_joiner(p_first_name text, p_last_name text, p_joining_date date, p_branch_id uuid, p_department_id uuid, p_designation_id uuid, p_reporting_manager_id uuid)`                                                                                                                        | `TABLE(employee_id uuid, employee_code text)`                                                                                                                                                                                                                                                                                                               | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_forget_trusted_device(p_device_id uuid)`                                                                                                                                                                                                                                                    | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_link_google(p_issuer text, p_subject text, p_email text, p_assertion app.assertion)`                                                                                                                                                                                                        | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      | Links a verified Google identity to the bound user (IMP-148): keeps the email at link, audits, and tells the person by a mandatory email.                                                                                                                                                                             |
| `app_regenerate_recovery_codes()`                                                                                                                                                                                                                                                                | `text[]`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_remove_totp(p_reauth app.assertion)`                                                                                                                                                                                                                                                        | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_request_email_change(p_new_email text)`                                                                                                                                                                                                                                                     | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_request_email_confirmation()`                                                                                                                                                                                                                                                               | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_revoke_my_session(p_session_id uuid)`                                                                                                                                                                                                                                                       | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_rotate_session()`                                                                                                                                                                                                                                                                           | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_send_template_test(p_type text)`                                                                                                                                                                                                                                                            | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      | Queues one test email of a template, with fictional sample values, to the caller's own sign-in email (IMP-150); no notification; audited with the type only. all-branch organization.settings.manage.                                                                                                                 |
| `app_set_branch_shift(p_branch uuid, p_shift uuid)`                                                                                                                                                                                                                                              | `SETOF branches`                                                                                                                                                                                                                                                                                                                                            | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_set_employee_contact(p_employee_id uuid, p_expected_updated_at timestamp with time zone, p_fields jsonb)`                                                                                                                                                                                   | `timestamp with time zone`                                                                                                                                                                                                                                                                                                                                  | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_set_employee_gender(p_employee_id uuid, p_expected_updated_at timestamp with time zone, p_gender text)`                                                                                                                                                                                     | `timestamp with time zone`                                                                                                                                                                                                                                                                                                                                  | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_set_joining_date(p_onboarding uuid, p_joining_date date)`                                                                                                                                                                                                                                   | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_sign_out()`                                                                                                                                                                                                                                                                                 | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_start_totp_enrolment(p_secret_ciphertext bytea)`                                                                                                                                                                                                                                            | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_touch_session()`                                                                                                                                                                                                                                                                            | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_unlink_google(p_reauth app.assertion)`                                                                                                                                                                                                                                                      | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      | Unlinks the bound user's Google identity after re-authentication (IMP-148), only while a password remains; ends the person's other sessions, audits and tells them.                                                                                                                                                   |
| `app_update_branch(p_branch_id uuid, p_expected_updated_at timestamp with time zone, p_name text, p_city text, p_state text, p_status text)`                                                                                                                                                     | `SETOF branches`                                                                                                                                                                                                                                                                                                                                            | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_update_employee(p_employee_id uuid, p_expected_updated_at timestamp with time zone, p_first_name text, p_middle_name text, p_last_name text, p_preferred_name text, p_work_email text, p_mobile_phone text, p_birth_date date, p_joining_date date)`                                        | `SETOF employees`                                                                                                                                                                                                                                                                                                                                           | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `app_update_own_contact(p_expected_updated_at timestamp with time zone, p_fields jsonb)`                                                                                                                                                                                                         | `timestamp with time zone`                                                                                                                                                                                                                                                                                                                                  | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `apply_role_change(p_tenant uuid, p_role uuid, p_set jsonb, p_actor uuid, p_request uuid)`                                                                                                                                                                                                       | `jsonb`                                                                                                                                                                                                                                                                                                                                                     | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `apply_tenant_policy(target regclass)`                                                                                                                                                                                                                                                           | `void`                                                                                                                                                                                                                                                                                                                                                      | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `approval_delegates()`                                                                                                                                                                                                                                                                           | `TABLE(id uuid, display_name text)`                                                                                                                                                                                                                                                                                                                         | definer  | acube_app, acube_owner      | The bound company's active users holding approvals.decide, other than the bound user: whom they may delegate approvals to (IMP-158).                                                                                                                                                                                  |
| `approval_delegation_guard()`                                                                                                                                                                                                                                                                    | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `approval_escalation_target(p_tenant uuid, p_type text, p_approver uuid, p_requester uuid)`                                                                                                                                                                                                      | `uuid`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `approval_reminders_run(p_now timestamp with time zone)`                                                                                                                                                                                                                                         | `TABLE(reminded integer, escalated integer)`                                                                                                                                                                                                                                                                                                                | definer  | acube_owner, acube_worker   | The worker's hourly approval job (IMP-158): for each pending step of an active company, a reminder to its approver after the reminder's working days and an escalation to an all-branch HR holder after the escalation's, each once per step; in-app notifications only. Returns how many of each. acube_worker only. |
| `approval_step_overdue(p_step uuid)`                                                                                                                                                                                                                                                             | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      | Whether a pending approval step the bound user may see has waited the reminder's working days (or the escalation's with reminders off) (IMP-158).                                                                                                                                                                     |
| `approval_step_role(p_step uuid)`                                                                                                                                                                                                                                                                | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      | How the bound user may act on an approval step (IMP-158): approver, escalated (the HR holder it was escalated to), delegate (an approver's delegate today; never bank or PAN changes) or null.                                                                                                                        |
| `approval_working_days(p_tenant uuid, p_from date, p_to date)`                                                                                                                                                                                                                                   | `integer`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 | The company's working days after one date up to another (IMP-158): not a weekly off day (leave_settings) and not a company-wide published holiday. Owner only.                                                                                                                                                        |
| `assertion_purge(p_limit integer)`                                                                                                                                                                                                                                                               | `integer`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner, acube_worker   |                                                                                                                                                                                                                                                                                                                       |
| `attendance_day(p_employee uuid, p_at timestamp with time zone)`                                                                                                                                                                                                                                 | `date`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      | The attendance day of an instant for an employee the caller may read (IMP-146): a night shift's hours after midnight belong to its start date.                                                                                                                                                                        |
| `attendance_day_of(p_tenant uuid, p_employee uuid, p_at timestamp with time zone)`                                                                                                                                                                                                               | `date`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 | The attendance day of an instant for an employee of a company (IMP-146), for the punch stamp; owner only.                                                                                                                                                                                                             |
| `attendance_flag_period_guard()`                                                                                                                                                                                                                                                                 | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `attendance_leave_days(p_employee uuid, p_from date, p_to date)`                                                                                                                                                                                                                                 | `TABLE(start_date date, end_date date, start_half text, end_half text, name text)`                                                                                                                                                                                                                                                                          | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `attendance_wfh_days(p_employee uuid, p_from date, p_to date)`                                                                                                                                                                                                                                   | `TABLE(start_date date, end_date date)`                                                                                                                                                                                                                                                                                                                     | definer  | acube_app, acube_owner      | An employee's approved work-from-home ranges overlapping two dates (IMP-154, item 21), to the employee, their manager and attendance readers covering them.                                                                                                                                                           |
| `audit_bound_context()`                                                                                                                                                                                                                                                                          | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `auth_accept_invitation(p_token text, p_password_hash text, p_ip inet, p_user_agent text)`                                                                                                                                                                                                       | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_accept_invitation_google(p_token text, p_issuer text, p_subject text, p_email text, p_assertion app.assertion, p_ip inet, p_user_agent text)`                                                                                                                                              | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_auth, acube_owner     | Accepts an invitation with a verified Google identity (IMP-148): the Google email must be the invitation's (any case), the company must allow Google, and the identity must be unlinked.                                                                                                                              |
| `auth_complete_two_step(p_challenge_token text, p_assertion app.assertion, p_trust_device boolean, p_ip inet, p_user_agent text)`                                                                                                                                                                | `TABLE(session_token text, trusted_device_token text)`                                                                                                                                                                                                                                                                                                      | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_complete_two_step_recovery(p_challenge_token text, p_recovery_code text, p_trust_device boolean, p_ip inet, p_user_agent text, p_request_id text)`                                                                                                                                         | `TABLE(session_token text, trusted_device_token text)`                                                                                                                                                                                                                                                                                                      | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_confirm_password_reset(p_token text, p_password_hash text)`                                                                                                                                                                                                                                | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_inspect_invitation(p_token text)`                                                                                                                                                                                                                                                          | `TABLE(organization_name text, email text, display_name text, expires_at timestamp with time zone, sign_in_methods text[])`                                                                                                                                                                                                                                 | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_invitation_context(p_token text)`                                                                                                                                                                                                                                                          | `TABLE(min_length integer, email text)`                                                                                                                                                                                                                                                                                                                     | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_invitation_google_context(p_token text)`                                                                                                                                                                                                                                                   | `TABLE(user_id uuid, email text)`                                                                                                                                                                                                                                                                                                                           | definer  | acube_auth, acube_owner     | The invitee and invitation email for a Google acceptance (IMP-148), only while the company allows Google sign-in.                                                                                                                                                                                                     |
| `auth_password_reset_context(p_token text)`                                                                                                                                                                                                                                                      | `TABLE(min_length integer, email text)`                                                                                                                                                                                                                                                                                                                     | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_pending_totp(p_session_token text)`                                                                                                                                                                                                                                                        | `TABLE(user_id uuid, secret_ciphertext bytea)`                                                                                                                                                                                                                                                                                                              | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_reauth_context(p_session_token text)`                                                                                                                                                                                                                                                      | `TABLE(session_id uuid, user_id uuid, password_hash text, set_epoch bigint, password_locked_until timestamp with time zone, totp_secret_ciphertext bytea, totp_confirmed_epoch bigint, totp_locked_until timestamp with time zone)`                                                                                                                         | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_record_sign_in_failure(p_user_id uuid, p_request_id text)`                                                                                                                                                                                                                                 | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_record_two_step_failure(p_challenge_token text, p_request_id text)`                                                                                                                                                                                                                        | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_record_unauthenticated_event(p_action text, p_user_id uuid, p_request_id text)`                                                                                                                                                                                                            | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_request_password_reset(p_identifier text, p_request_id text)`                                                                                                                                                                                                                              | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_sign_in(p_assertion app.assertion, p_keep_signed_in boolean, p_trusted_device_token text, p_ip inet, p_user_agent text)`                                                                                                                                                                   | `TABLE(outcome text, session_token text, challenge_token text, two_step_verified boolean, enrolment_required boolean)`                                                                                                                                                                                                                                      | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `auth_two_step_context(p_challenge_token text)`                                                                                                                                                                                                                                                  | `TABLE(challenge_id uuid, user_id uuid, secret_ciphertext bytea, locked_until timestamp with time zone, confirmed_epoch bigint)`                                                                                                                                                                                                                            | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `bind_grant_request_account()`                                                                                                                                                                                                                                                                   | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `bind_job(p_token text, p_kind text, p_purpose text, p_tenant uuid)`                                                                                                                                                                                                                             | `TABLE(tenant_id uuid, user_id uuid)`                                                                                                                                                                                                                                                                                                                       | definer  | acube_owner, acube_worker   |                                                                                                                                                                                                                                                                                                                       |
| `bind_session(p_token text)`                                                                                                                                                                                                                                                                     | `TABLE(tenant_id uuid, user_id uuid, session_id uuid, mfa_verified_at timestamp with time zone, keep_signed_in boolean, idle_expires_at timestamp with time zone, absolute_expires_at timestamp with time zone)`                                                                                                                                            | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_clearance_attempt()`                                                                                                                                                                                                                                                                      | `clearance_attempts`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_all_scope(p_code text)`                                                                                                                                                                                                                                                              | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_approves(p_request uuid)`                                                                                                                                                                                                                                                            | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_covers_branch(p_code text, p_branch uuid)`                                                                                                                                                                                                                                           | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_covers_employee(p_code text, p_employee uuid)`                                                                                                                                                                                                                                       | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_covers_joiner(p_code text, p_employee uuid)`                                                                                                                                                                                                                                         | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_covers_project(p_code text, p_manager uuid)`                                                                                                                                                                                                                                         | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_downloads_file(p_file uuid)`                                                                                                                                                                                                                                                         | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      | Whether the bound user may get a download link for a file: ready, in their company, and attached to a record they may read (IMP-119). Uploading a file alone is not enough.                                                                                                                                           |
| `bound_user_exit_teams(p_employee uuid)`                                                                                                                                                                                                                                                         | `text[]`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_handles_ticket(p_category text, p_branch uuid)`                                                                                                                                                                                                                                      | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_in_audience(p_kind text, p_branch uuid, p_department uuid)`                                                                                                                                                                                                                          | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_is_employee(p_employee uuid)`                                                                                                                                                                                                                                                        | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_manages_employee(p_employee uuid)`                                                                                                                                                                                                                                                   | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_paid_in(p_run uuid)`                                                                                                                                                                                                                                                                 | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_reads_declarations()`                                                                                                                                                                                                                                                                | `boolean`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_reads_employee_documents(p_employee uuid)`                                                                                                                                                                                                                                           | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_reads_file(p_purpose text, p_file uuid)`                                                                                                                                                                                                                                             | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `bound_user_reads_settlement(p_run uuid, p_employee uuid)`                                                                                                                                                                                                                                       | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `branch_shift_guard()`                                                                                                                                                                                                                                                                           | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `bump_credential_epoch(p_tenant uuid, p_user uuid)`                                                                                                                                                                                                                                              | `bigint`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `bump_permission_version_del()`                                                                                                                                                                                                                                                                  | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `bump_permission_version_ins()`                                                                                                                                                                                                                                                                  | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `bump_permission_version_upd()`                                                                                                                                                                                                                                                                  | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `check_reauth(p_reauth app.assertion, b record)`                                                                                                                                                                                                                                                 | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `claim_payment_check()`                                                                                                                                                                                                                                                                          | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `claim_type_write()`                                                                                                                                                                                                                                                                             | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `clearance_close_tokens()`                                                                                                                                                                                                                                                                       | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `clearance_email_ok(a clearance_attempts, p_email text)`                                                                                                                                                                                                                                         | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `clearance_on_credential_change()`                                                                                                                                                                                                                                                               | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `clearance_on_restriction()`                                                                                                                                                                                                                                                                     | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `clearance_on_session_end()`                                                                                                                                                                                                                                                                     | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `close_clearance_attempt(p_tenant uuid, p_attempt uuid, p_status text, p_actor uuid, p_cause text)`                                                                                                                                                                                              | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `company_today(p_tenant uuid)`                                                                                                                                                                                                                                                                   | `date`                                                                                                                                                                                                                                                                                                                                                      | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `complete_clearance(a clearance_attempts)`                                                                                                                                                                                                                                                       | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `create_grant(p_tenant uuid, p_user uuid, p_role uuid, p_all boolean, p_branches uuid[], p_granted_by uuid, p_approved_by uuid, p_approved_version bigint)`                                                                                                                                      | `uuid`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `create_platform_admin(p_email text, p_display_name text, p_password_hash text)`                                                                                                                                                                                                                 | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `create_session(p_tenant uuid, p_user uuid, p_keep boolean, p_mfa timestamp with time zone, p_ip inet, p_ua text, p_absolute timestamp with time zone, OUT session_id uuid, OUT token text)`                                                                                                     | `record`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `current_binding()`                                                                                                                                                                                                                                                                              | `TABLE(tenant_id uuid, user_id uuid, session_id uuid, bound_at timestamp with time zone)`                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `current_job()`                                                                                                                                                                                                                                                                                  | `TABLE(token_id uuid, tenant_id uuid, user_id uuid, kind text, purpose text, bound_at timestamp with time zone)`                                                                                                                                                                                                                                            | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `current_session_verified()`                                                                                                                                                                                                                                                                     | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `current_tenant_id()`                                                                                                                                                                                                                                                                            | `uuid`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `current_user_code_covers(p_code text, p_branch uuid)`                                                                                                                                                                                                                                           | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `current_user_covers_employee(p_code text, p_employee uuid)`                                                                                                                                                                                                                                     | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `current_user_covers_user(p_code text, p_user uuid)`                                                                                                                                                                                                                                             | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `current_user_dominates(p_target uuid)`                                                                                                                                                                                                                                                          | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `current_user_has_permission(p_code text)`                                                                                                                                                                                                                                                       | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `current_user_id()`                                                                                                                                                                                                                                                                              | `uuid`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `current_user_may_assign(p_code text)`                                                                                                                                                                                                                                                           | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `current_user_may_assign_role(p_tenant uuid, p_role uuid)`                                                                                                                                                                                                                                       | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `current_user_may_decide_change(p_requested_by uuid, p_role uuid)`                                                                                                                                                                                                                               | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `current_user_may_decide_grant(p_requested_by uuid, p_target uuid)`                                                                                                                                                                                                                              | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `designation_grade_guard()`                                                                                                                                                                                                                                                                      | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `digest_field(p_tag integer, p_bytes bytea)`                                                                                                                                                                                                                                                     | `bytea`                                                                                                                                                                                                                                                                                                                                                     | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `employee_change_request_guard()`                                                                                                                                                                                                                                                                | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `employee_change_request_verify()`                                                                                                                                                                                                                                                               | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `employee_document_check()`                                                                                                                                                                                                                                                                      | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `employee_document_guard()`                                                                                                                                                                                                                                                                      | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `employee_loan_recovered(p_loan uuid)`                                                                                                                                                                                                                                                           | `TABLE(recovered numeric, recoveries integer, last_period date)`                                                                                                                                                                                                                                                                                            | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `employee_loan_write()`                                                                                                                                                                                                                                                                          | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `employee_night_rule(p_employee uuid, p_on date)`                                                                                                                                                                                                                                                | `TABLE(state_code text, night_start time without time zone, night_end time without time zone, source text)`                                                                                                                                                                                                                                                 | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `employee_shift_days(p_employee uuid, p_from date, p_to date)`                                                                                                                                                                                                                                   | `TABLE(work_date date, shift_id uuid, name text, kind text, start_time time without time zone, end_time time without time zone, break_minutes integer, weekdays smallint[], core_start time without time zone, core_end time without time zone, net_minutes integer, from_assignment boolean, state_code text, daily_cap_minutes integer, cap_source text)` | definer  | acube_app, acube_owner      | Each day's shift of an employee the caller may read (IMP-146): the assignment, else the branch default, with the state's daily cap; at most 63 days.                                                                                                                                                                  |
| `employee_state_rules(p_tenant uuid, p_employee uuid, p_on date)`                                                                                                                                                                                                                                | `TABLE(state_code text, daily_cap_minutes integer, night_start time without time zone, night_end time without time zone, source text)`                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `epoch_on_identity()`                                                                                                                                                                                                                                                                            | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `epoch_on_password()`                                                                                                                                                                                                                                                                            | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `epoch_on_totp()`                                                                                                                                                                                                                                                                                | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `execute_account_action(p_tenant uuid, p_actor uuid, p_target uuid, p_action text, p_request uuid)`                                                                                                                                                                                              | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `exit_case_check()`                                                                                                                                                                                                                                                                              | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `exit_case_employee_status()`                                                                                                                                                                                                                                                                    | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `exit_case_guard()`                                                                                                                                                                                                                                                                              | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `exit_case_private(p_case uuid)`                                                                                                                                                                                                                                                                 | `TABLE(reason text, note text, recovery_consent boolean, buyout_requested boolean, shortfall_days integer, waived_days integer, waiver_reason text, cancel_reason text)`                                                                                                                                                                                    | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `exit_case_settlement_move(p_tenant uuid, p_case uuid, p_from text, p_to text)`                                                                                                                                                                                                                  | `boolean`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `exit_case_settlement_status(p_run_status text)`                                                                                                                                                                                                                                                 | `text`                                                                                                                                                                                                                                                                                                                                                      | invoker  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `exit_case_settlement_terms(p_case uuid)`                                                                                                                                                                                                                                                        | `TABLE(shortfall_days integer, waived_days integer, recovery_consent boolean)`                                                                                                                                                                                                                                                                              | definer  | acube_app, acube_owner      | A confirmed exit's notice shortfall, waiver and set-off consent, for its settlement (IMP-125): to payroll and HR covering the employee, never the employee; not the reason or note.                                                                                                                                   |
| `exit_clearance_context(p_case uuid)`                                                                                                                                                                                                                                                            | `TABLE(assets_held integer, loans_open integer, claims_open integer)`                                                                                                                                                                                                                                                                                       | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `exit_clearance_guard()`                                                                                                                                                                                                                                                                         | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `exit_clearance_progress()`                                                                                                                                                                                                                                                                      | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `exit_interview_guard()`                                                                                                                                                                                                                                                                         | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `exit_settings_guard()`                                                                                                                                                                                                                                                                          | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `expire_clearance_attempts(p_tenant uuid, p_user uuid)`                                                                                                                                                                                                                                          | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `expire_second_admin_requests(p_tenant uuid)`                                                                                                                                                                                                                                                    | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `files_check()`                                                                                                                                                                                                                                                                                  | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `files_guard()`                                                                                                                                                                                                                                                                                  | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `find_challenge(p_challenge_token text)`                                                                                                                                                                                                                                                         | `two_step_challenges`                                                                                                                                                                                                                                                                                                                                       | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `find_external_identity(p_issuer text, p_subject text)`                                                                                                                                                                                                                                          | `TABLE(user_id uuid, linked_epoch bigint)`                                                                                                                                                                                                                                                                                                                  | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `find_live_session(p_session_token text)`                                                                                                                                                                                                                                                        | `sessions`                                                                                                                                                                                                                                                                                                                                                  | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `find_open_invitation(p_token text)`                                                                                                                                                                                                                                                             | `invitations`                                                                                                                                                                                                                                                                                                                                               | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `find_sign_in_account(p_identifier text)`                                                                                                                                                                                                                                                        | `TABLE(user_id uuid, tenant_id uuid, user_status text, password_hash text, failed_attempts integer, first_failed_at timestamp with time zone, locked_until timestamp with time zone, set_epoch bigint)`                                                                                                                                                     | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `finish_challenge(c two_step_challenges, p_trust_device boolean, p_ip inet, p_ua text)`                                                                                                                                                                                                          | `TABLE(session_token text, trusted_device_token text)`                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `google_ctx(p_issuer text, p_subject text)`                                                                                                                                                                                                                                                      | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `google_linked_user_count()`                                                                                                                                                                                                                                                                     | `bigint`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_app, acube_owner      | How many of the bound company's active users have a Google link (IMP-150), a count only; all-branch organization.settings.manage.                                                                                                                                                                                     |
| `grade_headcounts()`                                                                                                                                                                                                                                                                             | `TABLE(grade_id uuid, people integer)`                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      | Active employees per grade by their current position's designation, counts only (IMP-144), for organization.structure.view holders.                                                                                                                                                                                   |
| `grant_approval_triggers(p_user uuid, p_role uuid, p_all boolean, p_branches uuid[], p_skip_grant uuid)`                                                                                                                                                                                         | `text[]`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `grant_audit_details(p_grant uuid, p_request uuid)`                                                                                                                                                                                                                                              | `jsonb`                                                                                                                                                                                                                                                                                                                                                     | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `grant_gains_sensitive(p_user uuid, p_role uuid, p_all boolean, p_branches uuid[], p_kind text, p_skip_grant uuid)`                                                                                                                                                                              | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_account_action_request()`                                                                                                                                                                                                                                                                 | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_asset_custody()`                                                                                                                                                                                                                                                                          | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_asset_request()`                                                                                                                                                                                                                                                                          | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_bootstrap_authorization()`                                                                                                                                                                                                                                                                | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_clearance_record()`                                                                                                                                                                                                                                                                       | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_company_suspension_request()`                                                                                                                                                                                                                                                             | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_correction_status()`                                                                                                                                                                                                                                                                      | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_email_verification_token()`                                                                                                                                                                                                                                                               | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_employee_identity()`                                                                                                                                                                                                                                                                      | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_epochs()`                                                                                                                                                                                                                                                                                 | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_granted_by()`                                                                                                                                                                                                                                                                             | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_leave_status()`                                                                                                                                                                                                                                                                           | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_permission_version()`                                                                                                                                                                                                                                                                     | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_recovery_code()`                                                                                                                                                                                                                                                                          | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_recovery_protected()`                                                                                                                                                                                                                                                                     | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_recovery_restriction()`                                                                                                                                                                                                                                                                   | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_role_change_request()`                                                                                                                                                                                                                                                                    | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_role_grant_request()`                                                                                                                                                                                                                                                                     | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_second_admin_request()`                                                                                                                                                                                                                                                                   | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_timesheet_entry()`                                                                                                                                                                                                                                                                        | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `guard_timesheet_week()`                                                                                                                                                                                                                                                                         | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `has_eligible_containment_approver(p_tenant uuid, p_target uuid, p_requester uuid)`                                                                                                                                                                                                              | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `has_pending_clearance(p_tenant uuid, p_user uuid)`                                                                                                                                                                                                                                              | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `helpdesk_message_guard()`                                                                                                                                                                                                                                                                       | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `helpdesk_policy(p_tenant uuid)`                                                                                                                                                                                                                                                                 | `TABLE(urgent_hours integer, high_hours integer, normal_hours integer, low_hours integer, reopen_days integer, due_soon_percent integer, version integer)`                                                                                                                                                                                                  | invoker  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `helpdesk_queue_handlers()`                                                                                                                                                                                                                                                                      | `TABLE(queue text, user_id uuid, display_name text, all_branches boolean)`                                                                                                                                                                                                                                                                                  | definer  | acube_app, acube_owner      | The active users who handle each help desk queue (IMP-144, read-only routing), for organization.structure.view holders.                                                                                                                                                                                               |
| `helpdesk_settings_guard()`                                                                                                                                                                                                                                                                      | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `helpdesk_ticket_check()`                                                                                                                                                                                                                                                                        | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `helpdesk_ticket_guard()`                                                                                                                                                                                                                                                                        | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `helpdesk_ticket_log()`                                                                                                                                                                                                                                                                          | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `helpdesk_ticket_number()`                                                                                                                                                                                                                                                                       | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `helpdesk_ticket_state(p_tenant uuid, p_status text, p_resolved_at timestamp with time zone)`                                                                                                                                                                                                    | `text`                                                                                                                                                                                                                                                                                                                                                      | invoker  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `idempotency_begin(p_operation text, p_key text, p_hash bytea)`                                                                                                                                                                                                                                  | `TABLE(outcome text, response_status smallint, response_sealed bytea)`                                                                                                                                                                                                                                                                                      | invoker  | acube_app, acube_owner      | Reserves an idempotency key for the bound person, or answers replay, mismatch or in_progress (IMP-123).                                                                                                                                                                                                               |
| `idempotency_check(p_operation text, p_key text, p_hash bytea)`                                                                                                                                                                                                                                  | `void`                                                                                                                                                                                                                                                                                                                                                      | invoker  | acube_app, acube_owner      | Refuses (22023) an operation, key or fingerprint the idempotency store does not take (IMP-123).                                                                                                                                                                                                                       |
| `idempotency_complete(p_operation text, p_key text, p_hash bytea, p_status smallint, p_sealed bytea)`                                                                                                                                                                                            | `boolean`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_app, acube_owner      | Stores the 2xx answer of a reserved idempotency key, sealed by the API (IMP-123).                                                                                                                                                                                                                                     |
| `idempotency_release(p_operation text, p_key text, p_hash bytea)`                                                                                                                                                                                                                                | `boolean`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_app, acube_owner      | Forgets a reserved idempotency key whose request failed, so a retry runs again (IMP-123).                                                                                                                                                                                                                             |
| `idempotency_sweep()`                                                                                                                                                                                                                                                                            | `integer`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      | Deletes up to 100 expired idempotency keys of the bound company (IMP-123); called by app.idempotency_begin.                                                                                                                                                                                                           |
| `install_assertion_key(p_kid text, p_secret bytea)`                                                                                                                                                                                                                                              | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `install_mailer_key(p_kid text, p_armored text)`                                                                                                                                                                                                                                                 | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `invalidate_change_request(p_tenant uuid, p_request uuid, p_role uuid, p_actor uuid, p_cause text)`                                                                                                                                                                                              | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `invalidate_change_requests(p_roles uuid[])`                                                                                                                                                                                                                                                     | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `invalidate_clearance_attempts(p_tenant uuid, p_user uuid, p_session uuid, p_cause text)`                                                                                                                                                                                                        | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `invalidate_grant_requests(p_roles uuid[])`                                                                                                                                                                                                                                                      | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `invalidate_grant_requests_both()`                                                                                                                                                                                                                                                               | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `invalidate_grant_requests_new()`                                                                                                                                                                                                                                                                | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `invalidate_grant_requests_old()`                                                                                                                                                                                                                                                                | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `invalidate_requests_for_target(p_tenant uuid, p_target uuid, p_except uuid)`                                                                                                                                                                                                                    | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `is_admin_equivalent(p_user uuid)`                                                                                                                                                                                                                                                               | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `is_protected_target(p_user uuid)`                                                                                                                                                                                                                                                               | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `is_restricted(p_tenant uuid, p_actor uuid, p_target uuid)`                                                                                                                                                                                                                                      | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `issue_clearance_token(a clearance_attempts, p_kind text, p_email text)`                                                                                                                                                                                                                         | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `issue_job_token(p_kind text, p_purpose text)`                                                                                                                                                                                                                                                   | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `job_token_purge(p_limit integer)`                                                                                                                                                                                                                                                               | `integer`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner, acube_worker   |                                                                                                                                                                                                                                                                                                                       |
| `joiner_branch(p_tenant uuid, p_employee uuid)`                                                                                                                                                                                                                                                  | `uuid`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `joiner_never_joined(p_employee uuid)`                                                                                                                                                                                                                                                           | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `leave_approver(p_employee uuid)`                                                                                                                                                                                                                                                                | `uuid`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `leave_entitlement(p_employee uuid, p_type uuid, p_year integer, p_as_of date)`                                                                                                                                                                                                                  | `numeric`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      | The days a leave type gives an employee in a year up to a day (IMP-154), to the employee, their manager and leave readers covering them; null for no yearly allowance.                                                                                                                                                |
| `leave_entitlement_of(p_tenant uuid, p_employee uuid, p_type uuid, p_year integer, p_as_of date)`                                                                                                                                                                                                | `numeric`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 | Owner only (IMP-154): the days a leave type gives an employee in a year up to a day: monthly accrual by the values in force each month from the joining month, or the yearly days, plus the days carried in; null for no yearly allowance.                                                                            |
| `leave_payroll_lock()`                                                                                                                                                                                                                                                                           | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `loan_recovery_check()`                                                                                                                                                                                                                                                                          | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `lock_company(p_tenant uuid)`                                                                                                                                                                                                                                                                    | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `lock_company_for_change(p_tenant uuid)`                                                                                                                                                                                                                                                         | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `lock_policy_setting(p_area text, p_reason text)`                                                                                                                                                                                                                                                | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      | Locks a policy settings area of the bound company with a reason (IMP-152): locked or already_locked; audited policy_setting.locked. All-branch organization.settings.manage.                                                                                                                                          |
| `mailer_claim_next()`                                                                                                                                                                                                                                                                            | `TABLE(id uuid, lease_id uuid, kind text, recipient_email text, payload_ciphertext bytea, attempt smallint, lease_expires_at timestamp with time zone)`                                                                                                                                                                                                     | definer  | acube_mailer, acube_owner   |                                                                                                                                                                                                                                                                                                                       |
| `mailer_encrypt(p_plain text)`                                                                                                                                                                                                                                                                   | `bytea`                                                                                                                                                                                                                                                                                                                                                     | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `mailer_mark_sent(p_id uuid, p_lease uuid)`                                                                                                                                                                                                                                                      | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_mailer, acube_owner   |                                                                                                                                                                                                                                                                                                                       |
| `mark_protected_after_permission_codes()`                                                                                                                                                                                                                                                        | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `mark_protected_after_role_permissions()`                                                                                                                                                                                                                                                        | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `mark_protected_after_user_roles()`                                                                                                                                                                                                                                                              | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `mark_recovery_protected(p_users uuid[])`                                                                                                                                                                                                                                                        | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `master_value_guard()`                                                                                                                                                                                                                                                                           | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `master_value_history()`                                                                                                                                                                                                                                                                         | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `new_recovery_codes(OUT codes text[])`                                                                                                                                                                                                                                                           | `text[]`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `new_token()`                                                                                                                                                                                                                                                                                    | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `next_employee_code()`                                                                                                                                                                                                                                                                           | `text`                                                                                                                                                                                                                                                                                                                                                      | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `night_consent_stamp()`                                                                                                                                                                                                                                                                          | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `normalize_role_set(p_set jsonb)`                                                                                                                                                                                                                                                                | `jsonb`                                                                                                                                                                                                                                                                                                                                                     | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `notification_audience(p_kind text, p_id uuid)`                                                                                                                                                                                                                                                  | `uuid[]`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_app, acube_owner      | The users of a notification audience (IMP-135): everyone, the employees in post, or those of a branch or department.                                                                                                                                                                                                  |
| `notification_delivery_summary(p_days integer)`                                                                                                                                                                                                                                                  | `TABLE(status text, reason text, deliveries bigint)`                                                                                                                                                                                                                                                                                                        | definer  | acube_app, acube_owner      | The bound company's email deliveries of the last 1-31 days by state, with a suppression's reason code only (IMP-150); all-branch organization.settings.manage.                                                                                                                                                        |
| `notification_email_configured()`                                                                                                                                                                                                                                                                | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      | Whether a mailer key is installed, so notification email is queued (IMP-135).                                                                                                                                                                                                                                         |
| `notification_holders(p_code text, p_branch uuid)`                                                                                                                                                                                                                                               | `uuid[]`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_app, acube_owner      | The active users who hold a permission for use in a branch, or all-branch holders (IMP-135): notification recipients such as the help desk team.                                                                                                                                                                      |
| `notification_settings_guard()`                                                                                                                                                                                                                                                                  | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `notification_template_guard()`                                                                                                                                                                                                                                                                  | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `notify(p_type text, p_users uuid[], p_employees uuid[], p_params jsonb, p_email boolean)`                                                                                                                                                                                                       | `integer`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      | The one notification writer (IMP-135): a catalogue type, its recipients in the bound company, allow-listed title parameters, and whether to email; queues or suppresses the email delivery.                                                                                                                           |
| `notify_admins(p_tenant uuid, p_type text, p_exclude uuid[])`                                                                                                                                                                                                                                    | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `notify_users(p_tenant uuid, p_type text, p_users uuid[])`                                                                                                                                                                                                                                       | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `onboarding_check()`                                                                                                                                                                                                                                                                             | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `onboarding_counts(p_onboarding uuid)`                                                                                                                                                                                                                                                           | `TABLE(item_group text, owner text, done integer, total integer, last_done_at timestamp with time zone)`                                                                                                                                                                                                                                                    | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `onboarding_employee_status()`                                                                                                                                                                                                                                                                   | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `onboarding_guard()`                                                                                                                                                                                                                                                                             | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `onboarding_item_check()`                                                                                                                                                                                                                                                                        | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `onboarding_item_guard()`                                                                                                                                                                                                                                                                        | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `onboarding_settings_guard()`                                                                                                                                                                                                                                                                    | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `outbox_source()`                                                                                                                                                                                                                                                                                | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `pairs_minus(a jsonb, b jsonb)`                                                                                                                                                                                                                                                                  | `jsonb`                                                                                                                                                                                                                                                                                                                                                     | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_arrears_row()`                                                                                                                                                                                                                                                                          | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_arrears_unchanged()`                                                                                                                                                                                                                                                                    | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_bank_advice_order()`                                                                                                                                                                                                                                                                    | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_bank_payment_check()`                                                                                                                                                                                                                                                                   | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_employee_pans(p_employees uuid[])`                                                                                                                                                                                                                                                      | `TABLE(employee_id uuid, pan_last5 text, operative boolean)`                                                                                                                                                                                                                                                                                                | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `payroll_employee_pt_classes(p_employees uuid[])`                                                                                                                                                                                                                                                | `TABLE(employee_id uuid, class text)`                                                                                                                                                                                                                                                                                                                       | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `payroll_employees_with_bank(p_employees uuid[])`                                                                                                                                                                                                                                                | `SETOF uuid`                                                                                                                                                                                                                                                                                                                                                | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `payroll_input_marks(p_run uuid)`                                                                                                                                                                                                                                                                | `jsonb`                                                                                                                                                                                                                                                                                                                                                     | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `payroll_lifecycle_lock(p_tenant uuid)`                                                                                                                                                                                                                                                          | `void`                                                                                                                                                                                                                                                                                                                                                      | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_lifecycle_statement_lock()`                                                                                                                                                                                                                                                             | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_line_salaries_whole()`                                                                                                                                                                                                                                                                  | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_line_salary_row()`                                                                                                                                                                                                                                                                      | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_off_cycle_inputs()`                                                                                                                                                                                                                                                                     | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_release_has_bank(p_employee uuid)`                                                                                                                                                                                                                                                      | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `payroll_run_claims_agree()`                                                                                                                                                                                                                                                                     | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_run_guard()`                                                                                                                                                                                                                                                                            | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_run_leavers_settled()`                                                                                                                                                                                                                                                                  | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_run_transition()`                                                                                                                                                                                                                                                                       | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_settlement_inputs()`                                                                                                                                                                                                                                                                    | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_settlement_moves_case()`                                                                                                                                                                                                                                                                | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_settlement_opens()`                                                                                                                                                                                                                                                                     | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_unlock_allowed(p_tenant uuid, p_run uuid)`                                                                                                                                                                                                                                              | `void`                                                                                                                                                                                                                                                                                                                                                      | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_unlock_apply()`                                                                                                                                                                                                                                                                         | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_unlock_write()`                                                                                                                                                                                                                                                                         | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `payroll_unpaid_leave(p_employees uuid[], p_from date, p_to date)`                                                                                                                                                                                                                               | `TABLE(employee_id uuid, request_id uuid, leave_type text, start_date date, end_date date, day date, tenths integer)`                                                                                                                                                                                                                                       | definer  | acube_app, acube_owner      | Loss of pay by day for payroll readers (IMP-095, IMP-156): approved unpaid leave on working days (half days 5 tenths), and attendance flags HR confirmed as loss of pay (an absence 10, a half day 5) on days no approved leave or work from home covers. Never an open or dismissed flag.                            |
| `permission_catalogue()`                                                                                                                                                                                                                                                                         | `TABLE(code text, sensitive boolean)`                                                                                                                                                                                                                                                                                                                       | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `planner_policy(p_tenant uuid)`                                                                                                                                                                                                                                                                  | `TABLE(target_percent integer, over_percent integer, bench_percent integer, is_default boolean, version integer)`                                                                                                                                                                                                                                           | invoker  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `platform_action_suspension_request(p_token text, p_request_id uuid)`                                                                                                                                                                                                                            | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_check(p_token text, p_verified boolean)`                                                                                                                                                                                                                                               | `platform_sessions`                                                                                                                                                                                                                                                                                                                                         | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `platform_complete_two_step(p_token text, p_assertion app.assertion)`                                                                                                                                                                                                                            | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_complete_two_step_recovery(p_token text, p_recovery_code text)`                                                                                                                                                                                                                        | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_confirm_totp_enrolment(p_token text, p_assertion app.assertion)`                                                                                                                                                                                                                       | `TABLE(session_token text, codes text[])`                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_create_tenant(p_token text, p_name text, p_legal_name text, p_slug text, p_prefix text, p_timezone text, p_admin_email text, p_admin_display_name text)`                                                                                                                               | `uuid`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_dismiss_suspension_request(p_token text, p_request_id uuid)`                                                                                                                                                                                                                           | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_find_account(p_email text)`                                                                                                                                                                                                                                                            | `TABLE(admin_id uuid, status text, password_hash text, failed_attempts integer, first_failed_at timestamp with time zone, locked_until timestamp with time zone)`                                                                                                                                                                                           | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_fulfil_second_admin_request(p_token text, p_request_id uuid)`                                                                                                                                                                                                                          | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_get_tenant(p_token text, p_tenant_id uuid)`                                                                                                                                                                                                                                            | `TABLE(id uuid, name text, legal_name text, slug text, employee_id_prefix text, status text, timezone text, suspended_at timestamp with time zone, created_at timestamp with time zone)`                                                                                                                                                                    | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_list_audit_events(p_token text, p_after_id uuid, p_page_size integer)`                                                                                                                                                                                                                 | `TABLE(id uuid, occurred_at timestamp with time zone, platform_user_id uuid, admin_display_name text, action text, target_tenant_id uuid, target_tenant_name text, details jsonb)`                                                                                                                                                                          | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_list_second_admin_requests(p_token text, p_after_id uuid, p_page_size integer)`                                                                                                                                                                                                        | `TABLE(request_id uuid, tenant_id uuid, tenant_name text, created_at timestamp with time zone, expires_at timestamp with time zone)`                                                                                                                                                                                                                        | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_list_suspension_requests(p_token text, p_after_id uuid, p_page_size integer)`                                                                                                                                                                                                          | `TABLE(request_id uuid, tenant_id uuid, tenant_name text, reason_code text, created_at timestamp with time zone, status text)`                                                                                                                                                                                                                              | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_list_tenants(p_token text, p_status text, p_after_id uuid, p_page_size integer)`                                                                                                                                                                                                       | `TABLE(id uuid, name text, legal_name text, slug text, employee_id_prefix text, status text, timezone text, suspended_at timestamp with time zone, created_at timestamp with time zone)`                                                                                                                                                                    | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_new_session(p_admin uuid, p_mfa timestamp with time zone, p_ip inet, p_ua text, p_absolute timestamp with time zone, OUT session_id uuid, OUT token text)`                                                                                                                             | `record`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `platform_otp_failure(p_admin uuid)`                                                                                                                                                                                                                                                             | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `platform_overview(p_token text)`                                                                                                                                                                                                                                                                | `TABLE(id uuid, name text, status text, created_at timestamp with time zone, suspended_at timestamp with time zone, employees bigint, active_users bigint, last_sign_in_on date, open_requests bigint, first_admin_pending boolean, reissue_available_at timestamp with time zone)`                                                                         | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_pending_totp(p_token text)`                                                                                                                                                                                                                                                            | `TABLE(admin_id uuid, secret_ciphertext bytea, locked_until timestamp with time zone)`                                                                                                                                                                                                                                                                      | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_reactivate_tenant(p_token text, p_tenant_id uuid, p_reason text)`                                                                                                                                                                                                                      | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_record_sign_in_failure(p_admin_id uuid)`                                                                                                                                                                                                                                               | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_record_two_step_failure(p_token text)`                                                                                                                                                                                                                                                 | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_regenerate_recovery_codes(p_token text)`                                                                                                                                                                                                                                               | `text[]`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_reissue_first_admin_invitation(p_token text, p_tenant_id uuid)`                                                                                                                                                                                                                        | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_security_posture(p_token text)`                                                                                                                                                                                                                                                        | `TABLE(admins bigint, admins_with_two_step bigint, locked_admins bigint, failed_sign_ins_24h bigint)`                                                                                                                                                                                                                                                       | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_session(p_token text)`                                                                                                                                                                                                                                                                 | `TABLE(session_id uuid, admin_id uuid, email text, display_name text, two_step_verified boolean, authenticator_confirmed boolean, idle_expires_at timestamp with time zone, absolute_expires_at timestamp with time zone)`                                                                                                                                  | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_sign_in(p_assertion app.assertion, p_ip inet, p_user_agent text)`                                                                                                                                                                                                                      | `TABLE(session_token text, authenticator_confirmed boolean)`                                                                                                                                                                                                                                                                                                | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_sign_out(p_token text)`                                                                                                                                                                                                                                                                | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_start_totp_enrolment(p_token text, p_enrolment_code text, p_secret_ciphertext bytea, OUT outcome text, OUT locked_until timestamp with time zone)`                                                                                                                                     | `record`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_status_change_start(p_token text, p_tenant_id uuid, p_reason text, OUT s platform_sessions, OUT t tenants, OUT why text)`                                                                                                                                                              | `record`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `platform_suspend_tenant(p_token text, p_tenant_id uuid, p_reason text)`                                                                                                                                                                                                                         | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_suspension_decision_start(p_token text, p_request_id uuid, OUT s platform_sessions, OUT r company_suspension_requests)`                                                                                                                                                                | `record`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `platform_touch_session(p_token text)`                                                                                                                                                                                                                                                           | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `platform_two_step_context(p_token text)`                                                                                                                                                                                                                                                        | `TABLE(secret_ciphertext bytea, locked_until timestamp with time zone)`                                                                                                                                                                                                                                                                                     | definer  | acube_owner, acube_platform |                                                                                                                                                                                                                                                                                                                       |
| `pm_team_week(p_week date)`                                                                                                                                                                                                                                                                      | `TABLE(employee_id uuid, employee_code text, display_name text, week_status text, logged_hours numeric, leave_days numeric)`                                                                                                                                                                                                                                | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `policy_closed_through(p_area text)`                                                                                                                                                                                                                                                             | `date`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      | The last day of an area's closed periods in the bound company (IMP-152): for payroll-month areas, the last day of the latest regular payroll run approved or disbursed; otherwise null.                                                                                                                               |
| `policy_closed_through_of(p_tenant uuid, p_area text)`                                                                                                                                                                                                                                           | `date`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `policy_setting_lock_guard()`                                                                                                                                                                                                                                                                    | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `policy_setting_lock_row_guard()`                                                                                                                                                                                                                                                                | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `policy_setting_snapshot(p_tenant uuid, p_area text)`                                                                                                                                                                                                                                            | `jsonb`                                                                                                                                                                                                                                                                                                                                                     | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `policy_setting_version_on(p_area text, p_day date)`                                                                                                                                                                                                                                             | `jsonb`                                                                                                                                                                                                                                                                                                                                                     | definer  | acube_app, acube_owner      | The values of a policy settings area in force on a day in the bound company (IMP-152): the highest version dated on or before it, or the baseline.                                                                                                                                                                    |
| `project_hour_series(p_grain text, p_from date, p_to date)`                                                                                                                                                                                                                                      | `TABLE(project_id uuid, period_start date, approved_hours numeric, pending_hours numeric)`                                                                                                                                                                                                                                                                  | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `project_hour_totals()`                                                                                                                                                                                                                                                                          | `TABLE(project_id uuid, approved_hours numeric, billable_hours numeric, pending_hours numeric)`                                                                                                                                                                                                                                                             | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `project_hours_between(p_from date, p_to date)`                                                                                                                                                                                                                                                  | `TABLE(project_id uuid, approved_hours numeric, billable_hours numeric, pending_hours numeric)`                                                                                                                                                                                                                                                             | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `project_policy(p_tenant uuid)`                                                                                                                                                                                                                                                                  | `TABLE(weekly_hours numeric, leave_day_hours numeric, under_percent integer, over_percent integer, approval_wait_days integer, version integer)`                                                                                                                                                                                                            | invoker  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `project_settings_guard()`                                                                                                                                                                                                                                                                       | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `purge_consumed_assertions()`                                                                                                                                                                                                                                                                    | `integer`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `purge_stale_bindings()`                                                                                                                                                                                                                                                                         | `integer`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `rate_limit_hit(p_key bytea, p_window_seconds integer, OUT hit_count integer, OUT reset_at timestamp with time zone)`                                                                                                                                                                            | `record`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `rate_limit_peek(p_key bytea, OUT hit_count integer, OUT reset_at timestamp with time zone)`                                                                                                                                                                                                     | `record`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_auth, acube_owner     |                                                                                                                                                                                                                                                                                                                       |
| `rate_limit_purge(p_limit integer)`                                                                                                                                                                                                                                                              | `integer`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner, acube_worker   |                                                                                                                                                                                                                                                                                                                       |
| `recheck_invitee_grants(p_tenant uuid, p_user uuid, p_invitation uuid)`                                                                                                                                                                                                                          | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `record_leave_refusal()`                                                                                                                                                                                                                                                                         | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `record_policy_setting_version()`                                                                                                                                                                                                                                                                | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `record_refusal(p_operation text, p_reason text, p_target uuid, p_role uuid, p_request uuid)`                                                                                                                                                                                                    | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `record_totp_failure(p_tenant uuid, p_user uuid)`                                                                                                                                                                                                                                                | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `records_manage_covers(p_branch_id uuid)`                                                                                                                                                                                                                                                        | `boolean`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `reimbursement_claim_write()`                                                                                                                                                                                                                                                                    | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `reimbursement_paid_period(p_claim uuid)`                                                                                                                                                                                                                                                        | `date`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `reject_change()`                                                                                                                                                                                                                                                                                | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `require_active_branch(p_tenant uuid, p_branch_id uuid)`                                                                                                                                                                                                                                         | `void`                                                                                                                                                                                                                                                                                                                                                      | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `require_parameter(p_key text)`                                                                                                                                                                                                                                                                  | `integer`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `reset_platform_admin_password(p_admin_id uuid, p_password_hash text)`                                                                                                                                                                                                                           | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `resource_planner_month(p_month date)`                                                                                                                                                                                                                                                           | `TABLE(employee_id uuid, employee_code text, display_name text, designation text, branch_id uuid, department_id uuid, joining_date date, exit_date date, project_id uuid, project_code text, project_name text, client_name text, billable boolean, weighted_percent numeric)`                                                                              | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `restricted_for_role(p_tenant uuid, p_actor uuid, p_role uuid)`                                                                                                                                                                                                                                  | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `retire_assertion_key(p_kid text)`                                                                                                                                                                                                                                                               | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `retire_mailer_key(p_kid text)`                                                                                                                                                                                                                                                                  | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `revoke_on_password_change()`                                                                                                                                                                                                                                                                    | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `rights_protected(p_user uuid)`                                                                                                                                                                                                                                                                  | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `role_change_triggers(p_tenant uuid, p_role uuid, p_added jsonb, p_set jsonb)`                                                                                                                                                                                                                   | `text[]`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `role_matches_default(p_tenant uuid, p_role uuid, p_key text)`                                                                                                                                                                                                                                   | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `role_pairs(p_tenant uuid, p_role uuid)`                                                                                                                                                                                                                                                         | `jsonb`                                                                                                                                                                                                                                                                                                                                                     | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `second_admin_pending_account_ok(p_tenant uuid, p_user uuid, p_email text)`                                                                                                                                                                                                                      | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `set_platform_admin_status(p_admin_id uuid, p_status text)`                                                                                                                                                                                                                                      | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `set_updated_at()`                                                                                                                                                                                                                                                                               | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `settlement_calendar(p_employee uuid, p_from date, p_to date)`                                                                                                                                                                                                                                   | `TABLE(weekly_off smallint[], holidays date[])`                                                                                                                                                                                                                                                                                                             | definer  | acube_app, acube_owner      | An employee's working calendar for settlement due dates (IMP-125): the company's weekly offs and the published company and branch holidays; to payroll, HR covering the employee and the employee.                                                                                                                    |
| `settlement_earned_leave(p_employee uuid, p_code text, p_year integer)`                                                                                                                                                                                                                          | `numeric`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      | An employee's balance of a leave type in a year, for the settlement's leave encashment (IMP-125, IMP-154): the entitlement up to the LWD (monthly accrual and days carried in) plus adjustments less approved leave. To payroll and HR covering the employee.                                                         |
| `settlement_row()`                                                                                                                                                                                                                                                                               | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `shift_assignment_guard()`                                                                                                                                                                                                                                                                       | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `shift_crosses_window(p_start time without time zone, p_end time without time zone, p_from time without time zone, p_to time without time zone)`                                                                                                                                                 | `boolean`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 | Whether a shift overlaps a daily window, either crossing midnight (IMP-146).                                                                                                                                                                                                                                          |
| `stamp_attendance_punch()`                                                                                                                                                                                                                                                                       | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `start_account_action(p_operation text, p_target uuid, p_action text, p_change jsonb)`                                                                                                                                                                                                           | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `start_clearance(c two_step_challenges, p_totp_epoch bigint, p_session_token text)`                                                                                                                                                                                                              | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `start_containment(p_operation text, p_target uuid, p_action text)`                                                                                                                                                                                                                              | `app.action_outcome`                                                                                                                                                                                                                                                                                                                                        | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `structure_manage_all()`                                                                                                                                                                                                                                                                         | `boolean`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `suspend_company(p_tenant uuid, p_admin uuid, p_details jsonb)`                                                                                                                                                                                                                                  | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `tax_declaration_snapshot()`                                                                                                                                                                                                                                                                     | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `tax_declaration_window_write()`                                                                                                                                                                                                                                                                 | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `tax_declaration_write()`                                                                                                                                                                                                                                                                        | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `tax_proof_check()`                                                                                                                                                                                                                                                                              | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `tax_proof_declared(p_employee uuid, p_year integer, p_section text)`                                                                                                                                                                                                                            | `numeric`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_app, acube_owner      | The declared amount of a proof section in the employee's latest submission of the tax year; nil without one or under the new regime (IMP-137).                                                                                                                                                                        |
| `tax_proof_file_guard()`                                                                                                                                                                                                                                                                         | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `tax_proof_guard()`                                                                                                                                                                                                                                                                              | `trigger`                                                                                                                                                                                                                                                                                                                                                   | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `tax_proof_log()`                                                                                                                                                                                                                                                                                | `trigger`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `tax_year_payroll_closed(p_year integer)`                                                                                                                                                                                                                                                        | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_app, acube_owner      | Whether the tax year's March regular run is approved or paid, after which its tax proofs no longer change (IMP-137).                                                                                                                                                                                                  |
| `token_hash(p_token text)`                                                                                                                                                                                                                                                                       | `bytea`                                                                                                                                                                                                                                                                                                                                                     | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `unlock_policy_setting(p_area text, p_reason text)`                                                                                                                                                                                                                                              | `text`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_app, acube_owner      | Unlocks a policy settings area of the bound company with a reason (IMP-152): unlocked or not_locked; audited policy_setting.unlocked. All-branch organization.settings.manage.                                                                                                                                        |
| `use_clearance_token(a clearance_attempts, p_kind text, p_token text)`                                                                                                                                                                                                                           | `email_verification_tokens`                                                                                                                                                                                                                                                                                                                                 | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `user_access_ended(p_tenant uuid, p_user uuid)`                                                                                                                                                                                                                                                  | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `user_assignment_covers(p_tenant uuid, p_user uuid, p_all boolean, p_branches uuid[])`                                                                                                                                                                                                           | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `user_employee_branch(p_tenant uuid, p_user uuid)`                                                                                                                                                                                                                                               | `uuid`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `user_has_use(p_tenant uuid, p_user uuid, p_code text)`                                                                                                                                                                                                                                          | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `user_is_privileged(p_tenant uuid, p_user uuid)`                                                                                                                                                                                                                                                 | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `user_may_assign_code(p_tenant uuid, p_user uuid, p_code text)`                                                                                                                                                                                                                                  | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `user_may_assign_role(p_tenant uuid, p_user uuid, p_role uuid)`                                                                                                                                                                                                                                  | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `users_with_two_step(p_users uuid[])`                                                                                                                                                                                                                                                            | `SETOF uuid`                                                                                                                                                                                                                                                                                                                                                | definer  | acube_app, acube_owner      |                                                                                                                                                                                                                                                                                                                       |
| `valid_decision_reason(p_reason text)`                                                                                                                                                                                                                                                           | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `valid_password_hash(p_hash text)`                                                                                                                                                                                                                                                               | `boolean`                                                                                                                                                                                                                                                                                                                                                   | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `verify_assertion(p_a app.assertion, p_purpose text, p_sub uuid, p_ctx text, p_step_required boolean, OUT ok boolean, OUT step bigint)`                                                                                                                                                          | `record`                                                                                                                                                                                                                                                                                                                                                    | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `void_second_admin_request(p_request uuid, p_cause text)`                                                                                                                                                                                                                                        | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `write_audit(p_tenant uuid, p_actor_type text, p_actor uuid, p_action text, p_entity_type text, p_entity uuid, p_details jsonb)`                                                                                                                                                                 | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `write_employee_contact(p_tenant uuid, p_employee uuid, p_fields jsonb, p_allowed text[])`                                                                                                                                                                                                       | `employees`                                                                                                                                                                                                                                                                                                                                                 | invoker  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `write_platform_audit(p_admin uuid, p_action text, p_tenant uuid, p_details jsonb)`                                                                                                                                                                                                              | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
| `write_unauthenticated_audit(p_tenant uuid, p_action text, p_user uuid, p_request_id text)`                                                                                                                                                                                                      | `void`                                                                                                                                                                                                                                                                                                                                                      | definer  | acube_owner                 |                                                                                                                                                                                                                                                                                                                       |
