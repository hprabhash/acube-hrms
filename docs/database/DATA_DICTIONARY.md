# Data Dictionary

- **Date:** 2026-12-05
- **Status:** For review (Prompt 04)
- **Generated** from the PostgreSQL 19 catalog after applying `db/migrations`, by `db/scripts/generate-data-dictionary.sh`. Regenerate after every migration; do not edit the tables by hand.
- **Data classes** follow [NON_FUNCTIONAL_REQUIREMENTS.md](../product/NON_FUNCTIONAL_REQUIREMENTS.md).

## Conventions

| Rule            | Applied as                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Identifiers     | `uuid` primary keys from `uuidv7()` (time-ordered; built into PostgreSQL 18 and later)                                                      |
| Tenancy         | `tenant_id` on every tenant table, `UNIQUE (tenant_id, id)`, composite foreign keys, row-level security policy `tenant_isolation` (ADR-008) |
| Instants        | `timestamptz`, columns end in `_at` or `_until`                                                                                             |
| Business dates  | `date`, columns end in `_date`, or `effective_from` / `effective_to`                                                                        |
| Money and hours | `numeric`; no floating-point columns (checked by `db/tests/01_schema_rules.sql`)                                                            |
| Statuses        | `text` with a `CHECK` list, so values are visible and changed only by migration                                                             |
| Deletion        | No blanket soft delete. Records that matter for history use a status; audit tables are append-only                                          |
| Secrets         | Only hashes of tokens and passwords; bank account numbers and TOTP secrets are application-encrypted `bytea`                                |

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

| Column               | Type                       | Null | Default          |
| -------------------- | -------------------------- | ---- | ---------------- |
| `id`                 | `uuid`                     | no   | `uuidv7()`       |
| `name`               | `text`                     | no   |                  |
| `legal_name`         | `text`                     | yes  |                  |
| `slug`               | `text`                     | no   |                  |
| `employee_id_prefix` | `text`                     | no   |                  |
| `status`             | `text`                     | no   | `'active'::text` |
| `timezone`           | `text`                     | no   |                  |
| `suspended_at`       | `timestamp with time zone` | yes  |                  |
| `created_at`         | `timestamp with time zone` | no   | `now()`          |
| `updated_at`         | `timestamp with time zone` | no   | `now()`          |

Constraints and indexes:

- Unique: `UNIQUE (employee_id_prefix)`
- Unique: `UNIQUE (slug)`
- Check: `CHECK (((length(btrim(legal_name)) >= 1) AND (length(btrim(legal_name)) <= 300)))`
- Check: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Check: `CHECK (((length(timezone) >= 1) AND (length(timezone) <= 64)))`
- Check: `CHECK (((slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text) AND (length(slug) <= 63)))`
- Check: `CHECK (((status = 'suspended'::text) = (suspended_at IS NOT NULL)))`
- Check: `CHECK ((employee_id_prefix ~ '^[A-Z][A-Z0-9]{1,9}$'::text))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text])))`

### `platform_users`

Platform administrators. Separate from tenant users (X-14).

- **Row-level security:** no (platform or pre-tenant table)
- **Data class:** Sensitive

| Column                   | Type                       | Null | Default          |
| ------------------------ | -------------------------- | ---- | ---------------- |
| `id`                     | `uuid`                     | no   | `uuidv7()`       |
| `email`                  | `text`                     | no   |                  |
| `display_name`           | `text`                     | no   |                  |
| `password_hash`          | `text`                     | yes  |                  |
| `totp_secret_ciphertext` | `bytea`                    | yes  |                  |
| `status`                 | `text`                     | no   | `'active'::text` |
| `created_at`             | `timestamp with time zone` | no   | `now()`          |
| `updated_at`             | `timestamp with time zone` | no   | `now()`          |

Constraints and indexes:

- Check: `CHECK (((email ~~ '%_@_%'::text) AND (length(email) <= 320)))`
- Check: `CHECK (((length(btrim(display_name)) >= 1) AND (length(btrim(display_name)) <= 200)))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'disabled'::text])))`
- Index: `btree (lower(email))`

### `platform_sessions`

- **Row-level security:** no (platform or pre-tenant table)
- **Data class:** Personal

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

- Foreign key: `FOREIGN KEY (platform_user_id) REFERENCES platform_users(id) ON DELETE CASCADE`
- Unique: `UNIQUE (token_hash)`
- Check: `CHECK ((length(user_agent) <= 512))`
- Index: `btree (platform_user_id)`

### `platform_audit_events`

- **Row-level security:** no (platform or pre-tenant table)
- **Data class:** Personal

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

- Foreign key: `FOREIGN KEY (platform_user_id) REFERENCES platform_users(id)`
- Foreign key: `FOREIGN KEY (target_tenant_id) REFERENCES tenants(id)`
- Check: `CHECK ((action ~ '^[a-z_]+(\.[a-z_]+)+$'::text))`
- Check: `CHECK ((length(request_id) <= 100))`
- Index: `btree (target_tenant_id, occurred_at DESC)`
- Index: `btree (occurred_at DESC)`

### `organization_settings`

Per-organization security settings; defaults approved under BR-SEC-001.

- **Row-level security:** yes
- **Data class:** Internal

| Column                            | Type                       | Null | Default |
| --------------------------------- | -------------------------- | ---- | ------- |
| `tenant_id`                       | `uuid`                     | no   |         |
| `password_min_length`             | `integer`                  | no   | `12`    |
| `lockout_threshold`               | `integer`                  | no   | `5`     |
| `lockout_window_minutes`          | `integer`                  | no   | `15`    |
| `lockout_duration_minutes`        | `integer`                  | no   | `15`    |
| `otp_max_attempts`                | `integer`                  | no   | `3`     |
| `otp_lock_minutes`                | `integer`                  | no   | `15`    |
| `idle_timeout_privileged_minutes` | `integer`                  | no   | `30`    |
| `idle_timeout_minutes`            | `integer`                  | no   | `480`   |
| `absolute_session_hours`          | `integer`                  | no   | `12`    |
| `keep_signed_in_days`             | `integer`                  | no   | `30`    |
| `trusted_device_days`             | `integer`                  | no   | `30`    |
| `updated_at`                      | `timestamp with time zone` | no   | `now()` |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check: `CHECK (((password_min_length >= 12) AND (password_min_length <= 128)))`
- Check: `CHECK ((absolute_session_hours > 0))`
- Check: `CHECK ((idle_timeout_minutes > 0))`
- Check: `CHECK ((idle_timeout_privileged_minutes > 0))`
- Check: `CHECK ((keep_signed_in_days >= 0))`
- Check: `CHECK ((lockout_duration_minutes > 0))`
- Check: `CHECK ((lockout_threshold > 0))`
- Check: `CHECK ((lockout_window_minutes > 0))`
- Check: `CHECK ((otp_lock_minutes > 0))`
- Check: `CHECK ((otp_max_attempts > 0))`
- Check: `CHECK ((trusted_device_days >= 0))`

### `employee_id_sequences`

- **Row-level security:** yes
- **Data class:** Internal

| Column       | Type      | Null | Default |
| ------------ | --------- | ---- | ------- |
| `tenant_id`  | `uuid`    | no   |         |
| `next_value` | `integer` | no   | `1`     |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Check: `CHECK (((next_value >= 1) AND (next_value <= 1000000)))`

## Organization

### `branches`

- **Row-level security:** yes
- **Data class:** Internal

| Column       | Type                       | Null | Default          |
| ------------ | -------------------------- | ---- | ---------------- |
| `id`         | `uuid`                     | no   | `uuidv7()`       |
| `tenant_id`  | `uuid`                     | no   |                  |
| `code`       | `text`                     | no   |                  |
| `name`       | `text`                     | no   |                  |
| `city`       | `text`                     | yes  |                  |
| `state`      | `text`                     | yes  |                  |
| `status`     | `text`                     | no   | `'active'::text` |
| `created_at` | `timestamp with time zone` | no   | `now()`          |
| `updated_at` | `timestamp with time zone` | no   | `now()`          |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Unique: `UNIQUE (tenant_id, code)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Check: `CHECK ((code ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'::text))`
- Check: `CHECK ((length(city) <= 100))`
- Check: `CHECK ((length(state) <= 100))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))`

### `departments`

- **Row-level security:** yes
- **Data class:** Internal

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, parent_department_id) REFERENCES departments(tenant_id, id)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Check: `CHECK ((parent_department_id IS DISTINCT FROM id))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))`
- Index: `btree (tenant_id, parent_department_id)`
- Index: `btree (tenant_id, lower(name))`

### `designations`

- **Row-level security:** yes
- **Data class:** Internal

| Column       | Type                       | Null | Default          |
| ------------ | -------------------------- | ---- | ---------------- |
| `id`         | `uuid`                     | no   | `uuidv7()`       |
| `tenant_id`  | `uuid`                     | no   |                  |
| `name`       | `text`                     | no   |                  |
| `status`     | `text`                     | no   | `'active'::text` |
| `created_at` | `timestamp with time zone` | no   | `now()`          |
| `updated_at` | `timestamp with time zone` | no   | `now()`          |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))`
- Index: `btree (tenant_id, lower(name))`

### `holiday_calendars`

- **Row-level security:** yes
- **Data class:** Internal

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)`
- Unique: `UNIQUE (tenant_id, id)`
- Unique: `UNIQUE NULLS NOT DISTINCT (tenant_id, branch_id, year)`
- Check: `CHECK (((status = 'published'::text) = (published_at IS NOT NULL)))`
- Check: `CHECK (((year >= 2000) AND (year <= 2100)))`
- Check: `CHECK ((status = ANY (ARRAY['draft'::text, 'published'::text])))`

### `holidays`

- **Row-level security:** yes
- **Data class:** Internal

| Column                | Type                       | Null | Default    |
| --------------------- | -------------------------- | ---- | ---------- |
| `id`                  | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`           | `uuid`                     | no   |            |
| `holiday_calendar_id` | `uuid`                     | no   |            |
| `holiday_date`        | `date`                     | no   |            |
| `name`                | `text`                     | no   |            |
| `created_at`          | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, holiday_calendar_id) REFERENCES holiday_calendars(tenant_id, id) ON DELETE CASCADE`
- Unique: `UNIQUE (holiday_calendar_id, holiday_date)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Index: `btree (tenant_id, holiday_date)`

## Identity and access

### `users`

Tenant user accounts. Email is unique across the platform, case-insensitively (BR-AUTH-004).

- **Row-level security:** yes
- **Data class:** Personal

| Column         | Type                       | Null | Default           |
| -------------- | -------------------------- | ---- | ----------------- |
| `id`           | `uuid`                     | no   | `uuidv7()`        |
| `tenant_id`    | `uuid`                     | no   |                   |
| `email`        | `text`                     | no   |                   |
| `display_name` | `text`                     | no   |                   |
| `status`       | `text`                     | no   | `'invited'::text` |
| `disabled_at`  | `timestamp with time zone` | yes  |                   |
| `created_at`   | `timestamp with time zone` | no   | `now()`           |
| `updated_at`   | `timestamp with time zone` | no   | `now()`           |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((email ~~ '%_@_%'::text) AND (length(email) <= 320)))`
- Check: `CHECK (((length(btrim(display_name)) >= 1) AND (length(btrim(display_name)) <= 200)))`
- Check: `CHECK (((status = 'disabled'::text) = (disabled_at IS NOT NULL)))`
- Check: `CHECK ((status = ANY (ARRAY['invited'::text, 'active'::text, 'disabled'::text])))`
- Index: `btree (lower(email))`

### `password_credentials`

Argon2id password hashes and lockout counters (ADR-007, BR-SEC-001).

- **Row-level security:** yes
- **Data class:** Sensitive

| Column            | Type                       | Null | Default |
| ----------------- | -------------------------- | ---- | ------- |
| `user_id`         | `uuid`                     | no   |         |
| `tenant_id`       | `uuid`                     | no   |         |
| `password_hash`   | `text`                     | no   |         |
| `changed_at`      | `timestamp with time zone` | no   | `now()` |
| `failed_attempts` | `integer`                  | no   | `0`     |
| `first_failed_at` | `timestamp with time zone` | yes  |         |
| `locked_until`    | `timestamp with time zone` | yes  |         |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Check: `CHECK ((failed_attempts >= 0))`
- Check: `CHECK ((password_hash ~~ '$argon2id$%'::text))`

### `external_identities`

- **Row-level security:** yes
- **Data class:** Personal

| Column          | Type                       | Null | Default    |
| --------------- | -------------------------- | ---- | ---------- |
| `id`            | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`     | `uuid`                     | no   |            |
| `user_id`       | `uuid`                     | no   |            |
| `issuer`        | `text`                     | no   |            |
| `subject`       | `text`                     | no   |            |
| `email_at_link` | `text`                     | yes  |            |
| `linked_at`     | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Unique: `UNIQUE (issuer, subject)`
- Unique: `UNIQUE (tenant_id, id)`
- Unique: `UNIQUE (tenant_id, user_id, issuer)`
- Check: `CHECK (((length(subject) >= 1) AND (length(subject) <= 255)))`
- Check: `CHECK ((issuer ~~ 'https://%'::text))`
- Check: `CHECK ((length(email_at_link) <= 320))`

### `sessions`

Server-side sessions. Only a hash of the cookie token is stored (ADR-007).

- **Row-level security:** yes
- **Data class:** Personal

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Unique: `UNIQUE (tenant_id, id)`
- Unique: `UNIQUE (token_hash)`
- Check: `CHECK ((absolute_expires_at > created_at))`
- Check: `CHECK ((length(user_agent) <= 512))`
- Index: `btree (tenant_id, user_id) WHERE (revoked_at IS NULL)`

### `mfa_totp_factors`

- **Row-level security:** yes
- **Data class:** Sensitive

| Column              | Type                       | Null | Default |
| ------------------- | -------------------------- | ---- | ------- |
| `user_id`           | `uuid`                     | no   |         |
| `tenant_id`         | `uuid`                     | no   |         |
| `secret_ciphertext` | `bytea`                    | no   |         |
| `confirmed_at`      | `timestamp with time zone` | yes  |         |
| `created_at`        | `timestamp with time zone` | no   | `now()` |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`

### `mfa_recovery_codes`

- **Row-level security:** yes
- **Data class:** Sensitive

| Column       | Type                       | Null | Default    |
| ------------ | -------------------------- | ---- | ---------- |
| `id`         | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`  | `uuid`                     | no   |            |
| `user_id`    | `uuid`                     | no   |            |
| `code_hash`  | `bytea`                    | no   |            |
| `used_at`    | `timestamp with time zone` | yes  |            |
| `created_at` | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Unique: `UNIQUE (tenant_id, id)`
- Unique: `UNIQUE (user_id, code_hash)`

### `trusted_devices`

- **Row-level security:** yes
- **Data class:** Personal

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Unique: `UNIQUE (tenant_id, id)`
- Unique: `UNIQUE (token_hash)`
- Check: `CHECK ((expires_at > created_at))`
- Index: `btree (tenant_id, user_id)`

### `invitations`

Invitation links for provisioned users (BR-AUTH-001, BR-AUTH-003).

- **Row-level security:** yes
- **Data class:** Personal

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, invited_by_user_id) REFERENCES users(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Unique: `UNIQUE (tenant_id, id)`
- Unique: `UNIQUE (token_hash)`
- Check: `CHECK (((accepted_at IS NULL) OR (revoked_at IS NULL)))`
- Check: `CHECK ((expires_at > created_at))`
- Index: `btree (tenant_id, user_id)`

### `password_reset_tokens`

- **Row-level security:** yes
- **Data class:** Personal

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Unique: `UNIQUE (tenant_id, id)`
- Unique: `UNIQUE (token_hash)`
- Check: `CHECK ((expires_at > created_at))`
- Index: `btree (tenant_id, user_id)`

### `oidc_sign_in_flows`

- **Row-level security:** no (platform or pre-tenant table)
- **Data class:** Internal

| Column                     | Type                       | Null | Default    |
| -------------------------- | -------------------------- | ---- | ---------- |
| `id`                       | `uuid`                     | no   | `uuidv7()` |
| `state_hash`               | `bytea`                    | no   |            |
| `nonce_hash`               | `bytea`                    | no   |            |
| `pkce_verifier_ciphertext` | `bytea`                    | no   |            |
| `purpose`                  | `text`                     | no   |            |
| `invitation_token_hash`    | `bytea`                    | yes  |            |
| `linking_session_id`       | `uuid`                     | yes  |            |
| `created_at`               | `timestamp with time zone` | no   | `now()`    |
| `expires_at`               | `timestamp with time zone` | no   |            |

Constraints and indexes:

- Unique: `UNIQUE (state_hash)`
- Check: `CHECK (((purpose = 'accept_invitation'::text) = (invitation_token_hash IS NOT NULL)))`
- Check: `CHECK (((purpose = 'link_identity'::text) = (linking_session_id IS NOT NULL)))`
- Check: `CHECK ((expires_at > created_at))`
- Check: `CHECK ((purpose = ANY (ARRAY['sign_in'::text, 'accept_invitation'::text, 'link_identity'::text])))`
- Index: `btree (expires_at)`

### `roles`

- **Row-level security:** yes
- **Data class:** Internal

| Column       | Type                       | Null | Default    |
| ------------ | -------------------------- | ---- | ---------- |
| `id`         | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`  | `uuid`                     | no   |            |
| `key`        | `text`                     | no   |            |
| `name`       | `text`                     | no   |            |
| `is_system`  | `boolean`                  | no   | `false`    |
| `created_at` | `timestamp with time zone` | no   | `now()`    |
| `updated_at` | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Unique: `UNIQUE (tenant_id, id)`
- Unique: `UNIQUE (tenant_id, key)`
- Check: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 100)))`
- Check: `CHECK ((key ~ '^[a-z][a-z_]{1,49}$'::text))`

### `role_permissions`

- **Row-level security:** yes
- **Data class:** Internal

| Column            | Type   | Null | Default |
| ----------------- | ------ | ---- | ------- |
| `tenant_id`       | `uuid` | no   |         |
| `role_id`         | `uuid` | no   |         |
| `permission_code` | `text` | no   |         |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, role_id) REFERENCES roles(tenant_id, id) ON DELETE CASCADE`
- Check: `CHECK ((permission_code ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'::text))`
- Index: `btree (tenant_id, role_id)`

### `user_roles`

Role assignments. Branch access is explicit: all_branches or rows in user_role_branches (ORG-008).

- **Row-level security:** yes
- **Data class:** Internal

| Column         | Type                       | Null | Default    |
| -------------- | -------------------------- | ---- | ---------- |
| `id`           | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`    | `uuid`                     | no   |            |
| `user_id`      | `uuid`                     | no   |            |
| `role_id`      | `uuid`                     | no   |            |
| `all_branches` | `boolean`                  | no   | `false`    |
| `created_at`   | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, role_id) REFERENCES roles(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Unique: `UNIQUE (tenant_id, id)`
- Unique: `UNIQUE (tenant_id, user_id, role_id)`
- Index: `btree (tenant_id, role_id)`

### `user_role_branches`

- **Row-level security:** yes
- **Data class:** Internal

| Column         | Type   | Null | Default |
| -------------- | ------ | ---- | ------- |
| `tenant_id`    | `uuid` | no   |         |
| `user_role_id` | `uuid` | no   |         |
| `branch_id`    | `uuid` | no   |         |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, user_role_id) REFERENCES user_roles(tenant_id, id) ON DELETE CASCADE`
- Index: `btree (tenant_id, branch_id)`
- Index: `btree (tenant_id, user_role_id)`

## People

### `employees`

Employee records. employee_code is unique across the platform (BR-AUTH-004) and issued by app.next_employee_code().

- **Row-level security:** yes
- **Data class:** Personal

| Column           | Type                       | Null | Default          |
| ---------------- | -------------------------- | ---- | ---------------- |
| `id`             | `uuid`                     | no   | `uuidv7()`       |
| `tenant_id`      | `uuid`                     | no   |                  |
| `user_id`        | `uuid`                     | yes  |                  |
| `employee_code`  | `text`                     | no   |                  |
| `first_name`     | `text`                     | no   |                  |
| `middle_name`    | `text`                     | yes  |                  |
| `last_name`      | `text`                     | no   |                  |
| `preferred_name` | `text`                     | yes  |                  |
| `work_email`     | `text`                     | yes  |                  |
| `mobile_phone`   | `text`                     | yes  |                  |
| `birth_date`     | `date`                     | yes  |                  |
| `joining_date`   | `date`                     | no   |                  |
| `status`         | `text`                     | no   | `'active'::text` |
| `exit_date`      | `date`                     | yes  |                  |
| `created_at`     | `timestamp with time zone` | no   | `now()`          |
| `updated_at`     | `timestamp with time zone` | no   | `now()`          |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id)`
- Unique: `UNIQUE (tenant_id, id)`
- Unique: `UNIQUE (tenant_id, user_id)`
- Check: `CHECK (((birth_date IS NULL) OR (birth_date < joining_date)))`
- Check: `CHECK (((exit_date IS NULL) OR (exit_date >= joining_date)))`
- Check: `CHECK (((length(btrim(first_name)) >= 1) AND (length(btrim(first_name)) <= 100)))`
- Check: `CHECK (((length(btrim(last_name)) >= 1) AND (length(btrim(last_name)) <= 100)))`
- Check: `CHECK (((status = 'exited'::text) = (exit_date IS NOT NULL)))`
- Check: `CHECK (((work_email ~~ '%_@_%'::text) AND (length(work_email) <= 320)))`
- Check: `CHECK ((employee_code ~ '^[A-Z][A-Z0-9]{1,9}-[0-9]{6}$'::text))`
- Check: `CHECK ((length(middle_name) <= 100))`
- Check: `CHECK ((length(preferred_name) <= 100))`
- Check: `CHECK ((mobile_phone ~ '^\+?[0-9 ()-]{6,20}$'::text))`
- Check: `CHECK ((status = ANY (ARRAY['probation'::text, 'active'::text, 'on_notice'::text, 'exited'::text])))`
- Index: `btree (tenant_id, lower(last_name), lower(first_name))`
- Index: `btree (tenant_id, status)`
- Index: `btree (employee_code)`

### `employee_positions`

- **Row-level security:** yes
- **Data class:** Personal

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, department_id) REFERENCES departments(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, designation_id) REFERENCES designations(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, reporting_manager_id) REFERENCES employees(tenant_id, id)`
- Unique: `UNIQUE (tenant_id, id)`
- Exclusion: `EXCLUDE USING gist (tenant_id WITH =, employee_id WITH =, daterange(effective_from, effective_to, '[)'::text) WITH &&)`
- Check: `CHECK (((effective_to IS NULL) OR (effective_to > effective_from)))`
- Check: `CHECK ((reporting_manager_id IS DISTINCT FROM employee_id))`
- Index: `btree (tenant_id, branch_id) WHERE (effective_to IS NULL)`
- Index: `btree (tenant_id, department_id)`
- Index: `btree (tenant_id, designation_id)`
- Index: `btree (tenant_id, reporting_manager_id) WHERE (effective_to IS NULL)`

### `employee_bank_accounts`

Sensitive. Account numbers are stored only as application-encrypted ciphertext.

- **Row-level security:** yes
- **Data class:** Sensitive

| Column                      | Type                       | Null | Default    |
| --------------------------- | -------------------------- | ---- | ---------- |
| `id`                        | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`                 | `uuid`                     | no   |            |
| `employee_id`               | `uuid`                     | no   |            |
| `account_holder_name`       | `text`                     | no   |            |
| `account_number_ciphertext` | `bytea`                    | no   |            |
| `account_number_last4`      | `text`                     | no   |            |
| `ifsc`                      | `text`                     | no   |            |
| `is_primary`                | `boolean`                  | no   | `false`    |
| `verified_at`               | `timestamp with time zone` | yes  |            |
| `created_at`                | `timestamp with time zone` | no   | `now()`    |
| `updated_at`                | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((length(btrim(account_holder_name)) >= 1) AND (length(btrim(account_holder_name)) <= 200)))`
- Check: `CHECK ((account_number_last4 ~ '^[0-9]{4}$'::text))`
- Check: `CHECK ((ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'::text))`
- Index: `btree (tenant_id, employee_id)`
- Index: `btree (tenant_id, employee_id) WHERE is_primary`

### `files`

- **Row-level security:** yes
- **Data class:** Personal (contents may be Sensitive)

| Column                | Type                       | Null | Default           |
| --------------------- | -------------------------- | ---- | ----------------- |
| `id`                  | `uuid`                     | no   | `uuidv7()`        |
| `tenant_id`           | `uuid`                     | no   |                   |
| `object_key`          | `text`                     | no   |                   |
| `purpose`             | `text`                     | no   |                   |
| `original_name`       | `text`                     | no   |                   |
| `content_type`        | `text`                     | no   |                   |
| `size_bytes`          | `bigint`                   | no   |                   |
| `checksum_sha256`     | `bytea`                    | yes  |                   |
| `status`              | `text`                     | no   | `'pending'::text` |
| `uploaded_by_user_id` | `uuid`                     | yes  |                   |
| `created_at`          | `timestamp with time zone` | no   | `now()`           |
| `updated_at`          | `timestamp with time zone` | no   | `now()`           |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, uploaded_by_user_id) REFERENCES users(tenant_id, id)`
- Unique: `UNIQUE (object_key)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((length(content_type) >= 3) AND (length(content_type) <= 255)))`
- Check: `CHECK (((length(original_name) >= 1) AND (length(original_name) <= 255)))`
- Check: `CHECK ((object_key ~~ 'tenants/%'::text))`
- Check: `CHECK ((object_key ~~ (('tenants/'::text \|\| (tenant_id)::text) \|\| '/%'::text)))`
- Check: `CHECK ((octet_length(checksum_sha256) = 32))`
- Check: `CHECK ((purpose ~ '^[a-z][a-z_]{1,49}$'::text))`
- Check: `CHECK ((size_bytes >= 0))`
- Check: `CHECK ((status = ANY (ARRAY['pending'::text, 'ready'::text, 'rejected'::text, 'deleted'::text])))`
- Index: `btree (tenant_id, uploaded_by_user_id)`

### `employee_documents`

- **Row-level security:** yes
- **Data class:** Personal (contents may be Sensitive)

| Column          | Type                       | Null | Default    |
| --------------- | -------------------------- | ---- | ---------- |
| `id`            | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`     | `uuid`                     | no   |            |
| `employee_id`   | `uuid`                     | no   |            |
| `file_id`       | `uuid`                     | no   |            |
| `document_type` | `text`                     | no   |            |
| `created_at`    | `timestamp with time zone` | no   | `now()`    |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, file_id) REFERENCES files(tenant_id, id)`
- Unique: `UNIQUE (tenant_id, file_id)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK ((document_type ~ '^[a-z][a-z_]{1,49}$'::text))`
- Index: `btree (tenant_id, employee_id)`

## Approvals and projects

### `approval_requests`

Generic approval requests. subject_id points to the owning module's record; that module checks it.

- **Row-level security:** yes
- **Data class:** Internal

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, requested_by_user_id) REFERENCES users(tenant_id, id)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((status = 'pending'::text) = (decided_at IS NULL)))`
- Check: `CHECK ((request_type ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'::text))`
- Check: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))`
- Index: `btree (tenant_id, requested_by_user_id, submitted_at DESC)`
- Index: `btree (tenant_id, request_type, subject_id) WHERE (status = 'pending'::text)`

### `approval_steps`

- **Row-level security:** yes
- **Data class:** Internal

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, approver_user_id) REFERENCES users(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, decided_by_user_id) REFERENCES users(tenant_id, id)`
- Unique: `UNIQUE (approval_request_id, step_number)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((status = 'pending'::text) = (decided_at IS NULL)))`
- Check: `CHECK (((status = ANY (ARRAY['pending'::text, 'skipped'::text])) OR (decided_by_user_id IS NOT NULL)))`
- Check: `CHECK (((step_number >= 1) AND (step_number <= 20)))`
- Check: `CHECK ((length(comment) <= 2000))`
- Check: `CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'skipped'::text])))`
- Index: `btree (tenant_id, decided_by_user_id) WHERE (decided_by_user_id IS NOT NULL)`
- Index: `btree (tenant_id, approver_user_id) WHERE (status = 'pending'::text)`
- Index: `btree (tenant_id, approval_request_id)`

### `clients`

- **Row-level security:** yes
- **Data class:** Internal

| Column       | Type                       | Null | Default          |
| ------------ | -------------------------- | ---- | ---------------- |
| `id`         | `uuid`                     | no   | `uuidv7()`       |
| `tenant_id`  | `uuid`                     | no   |                  |
| `code`       | `text`                     | no   |                  |
| `name`       | `text`                     | no   |                  |
| `status`     | `text`                     | no   | `'active'::text` |
| `created_at` | `timestamp with time zone` | no   | `now()`          |
| `updated_at` | `timestamp with time zone` | no   | `now()`          |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Unique: `UNIQUE (tenant_id, code)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Check: `CHECK ((code ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'::text))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text])))`

### `projects`

- **Row-level security:** yes
- **Data class:** Internal

| Column                | Type                       | Null | Default          |
| --------------------- | -------------------------- | ---- | ---------------- |
| `id`                  | `uuid`                     | no   | `uuidv7()`       |
| `tenant_id`           | `uuid`                     | no   |                  |
| `client_id`           | `uuid`                     | no   |                  |
| `code`                | `text`                     | no   |                  |
| `name`                | `text`                     | no   |                  |
| `description`         | `text`                     | yes  |                  |
| `manager_employee_id` | `uuid`                     | yes  |                  |
| `billable`            | `boolean`                  | no   | `false`          |
| `estimated_hours`     | `numeric(10,2)`            | yes  |                  |
| `start_date`          | `date`                     | no   |                  |
| `end_date`            | `date`                     | yes  |                  |
| `status`              | `text`                     | no   | `'active'::text` |
| `created_at`          | `timestamp with time zone` | no   | `now()`          |
| `updated_at`          | `timestamp with time zone` | no   | `now()`          |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, client_id) REFERENCES clients(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, manager_employee_id) REFERENCES employees(tenant_id, id)`
- Unique: `UNIQUE (tenant_id, code)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((end_date IS NULL) OR (end_date >= start_date)))`
- Check: `CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 200)))`
- Check: `CHECK ((code ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'::text))`
- Check: `CHECK ((estimated_hours >= (0)::numeric))`
- Check: `CHECK ((length(description) <= 4000))`
- Check: `CHECK ((status = ANY (ARRAY['active'::text, 'on_hold'::text, 'closed'::text])))`
- Index: `btree (tenant_id, client_id)`
- Index: `btree (tenant_id, manager_employee_id)`

### `project_assignments`

- **Row-level security:** yes
- **Data class:** Internal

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, project_id) REFERENCES projects(tenant_id, id)`
- Unique: `UNIQUE (tenant_id, id)`
- Exclusion: `EXCLUDE USING gist (tenant_id WITH =, project_id WITH =, employee_id WITH =, daterange(start_date, end_date, '[]'::text) WITH &&)`
- Check: `CHECK (((allocation_percent > (0)::numeric) AND (allocation_percent <= (100)::numeric)))`
- Check: `CHECK (((end_date IS NULL) OR (end_date >= start_date)))`
- Check: `CHECK ((length(role_on_project) <= 100))`
- Index: `btree (tenant_id, employee_id)`

### `project_assignment_rates`

Billing rates. Restricted: read and write only behind projects.billing.view / projects.billing.manage.

- **Row-level security:** yes
- **Data class:** Sensitive (business-confidential)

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES users(tenant_id, id)`
- Foreign key: `FOREIGN KEY (tenant_id, project_assignment_id) REFERENCES project_assignments(tenant_id, id) ON DELETE CASCADE`
- Unique: `UNIQUE (tenant_id, id)`
- Exclusion: `EXCLUDE USING gist (tenant_id WITH =, project_assignment_id WITH =, daterange(effective_from, effective_to, '[)'::text) WITH &&)`
- Check: `CHECK (((effective_to IS NULL) OR (effective_to > effective_from)))`
- Check: `CHECK ((currency ~ '^[A-Z]{3}$'::text))`
- Check: `CHECK ((hourly_rate > (0)::numeric))`
- Index: `btree (tenant_id, created_by_user_id)`

## Notifications and audit

### `notifications`

Notification intent and in-app inbox. Content must not include salary, bank or identity numbers.

- **Row-level security:** yes
- **Data class:** Personal

| Column              | Type                       | Null | Default    |
| ------------------- | -------------------------- | ---- | ---------- |
| `id`                | `uuid`                     | no   | `uuidv7()` |
| `tenant_id`         | `uuid`                     | no   |            |
| `recipient_user_id` | `uuid`                     | no   |            |
| `notification_type` | `text`                     | no   |            |
| `title`             | `text`                     | no   |            |
| `body`              | `text`                     | yes  |            |
| `link_path`         | `text`                     | yes  |            |
| `dedupe_key`        | `text`                     | yes  |            |
| `created_at`        | `timestamp with time zone` | no   | `now()`    |
| `read_at`           | `timestamp with time zone` | yes  |            |

Constraints and indexes:

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, recipient_user_id) REFERENCES users(tenant_id, id) ON DELETE CASCADE`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((length(btrim(title)) >= 1) AND (length(btrim(title)) <= 200)))`
- Check: `CHECK (((link_path ~~ '/%'::text) AND (length(link_path) <= 500)))`
- Check: `CHECK ((length(body) <= 2000))`
- Check: `CHECK ((length(dedupe_key) <= 200))`
- Check: `CHECK ((notification_type ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'::text))`
- Index: `btree (tenant_id, recipient_user_id, created_at DESC)`
- Index: `btree (tenant_id, recipient_user_id) WHERE (read_at IS NULL)`
- Index: `btree (tenant_id, recipient_user_id, dedupe_key) WHERE (dedupe_key IS NOT NULL)`

### `notification_deliveries`

- **Row-level security:** yes
- **Data class:** Internal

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, notification_id) REFERENCES notifications(tenant_id, id) ON DELETE CASCADE`
- Unique: `UNIQUE (notification_id, channel)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK ((attempt_count >= 0))`
- Check: `CHECK ((channel = 'email'::text))`
- Check: `CHECK ((length(last_error) <= 1000))`
- Check: `CHECK ((length(provider_message_id) <= 255))`
- Check: `CHECK ((provider = ANY (ARRAY['ses'::text, 'resend'::text, 'fake'::text])))`
- Check: `CHECK ((status = ANY (ARRAY['queued'::text, 'accepted'::text, 'delivered'::text, 'bounced'::text, 'failed'::text, 'suppressed'::text])))`
- Index: `btree (provider, provider_message_id) WHERE (provider_message_id IS NOT NULL)`

### `audit_events`

Append-only tenant audit log. Written in the same transaction as the action. No secrets or sensitive values in details.

- **Row-level security:** yes
- **Data class:** Personal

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

- Foreign key: `FOREIGN KEY (tenant_id) REFERENCES tenants(id)`
- Foreign key: `FOREIGN KEY (tenant_id, actor_user_id) REFERENCES users(tenant_id, id)`
- Unique: `UNIQUE (tenant_id, id)`
- Check: `CHECK (((actor_type = 'user'::text) = (actor_user_id IS NOT NULL)))`
- Check: `CHECK ((action ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'::text))`
- Check: `CHECK ((actor_type = ANY (ARRAY['user'::text, 'system'::text, 'platform'::text])))`
- Check: `CHECK ((entity_type ~ '^[a-z][a-z_]{1,49}$'::text))`
- Check: `CHECK ((length(request_id) <= 100))`
- Index: `btree (tenant_id, actor_user_id, occurred_at DESC) WHERE (actor_user_id IS NOT NULL)`
- Index: `btree (tenant_id, entity_type, entity_id, occurred_at DESC)`
- Index: `btree (tenant_id, occurred_at DESC)`
