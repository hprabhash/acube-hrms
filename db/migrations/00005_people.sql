-- People: employee records, dated employment history, bank accounts, files and
-- employee documents (HR-001 to HR-009, HR-016). Further sections from the
-- design (family, education, previous employment, identity documents) are added
-- with the employee slice; Aadhaar waits for BR-DATA-002.

-- +goose Up
CREATE TABLE employees (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  user_id        uuid,
  employee_code  text NOT NULL CHECK (employee_code ~ '^[A-Z][A-Z0-9]{1,9}-[0-9]{6}$'),
  first_name     text NOT NULL CHECK (length(btrim(first_name)) BETWEEN 1 AND 100),
  middle_name    text CHECK (length(middle_name) <= 100),
  last_name      text NOT NULL CHECK (length(btrim(last_name)) BETWEEN 1 AND 100),
  preferred_name text CHECK (length(preferred_name) <= 100),
  work_email     text CHECK (work_email LIKE '%_@_%' AND length(work_email) <= 320),
  mobile_phone   text CHECK (mobile_phone ~ '^\+?[0-9 ()-]{6,20}$'),
  birth_date     date,
  joining_date   date NOT NULL,
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('probation', 'active', 'on_notice', 'exited')),
  exit_date      date,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, user_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id),
  CHECK ((status = 'exited') = (exit_date IS NOT NULL)),
  CHECK (exit_date IS NULL OR exit_date >= joining_date),
  CHECK (birth_date IS NULL OR birth_date < joining_date)
);
COMMENT ON TABLE employees IS 'Employee records. employee_code is unique across the platform (BR-AUTH-004) and issued by app.next_employee_code().';
CREATE UNIQUE INDEX employees_code_key ON employees (employee_code);
CREATE INDEX employees_status_idx ON employees (tenant_id, status);
CREATE INDEX employees_name_idx ON employees (tenant_id, lower(last_name), lower(first_name));
CREATE TRIGGER employees_updated_at BEFORE UPDATE ON employees FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('employees');

-- Dated position history. effective_to is exclusive; NULL means current.
CREATE TABLE employee_positions (
  id                     uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id              uuid NOT NULL REFERENCES tenants (id),
  employee_id            uuid NOT NULL,
  effective_from         date NOT NULL,
  effective_to           date,
  branch_id              uuid NOT NULL,
  department_id          uuid NOT NULL,
  designation_id         uuid NOT NULL,
  reporting_manager_id   uuid,
  created_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES departments (tenant_id, id),
  FOREIGN KEY (tenant_id, designation_id) REFERENCES designations (tenant_id, id),
  FOREIGN KEY (tenant_id, reporting_manager_id) REFERENCES employees (tenant_id, id),
  CHECK (effective_to IS NULL OR effective_to > effective_from),
  CHECK (reporting_manager_id IS DISTINCT FROM employee_id),
  EXCLUDE USING gist (tenant_id WITH =, employee_id WITH =, daterange(effective_from, effective_to, '[)') WITH &&)
);
CREATE INDEX employee_positions_manager_idx ON employee_positions (tenant_id, reporting_manager_id) WHERE effective_to IS NULL;
CREATE INDEX employee_positions_branch_idx ON employee_positions (tenant_id, branch_id) WHERE effective_to IS NULL;
CREATE INDEX employee_positions_department_idx ON employee_positions (tenant_id, department_id);
CREATE INDEX employee_positions_designation_idx ON employee_positions (tenant_id, designation_id);
SELECT app.apply_tenant_policy('employee_positions');

-- Bank accounts. The account number is encrypted by the application; only the
-- last four digits are stored in clear for display (SECURITY_BOUNDARIES.md section 4).
CREATE TABLE employee_bank_accounts (
  id                        uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id                 uuid NOT NULL REFERENCES tenants (id),
  employee_id               uuid NOT NULL,
  account_holder_name       text NOT NULL CHECK (length(btrim(account_holder_name)) BETWEEN 1 AND 200),
  account_number_ciphertext bytea NOT NULL,
  account_number_last4      text NOT NULL CHECK (account_number_last4 ~ '^[0-9]{4}$'),
  ifsc                      text NOT NULL CHECK (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  is_primary                boolean NOT NULL DEFAULT false,
  verified_at               timestamptz,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE employee_bank_accounts IS 'Sensitive. Account numbers are stored only as application-encrypted ciphertext.';
CREATE UNIQUE INDEX employee_bank_accounts_primary_key ON employee_bank_accounts (tenant_id, employee_id) WHERE is_primary;
CREATE INDEX employee_bank_accounts_employee_idx ON employee_bank_accounts (tenant_id, employee_id);
CREATE TRIGGER employee_bank_accounts_updated_at BEFORE UPDATE ON employee_bank_accounts FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('employee_bank_accounts');

-- Metadata for every stored object (ADR-010). Keys are random and tenant-prefixed.
CREATE TABLE files (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  object_key          text NOT NULL UNIQUE CHECK (object_key LIKE 'tenants/%'),
  purpose             text NOT NULL CHECK (purpose ~ '^[a-z][a-z_]{1,49}$'),
  original_name       text NOT NULL CHECK (length(original_name) BETWEEN 1 AND 255),
  content_type        text NOT NULL CHECK (length(content_type) BETWEEN 3 AND 255),
  size_bytes          bigint NOT NULL CHECK (size_bytes >= 0),
  checksum_sha256     bytea CHECK (octet_length(checksum_sha256) = 32),
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'rejected', 'deleted')),
  uploaded_by_user_id uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, uploaded_by_user_id) REFERENCES users (tenant_id, id),
  CHECK (object_key LIKE 'tenants/' || tenant_id::text || '/%')
);
CREATE INDEX files_uploader_idx ON files (tenant_id, uploaded_by_user_id);
CREATE TRIGGER files_updated_at BEFORE UPDATE ON files FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('files');

CREATE TABLE employee_documents (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL REFERENCES tenants (id),
  employee_id   uuid NOT NULL,
  file_id       uuid NOT NULL,
  document_type text NOT NULL CHECK (document_type ~ '^[a-z][a-z_]{1,49}$'),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, file_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, file_id) REFERENCES files (tenant_id, id)
);
CREATE INDEX employee_documents_employee_idx ON employee_documents (tenant_id, employee_id);
SELECT app.apply_tenant_policy('employee_documents');

-- Sign-in lookup by email or employee ID before the tenant is known (WF-04).
-- Emails contain '@' and employee IDs cannot, so at most one row is returned.
-- +goose StatementBegin
CREATE FUNCTION app.find_sign_in_account(p_identifier text)
RETURNS TABLE (user_id uuid, tenant_id uuid, user_status text, password_hash text,
               failed_attempts integer, first_failed_at timestamptz, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.id, u.tenant_id, u.status, c.password_hash, c.failed_attempts, c.first_failed_at, c.locked_until
    FROM users u
    JOIN tenants t ON t.id = u.tenant_id AND t.status = 'active'
    LEFT JOIN password_credentials c ON c.user_id = u.id
   WHERE strpos(p_identifier, '@') > 0
     AND lower(u.email) = lower(btrim(p_identifier))
  UNION ALL
  SELECT u.id, u.tenant_id, u.status, c.password_hash, c.failed_attempts, c.first_failed_at, c.locked_until
    FROM employees e
    JOIN users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id
    JOIN tenants t ON t.id = u.tenant_id AND t.status = 'active'
    LEFT JOIN password_credentials c ON c.user_id = u.id
   WHERE strpos(p_identifier, '@') = 0
     AND e.employee_code = upper(btrim(p_identifier))
$$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION app.find_sign_in_account(text);
DROP TABLE employee_documents;
DROP TABLE files;
DROP TABLE employee_bank_accounts;
DROP TABLE employee_positions;
DROP TABLE employees;
