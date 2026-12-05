-- Employee records and history (HR, PORT).

-- name: NextEmployeeCode :one
SELECT app.next_employee_code()::text AS employee_code;

-- name: CreateEmployee :one
INSERT INTO employees (tenant_id, user_id, employee_code, first_name, middle_name, last_name, preferred_name,
                       work_email, mobile_phone, birth_date, joining_date, status)
VALUES (@tenant_id, sqlc.narg(user_id), @employee_code, @first_name, sqlc.narg(middle_name), @last_name, sqlc.narg(preferred_name),
        sqlc.narg(work_email), sqlc.narg(mobile_phone), sqlc.narg(birth_date), @joining_date, @status)
RETURNING *;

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

-- name: CloseCurrentPosition :exec
UPDATE employee_positions SET effective_to = @effective_to
WHERE tenant_id = @tenant_id AND employee_id = @employee_id AND effective_to IS NULL;

-- name: AddPosition :one
INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
VALUES (@tenant_id, @employee_id, @effective_from, @branch_id, @department_id, @designation_id, sqlc.narg(reporting_manager_id))
RETURNING *;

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
