-- Branches, departments, designations and holiday calendars (ORG, HR-015).

-- name: CreateBranch :one
-- Gate 1 F3: the only branch creation path (contract createBranch). The database checks the
-- binding and organization.structure.manage (scope all, two-step rule), takes the company
-- from the binding, always starts the branch active, maps an invalid code to 22023 and a
-- duplicate code to 23505 (409), and audits branch.created. acube_app has no INSERT.
SELECT * FROM app.app_create_branch(@code::text, @name::text, sqlc.narg(city)::text, sqlc.narg(state)::text);

-- name: UpdateBranch :one
-- R3-F1: the only branch change path (contract updateBranch). Pass the branch's name,
-- city, state and status after merging the PATCH body, and the version read with it
-- (updated_at, the If-Match value). The database checks the binding and
-- organization.structure.manage, keeps the branch in the bound company, allows only active
-- and inactive, maps a stale version to ACB06 (412) and audits branch.updated. acube_app
-- has no INSERT, UPDATE or DELETE on branches.
SELECT * FROM app.app_update_branch(@id::uuid, @expected_updated_at::timestamptz, @name::text,
                                    sqlc.narg(city)::text, sqlc.narg(state)::text, @status::text);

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
