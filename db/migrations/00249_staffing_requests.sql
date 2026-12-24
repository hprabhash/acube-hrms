-- +goose Up
-- Migration 00249 (D-61 (d), owner decision 2026-12-25; KL-87): "Request a person" from the project
-- dashboard (design Resources.dc.html: "Request sent to HR"). A project's manager asks HR for a
-- person: a profile (free text), a share of their time (5 to 100 % in steps of 5), from the first
-- of a month, for one of the projects they manage, with an optional note. HR (projects.assignments.
-- manage covering the project) closes the request once, as fulfilled or declined, with an optional
-- note; staffing it stays the assignment HR makes on the project. No hiring rule is implied.
--   1. staffing_requests, open then fulfilled or declined once; the requester and HR read it.
--   2. Notice types staffing.requested (to HR) and staffing.closed (to the requester); audit
--      actions staffing.requested, staffing.fulfilled and staffing.declined.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
CREATE TABLE staffing_requests (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL REFERENCES tenants (id),
  project_id           uuid NOT NULL,
  requested_by_user_id uuid NOT NULL,
  profile              text NOT NULL CHECK (length(btrim(profile)) BETWEEN 1 AND 200),
  percent              smallint NOT NULL CHECK (percent BETWEEN 5 AND 100 AND percent % 5 = 0),
  from_month           date NOT NULL CHECK (extract(day FROM from_month) = 1),
  note                 text CHECK (note IS NULL OR length(btrim(note)) BETWEEN 1 AND 1000),
  status               text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fulfilled', 'declined')),
  decided_by_user_id   uuid,
  decided_at           timestamptz,
  decision_note        text CHECK (decision_note IS NULL OR length(btrim(decision_note)) BETWEEN 1 AND 1000),
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by_user_id) REFERENCES users (tenant_id, id),
  CHECK ((status <> 'open') = (decided_by_user_id IS NOT NULL AND decided_at IS NOT NULL))
);
COMMENT ON TABLE staffing_requests IS 'D-61 (d) (KL-87): a project manager''s request to HR for a person (profile, share, from a month) for a project they manage; HR closes it once as fulfilled or declined.';
CREATE INDEX staffing_requests_open_idx ON staffing_requests (tenant_id, created_at) WHERE status = 'open';
CREATE INDEX staffing_requests_requester_idx ON staffing_requests (tenant_id, requested_by_user_id, created_at DESC);
CREATE INDEX staffing_requests_project_idx ON staffing_requests (tenant_id, project_id);
SELECT app.apply_tenant_policy('staffing_requests');

-- A request is closed once, by the bound user; nothing but its decision changes.
-- +goose StatementBegin
CREATE FUNCTION app.staffing_request_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.status <> 'open' THEN
    RAISE EXCEPTION 'a closed staffing request does not change' USING ERRCODE = '23514';
  END IF;
  IF (NEW.tenant_id, NEW.project_id, NEW.requested_by_user_id, NEW.profile, NEW.percent, NEW.from_month, NEW.note, NEW.created_at)
     IS DISTINCT FROM (OLD.tenant_id, OLD.project_id, OLD.requested_by_user_id, OLD.profile, OLD.percent, OLD.from_month, OLD.note, OLD.created_at) THEN
    RAISE EXCEPTION 'only a staffing request''s decision changes' USING ERRCODE = '23514';
  END IF;
  IF NEW.decided_by_user_id IS DISTINCT FROM app.current_user_id() THEN
    RAISE EXCEPTION 'the decider is the bound user' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE ALL ON FUNCTION app.staffing_request_guard() FROM PUBLIC;
CREATE TRIGGER staffing_requests_guard BEFORE UPDATE ON staffing_requests
  FOR EACH ROW EXECUTE FUNCTION app.staffing_request_guard();

REVOKE ALL ON staffing_requests FROM acube_app;
GRANT SELECT ON staffing_requests TO acube_app;
GRANT INSERT (tenant_id, project_id, requested_by_user_id, profile, percent, from_month, note) ON staffing_requests TO acube_app;
GRANT UPDATE (status, decided_by_user_id, decided_at, decision_note) ON staffing_requests TO acube_app;
CREATE POLICY staffing_requests_select ON staffing_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING (requested_by_user_id = app.current_user_id()
         OR app.bound_user_covers_project('projects.assignments.manage',
              (SELECT p.manager_employee_id FROM projects p WHERE p.tenant_id = staffing_requests.tenant_id AND p.id = staffing_requests.project_id)));
CREATE POLICY staffing_requests_insert ON staffing_requests AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (requested_by_user_id = app.current_user_id() AND project_id IN (SELECT app.bound_user_managed_projects()));
CREATE POLICY staffing_requests_update ON staffing_requests AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_project('projects.assignments.manage',
           (SELECT p.manager_employee_id FROM projects p WHERE p.tenant_id = staffing_requests.tenant_id AND p.id = staffing_requests.project_id)))
  WITH CHECK (app.bound_user_covers_project('projects.assignments.manage',
           (SELECT p.manager_employee_id FROM projects p WHERE p.tenant_id = staffing_requests.tenant_id AND p.id = staffing_requests.project_id)));

-- 2.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (103, 'staffing.requested', 'approvals', 'A project manager asked for a person', '/projects/staffing-requests', true, false, 'Timesheets', 'Staffing requested',
     'To HR who manage project assignments when a project manager asks for a person', 'A staffing request is waiting', 'Hi {first_name}, a project manager at {company} asked for a person for their project. It waits for you on Projects, Staffing requests.'),
  (104, 'staffing.closed', 'approvals', 'Your staffing request was answered', '/pm', true, false, 'Timesheets', 'Staffing request answered',
     'To the project manager when HR closes their staffing request', 'Your staffing request was answered', 'Hi {first_name}, HR at {company} answered your request for a person. See it on your project dashboard.');
INSERT INTO app.application_audit_actions (action) VALUES ('staffing.requested'), ('staffing.fulfilled'), ('staffing.declined');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00249 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('staffing.requested', 'staffing.fulfilled', 'staffing.declined');
DELETE FROM app.notification_types WHERE notification_type IN ('staffing.requested', 'staffing.closed');
DROP TABLE IF EXISTS staffing_requests;
DROP FUNCTION IF EXISTS app.staffing_request_guard();
