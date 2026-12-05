-- Clients, projects and assignments only (SCOPE-001). Billing rates are in
-- project_billing.sql, behind the billing permissions.

-- name: CreateClient :one
INSERT INTO clients (tenant_id, code, name) VALUES (@tenant_id, @code, @name) RETURNING *;

-- name: ListClients :many
SELECT * FROM clients WHERE tenant_id = @tenant_id ORDER BY name;

-- name: CreateProject :one
INSERT INTO projects (tenant_id, client_id, code, name, description, manager_employee_id, billable, estimated_hours, start_date, end_date)
VALUES (@tenant_id, @client_id, @code, @name, sqlc.narg(description), sqlc.narg(manager_employee_id), @billable,
        sqlc.narg(estimated_hours), @start_date, sqlc.narg(end_date))
RETURNING *;

-- name: ListProjects :many
SELECT p.*, c.name AS client_name
FROM projects p JOIN clients c ON c.tenant_id = p.tenant_id AND c.id = p.client_id
WHERE p.tenant_id = @tenant_id AND (sqlc.narg(status)::text IS NULL OR p.status = sqlc.narg(status))
ORDER BY p.code;

-- name: AssignEmployeeToProject :one
INSERT INTO project_assignments (tenant_id, project_id, employee_id, start_date, end_date, allocation_percent, billable, role_on_project)
VALUES (@tenant_id, @project_id, @employee_id, @start_date, sqlc.narg(end_date), @allocation_percent, @billable, sqlc.narg(role_on_project))
RETURNING *;

-- name: ListAssignmentsForEmployee :many
SELECT a.*, p.code AS project_code, p.name AS project_name
FROM project_assignments a JOIN projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id
WHERE a.tenant_id = @tenant_id AND a.employee_id = @employee_id
  AND (a.end_date IS NULL OR a.end_date >= @on_date) AND a.start_date <= @on_date
ORDER BY p.code;

-- name: EmployeeAllocationOn :one
-- Total allocation across projects on a date, for the over-allocation flag (PRJ-006).
SELECT coalesce(sum(allocation_percent), 0)::numeric(7, 2) AS total_percent
FROM project_assignments
WHERE tenant_id = @tenant_id AND employee_id = @employee_id
  AND start_date <= @on_date AND (end_date IS NULL OR end_date >= @on_date);

-- name: SetAssignmentBillable :one
UPDATE project_assignments SET billable = @billable
WHERE tenant_id = @tenant_id AND id = @id
RETURNING *;
