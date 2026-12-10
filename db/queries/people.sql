-- Employee records and history (HR, PORT).

-- name: CreateEmployee :one
-- G1-1 (Prompt 06 Gate 1): the only creation path. The database checks the binding,
-- employees.records.manage for the branch and the initial status, issues the employee ID
-- in the company's prefix, creates the first position from the joining date and writes
-- the employee.created audit event. acube_app has no INSERT or DELETE on employees, and
-- NextEmployeeCode was removed (IDs are issued only inside this function).
SELECT * FROM app.app_create_employee(@first_name::text, sqlc.narg(middle_name)::text, @last_name::text,
                                      sqlc.narg(preferred_name)::text, sqlc.narg(work_email)::text,
                                      sqlc.narg(mobile_phone)::text, sqlc.narg(birth_date)::date, @joining_date::date,
                                      @status::text, @branch_id::uuid, @department_id::uuid, @designation_id::uuid,
                                      sqlc.narg(reporting_manager_id)::uuid);

-- name: UpdateEmployee :one
-- G1R-F1: the only edit path (contract updateEmployee). Pass the record's eight editable
-- fields after merging the PATCH body, and the version read with it (updated_at, the
-- If-Match value). The database checks the binding, employees.records.manage for the
-- employee's branch and the version (ACB06 maps to 412), and audits employee.updated.
SELECT * FROM app.app_update_employee(@id::uuid, @expected_updated_at::timestamptz, @first_name::text,
                                      sqlc.narg(middle_name)::text, @last_name::text, sqlc.narg(preferred_name)::text,
                                      sqlc.narg(work_email)::text, sqlc.narg(mobile_phone)::text,
                                      sqlc.narg(birth_date)::date, @joining_date::date);

-- name: GetEmployee :one
SELECT * FROM employees WHERE tenant_id = @tenant_id AND id = @id;

-- name: ListEmployees :many
-- Keyset pagination by (last_name, first_name, id).
SELECT e.id, e.employee_code, e.first_name, e.last_name, e.preferred_name, e.work_email, e.status,
       p.branch_id, p.department_id, p.designation_id, p.reporting_manager_id
FROM employees e
LEFT JOIN employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id AND p.effective_to IS NULL
WHERE e.tenant_id = @tenant_id
  AND (sqlc.narg(status)::text IS NULL OR e.status = sqlc.narg(status))
  AND (sqlc.narg(branch_id)::uuid IS NULL OR p.branch_id = sqlc.narg(branch_id))
  AND (sqlc.narg(after_last_name)::text IS NULL
       OR (lower(e.last_name), lower(e.first_name), e.id) > (lower(sqlc.narg(after_last_name)), lower(sqlc.narg(after_first_name)::text), sqlc.narg(after_id)::uuid))
ORDER BY lower(e.last_name), lower(e.first_name), e.id
LIMIT @page_size;

-- name: ListDirectReports :many
SELECT e.id, e.employee_code, e.first_name, e.last_name, e.status
FROM employee_positions p
JOIN employees e ON e.tenant_id = p.tenant_id AND e.id = p.employee_id
WHERE p.tenant_id = @tenant_id AND p.reporting_manager_id = @manager_id AND p.effective_to IS NULL
ORDER BY lower(e.last_name), lower(e.first_name);

-- name: ChangeEmployeePosition :one
-- G1R-F1 and G1R-F6: the only position write (contract changeEmployeePosition). The
-- database closes the current position at the new start date and adds the new one, checks
-- employees.records.manage for both branches, that the new branch is active and in the
-- company, and audits employee.position_changed. Positions are never edited or deleted.
SELECT * FROM app.app_change_employee_position(@employee_id::uuid, @effective_from::date, @branch_id::uuid,
                                               @department_id::uuid, @designation_id::uuid,
                                               sqlc.narg(reporting_manager_id)::uuid);

-- name: ListPositions :many
SELECT * FROM employee_positions WHERE tenant_id = @tenant_id AND employee_id = @employee_id ORDER BY effective_from DESC;

-- name: AddBankAccount :one
INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
VALUES (@tenant_id, @employee_id, @account_holder_name, @account_number_ciphertext, @account_number_last4, @ifsc, @is_primary)
RETURNING id, account_number_last4, ifsc, is_primary, created_at;

-- name: ListBankAccountsMasked :many
-- Never returns the ciphertext; revealing the number is a separate, audited path.
SELECT id, account_holder_name, account_number_last4, ifsc, is_primary, verified_at
FROM employee_bank_accounts WHERE tenant_id = @tenant_id AND employee_id = @employee_id
ORDER BY is_primary DESC, created_at;

-- name: CreateFile :one
INSERT INTO files (tenant_id, object_key, purpose, original_name, content_type, size_bytes, uploaded_by_user_id)
VALUES (@tenant_id, @object_key, @purpose, @original_name, @content_type, @size_bytes, sqlc.narg(uploaded_by_user_id))
RETURNING *;

-- name: MarkFileReady :one
UPDATE files SET status = 'ready', checksum_sha256 = @checksum_sha256, size_bytes = @size_bytes
WHERE tenant_id = @tenant_id AND id = @id AND status = 'pending'
RETURNING *;

-- name: AttachEmployeeDocument :one
INSERT INTO employee_documents (tenant_id, employee_id, file_id, document_type)
VALUES (@tenant_id, @employee_id, @file_id, @document_type)
RETURNING *;
