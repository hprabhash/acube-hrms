-- Approval engine without routes (APR; routes wait for BR-APR-001), and the
-- project master limited to SCOPE-001: clients, projects, assignments (PRJ-001 to PRJ-004),
-- with billability and billing rates (PRJ-007, BR-PRJ-001).

-- +goose Up
CREATE TABLE approval_requests (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL REFERENCES tenants (id),
  request_type         text NOT NULL CHECK (request_type ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  subject_id           uuid NOT NULL,
  requested_by_user_id uuid NOT NULL,
  status               text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  submitted_at         timestamptz NOT NULL DEFAULT now(),
  decided_at           timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by_user_id) REFERENCES users (tenant_id, id),
  CHECK ((status = 'pending') = (decided_at IS NULL))
);
COMMENT ON TABLE approval_requests IS 'Generic approval requests. subject_id points to the owning module''s record; that module checks it.';
CREATE UNIQUE INDEX approval_requests_one_pending_key ON approval_requests (tenant_id, request_type, subject_id) WHERE status = 'pending';
CREATE INDEX approval_requests_requester_idx ON approval_requests (tenant_id, requested_by_user_id, submitted_at DESC);
SELECT app.apply_tenant_policy('approval_requests');

CREATE TABLE approval_steps (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  approval_request_id uuid NOT NULL,
  step_number         integer NOT NULL CHECK (step_number BETWEEN 1 AND 20),
  approver_user_id    uuid NOT NULL,
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'skipped')),
  decided_by_user_id  uuid,
  decided_at          timestamptz,
  comment             text CHECK (length(comment) <= 2000),
  UNIQUE (tenant_id, id),
  UNIQUE (approval_request_id, step_number),
  FOREIGN KEY (tenant_id, approval_request_id) REFERENCES approval_requests (tenant_id, id),
  FOREIGN KEY (tenant_id, approver_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by_user_id) REFERENCES users (tenant_id, id),
  CHECK ((status = 'pending') = (decided_at IS NULL)),
  CHECK (status IN ('pending', 'skipped') OR decided_by_user_id IS NOT NULL)
);
CREATE INDEX approval_steps_inbox_idx ON approval_steps (tenant_id, approver_user_id) WHERE status = 'pending';
CREATE INDEX approval_steps_request_idx ON approval_steps (tenant_id, approval_request_id);
CREATE INDEX approval_steps_decider_idx ON approval_steps (tenant_id, decided_by_user_id) WHERE decided_by_user_id IS NOT NULL;
SELECT app.apply_tenant_policy('approval_steps');

CREATE TABLE clients (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  code       text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'),
  name       text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);
CREATE TRIGGER clients_updated_at BEFORE UPDATE ON clients FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('clients');

-- Status values and the billable default (false) approved by the owner on 2026-12-05.
-- Assignments state billable explicitly (BR-PRJ-001).
CREATE TABLE projects (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  client_id           uuid NOT NULL,
  code                text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'),
  name                text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  description         text CHECK (length(description) <= 4000),
  manager_employee_id uuid,
  billable            boolean NOT NULL DEFAULT false,
  estimated_hours     numeric(10, 2) CHECK (estimated_hours >= 0),
  start_date          date NOT NULL,
  end_date            date,
  status              text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_hold', 'closed')),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code),
  FOREIGN KEY (tenant_id, client_id) REFERENCES clients (tenant_id, id),
  FOREIGN KEY (tenant_id, manager_employee_id) REFERENCES employees (tenant_id, id),
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX projects_client_idx ON projects (tenant_id, client_id);
CREATE INDEX projects_manager_idx ON projects (tenant_id, manager_employee_id);
CREATE TRIGGER projects_updated_at BEFORE UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('projects');

-- start_date and end_date are inclusive. Allocation above 100% across projects
-- is allowed and flagged by the application (PRJ-006), not refused here.
CREATE TABLE project_assignments (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  project_id         uuid NOT NULL,
  employee_id        uuid NOT NULL,
  start_date         date NOT NULL,
  end_date           date,
  allocation_percent numeric(5, 2) NOT NULL CHECK (allocation_percent > 0 AND allocation_percent <= 100),
  billable           boolean NOT NULL,
  role_on_project    text CHECK (length(role_on_project) <= 100),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  CHECK (end_date IS NULL OR end_date >= start_date),
  EXCLUDE USING gist (tenant_id WITH =, project_id WITH =, employee_id WITH =, daterange(start_date, end_date, '[]') WITH &&)
);
CREATE INDEX project_assignments_employee_idx ON project_assignments (tenant_id, employee_id);
CREATE TRIGGER project_assignments_updated_at BEFORE UPDATE ON project_assignments FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('project_assignments');

-- Hourly billing rates per assignment, effective-dated (effective_to exclusive).
-- Kept apart from projects and assignments so that only users with the billing
-- permissions (projects.billing.view, projects.billing.manage) ever receive them.
-- Income = approved timesheet hours x the rate in force on the day (PRJ-008).
CREATE TABLE project_assignment_rates (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id             uuid NOT NULL REFERENCES tenants (id),
  project_assignment_id uuid NOT NULL,
  effective_from        date NOT NULL,
  effective_to          date,
  hourly_rate           numeric(12, 2) NOT NULL CHECK (hourly_rate > 0),
  currency              text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  created_by_user_id    uuid,
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_assignment_id) REFERENCES project_assignments (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, created_by_user_id) REFERENCES users (tenant_id, id),
  CHECK (effective_to IS NULL OR effective_to > effective_from),
  EXCLUDE USING gist (tenant_id WITH =, project_assignment_id WITH =, daterange(effective_from, effective_to, '[)') WITH &&)
);
COMMENT ON TABLE project_assignment_rates IS 'Billing rates. Restricted: read and write only behind projects.billing.view / projects.billing.manage.';
CREATE INDEX project_assignment_rates_creator_idx ON project_assignment_rates (tenant_id, created_by_user_id);
SELECT app.apply_tenant_policy('project_assignment_rates');

-- +goose Down
DROP TABLE project_assignment_rates;
DROP TABLE project_assignments;
DROP TABLE projects;
DROP TABLE clients;
DROP TABLE approval_steps;
DROP TABLE approval_requests;
