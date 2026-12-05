-- Billing rates and income (PRJ-007, PRJ-008, BR-PRJ-001). Restricted: the API
-- calls these only for users holding projects.billing.view (reads) or
-- projects.billing.manage (writes). No other query returns rates.

-- name: CloseCurrentAssignmentRate :exec
UPDATE project_assignment_rates SET effective_to = @effective_to
WHERE tenant_id = @tenant_id AND project_assignment_id = @project_assignment_id
  AND effective_to IS NULL AND effective_from < @effective_to;

-- name: AddAssignmentRate :one
INSERT INTO project_assignment_rates (tenant_id, project_assignment_id, effective_from, effective_to, hourly_rate, currency, created_by_user_id)
VALUES (@tenant_id, @project_assignment_id, @effective_from, sqlc.narg(effective_to), @hourly_rate, @currency, sqlc.narg(created_by_user_id))
RETURNING *;

-- name: ListAssignmentRates :many
SELECT * FROM project_assignment_rates
WHERE tenant_id = @tenant_id AND project_assignment_id = @project_assignment_id
ORDER BY effective_from DESC;

-- name: ListProjectRatesOn :many
-- Each billable assignment on a billable project, with the rate in force on a
-- date (NULL rate = billable work with no rate set).
SELECT a.id AS project_assignment_id, a.employee_id, e.employee_code, e.first_name, e.last_name,
       r.hourly_rate, r.currency
FROM project_assignments a
JOIN projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id AND p.billable
JOIN employees e ON e.tenant_id = a.tenant_id AND e.id = a.employee_id
LEFT JOIN project_assignment_rates r
  ON r.tenant_id = a.tenant_id AND r.project_assignment_id = a.id
 AND r.effective_from <= @on_date AND (r.effective_to IS NULL OR r.effective_to > @on_date)
WHERE a.tenant_id = @tenant_id AND a.project_id = @project_id AND a.billable
  AND a.start_date <= @on_date AND (a.end_date IS NULL OR a.end_date >= @on_date)
ORDER BY lower(e.last_name), lower(e.first_name);

-- name: ListBillableAssignmentsWithoutRate :many
-- Billable work that would produce no income because no rate is set.
SELECT a.id AS project_assignment_id, a.project_id, a.employee_id
FROM project_assignments a
JOIN projects p ON p.tenant_id = a.tenant_id AND p.id = a.project_id AND p.billable
WHERE a.tenant_id = @tenant_id AND a.billable
  AND a.start_date <= @on_date AND (a.end_date IS NULL OR a.end_date >= @on_date)
  AND NOT EXISTS (
    SELECT 1 FROM project_assignment_rates r
     WHERE r.tenant_id = a.tenant_id AND r.project_assignment_id = a.id
       AND r.effective_from <= @on_date AND (r.effective_to IS NULL OR r.effective_to > @on_date));
