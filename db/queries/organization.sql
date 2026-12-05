-- Branches, departments, designations and holiday calendars (ORG, HR-015).

-- name: CreateBranch :one
INSERT INTO branches (tenant_id, code, name, city, state)
VALUES (@tenant_id, @code, @name, sqlc.narg(city), sqlc.narg(state))
RETURNING *;

-- name: ListBranches :many
SELECT * FROM branches WHERE tenant_id = @tenant_id ORDER BY name;

-- name: CreateDepartment :one
INSERT INTO departments (tenant_id, name, parent_department_id)
VALUES (@tenant_id, @name, sqlc.narg(parent_department_id))
RETURNING *;

-- name: ListDepartments :many
SELECT * FROM departments WHERE tenant_id = @tenant_id ORDER BY name;

-- name: CreateDesignation :one
INSERT INTO designations (tenant_id, name) VALUES (@tenant_id, @name) RETURNING *;

-- name: ListDesignations :many
SELECT * FROM designations WHERE tenant_id = @tenant_id ORDER BY name;

-- name: CreateHolidayCalendar :one
INSERT INTO holiday_calendars (tenant_id, branch_id, year)
VALUES (@tenant_id, sqlc.narg(branch_id), @year)
RETURNING *;

-- name: AddHoliday :one
INSERT INTO holidays (tenant_id, holiday_calendar_id, holiday_date, name)
VALUES (@tenant_id, @holiday_calendar_id, @holiday_date, @name)
RETURNING *;

-- name: PublishHolidayCalendar :one
UPDATE holiday_calendars SET status = 'published', published_at = now()
WHERE tenant_id = @tenant_id AND id = @id AND status = 'draft'
RETURNING *;

-- name: ListPublishedHolidays :many
-- Holidays an employee sees: the organization-wide calendar plus their branch's.
SELECT h.holiday_date, h.name, c.branch_id
FROM holidays h
JOIN holiday_calendars c ON c.tenant_id = h.tenant_id AND c.id = h.holiday_calendar_id
WHERE h.tenant_id = @tenant_id AND c.year = @year AND c.status = 'published'
  AND (c.branch_id IS NULL OR c.branch_id = sqlc.narg(branch_id))
ORDER BY h.holiday_date;
