-- Organization structure: branches, departments, designations and holiday calendars (ORG, HR-015).

-- +goose Up
CREATE TABLE branches (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  code       text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,19}$'),
  name       text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  city       text CHECK (length(city) <= 100),
  state      text CHECK (length(state) <= 100),
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);
CREATE TRIGGER branches_updated_at BEFORE UPDATE ON branches FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('branches');

CREATE TABLE departments (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL REFERENCES tenants (id),
  name                 text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  parent_department_id uuid,
  status               text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, parent_department_id) REFERENCES departments (tenant_id, id),
  CHECK (parent_department_id IS DISTINCT FROM id)
);
CREATE UNIQUE INDEX departments_name_key ON departments (tenant_id, lower(name));
CREATE INDEX departments_parent_idx ON departments (tenant_id, parent_department_id);
CREATE TRIGGER departments_updated_at BEFORE UPDATE ON departments FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('departments');

CREATE TABLE designations (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  name       text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX designations_name_key ON designations (tenant_id, lower(name));
CREATE TRIGGER designations_updated_at BEFORE UPDATE ON designations FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('designations');

-- One calendar per tenant, year and branch (branch NULL = whole organization).
CREATE TABLE holiday_calendars (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL REFERENCES tenants (id),
  branch_id    uuid,
  year         integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE NULLS NOT DISTINCT (tenant_id, branch_id, year),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id),
  CHECK ((status = 'published') = (published_at IS NOT NULL))
);
CREATE TRIGGER holiday_calendars_updated_at BEFORE UPDATE ON holiday_calendars FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
SELECT app.apply_tenant_policy('holiday_calendars');

CREATE TABLE holidays (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL REFERENCES tenants (id),
  holiday_calendar_id uuid NOT NULL,
  holiday_date        date NOT NULL,
  name                text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (holiday_calendar_id, holiday_date),
  FOREIGN KEY (tenant_id, holiday_calendar_id) REFERENCES holiday_calendars (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX holidays_tenant_date_idx ON holidays (tenant_id, holiday_date);
SELECT app.apply_tenant_policy('holidays');

-- +goose Down
DROP TABLE holidays;
DROP TABLE holiday_calendars;
DROP TABLE designations;
DROP TABLE departments;
DROP TABLE branches;
