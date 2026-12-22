-- Z-34a (owner decision D-23 (1), (3)): the employee withdraws a submitted timesheet week until the
-- approver acts; a project manager sees all hours booked to their projects and may query an entry,
-- which sends a submitted week back to the employee with a note (they approve nothing). Both return
-- the week to draft and cancel its approval request.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_timesheet_week() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.employee_id <> OLD.employee_id OR NEW.week_start <> OLD.week_start THEN
    RAISE EXCEPTION 'a timesheet week keeps its employee and dates' USING ERRCODE = '23514';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status IN ('draft', 'rejected') AND NEW.status = 'submitted')
       OR (OLD.status = 'submitted' AND NEW.status IN ('approved', 'rejected'))
       OR (OLD.status = 'approved' AND NEW.status = 'draft' AND NEW.reopened_at IS NOT NULL AND NEW.reopened_at IS DISTINCT FROM OLD.reopened_at)
       -- Z-34a: withdrawn or queried, only with its request cancelled.
       OR (OLD.status = 'submitted' AND NEW.status = 'draft' AND NEW.approval_request_id IS NULL AND EXISTS (
             SELECT 1 FROM public.approval_requests r
              WHERE r.tenant_id = OLD.tenant_id AND r.id = OLD.approval_request_id AND r.status = 'cancelled'))) THEN
    RAISE EXCEPTION 'timesheet week % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'submitted' AND OLD.status <> 'submitted' AND NOT EXISTS (
       SELECT 1 FROM public.approval_requests r
        WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.approval_request_id
          AND r.request_type = 'timesheet.week' AND r.subject_id = NEW.id AND r.status = 'pending') THEN
    RAISE EXCEPTION 'timesheet week % is submitted only with its own pending request', OLD.id USING ERRCODE = '23514';
  END IF;
  IF NEW.status = OLD.status AND (NEW.decision_comment IS DISTINCT FROM OLD.decision_comment
                                  OR NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id) THEN
    RAISE EXCEPTION 'timesheet week % changes its decision only with its status', OLD.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- A week sent back by withdrawal or a query: its request cancelled, the week in draft.
-- +goose StatementBegin
CREATE FUNCTION app.timesheet_week_send_back(p_tenant uuid, p_week uuid, p_request uuid) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  UPDATE public.approval_requests SET status = 'cancelled', decided_at = now() WHERE tenant_id = p_tenant AND id = p_request AND status = 'pending';
  UPDATE public.timesheet_weeks SET status = 'draft', approval_request_id = NULL, decision_comment = NULL WHERE tenant_id = p_tenant AND id = p_week;
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.timesheet_week_send_back(uuid, uuid, uuid) FROM PUBLIC, acube_app, acube_platform;

-- The employee withdraws their submitted week while no approver has acted on it.
-- +goose StatementBegin
CREATE FUNCTION app.withdraw_timesheet_week(p_week uuid) RETURNS TABLE (outcome text, approver_user_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  w record;
BEGIN
  IF v_tenant IS NULL OR app.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  SELECT x.id, x.employee_id, x.status, x.approval_request_id INTO w
    FROM public.timesheet_weeks x WHERE x.tenant_id = v_tenant AND x.id = p_week FOR UPDATE;
  IF NOT FOUND OR NOT app.bound_user_is_employee(w.employee_id) THEN
    RETURN QUERY SELECT 'not_found'::text, NULL::uuid;
    RETURN;
  END IF;
  IF w.status <> 'submitted' THEN
    RETURN QUERY SELECT 'not_submitted'::text, NULL::uuid;
    RETURN;
  END IF;
  PERFORM 1 FROM public.approval_requests r WHERE r.tenant_id = v_tenant AND r.id = w.approval_request_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.approval_steps s WHERE s.tenant_id = v_tenant AND s.approval_request_id = w.approval_request_id AND s.decided_at IS NOT NULL)
     OR NOT EXISTS (SELECT 1 FROM public.approval_requests r WHERE r.tenant_id = v_tenant AND r.id = w.approval_request_id AND r.status = 'pending') THEN
    RETURN QUERY SELECT 'decided'::text, NULL::uuid;
    RETURN;
  END IF;
  PERFORM app.timesheet_week_send_back(v_tenant, w.id, w.approval_request_id);
  RETURN QUERY SELECT 'withdrawn'::text, (SELECT s.approver_user_id FROM public.approval_steps s
     WHERE s.tenant_id = v_tenant AND s.approval_request_id = w.approval_request_id ORDER BY s.step_number LIMIT 1);
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.withdraw_timesheet_week(uuid) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.withdraw_timesheet_week(uuid) TO acube_app;
COMMENT ON FUNCTION app.withdraw_timesheet_week(uuid) IS 'Z-34a (D-23 (3)): the bound employee withdraws their submitted week while no approver has acted: the request cancelled, the week in draft. not_found, not_submitted, decided or withdrawn, with the approver to tell.';

CREATE TABLE timesheet_queries (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid NOT NULL REFERENCES tenants (id),
  week_id           uuid NOT NULL,
  entry_id          uuid NOT NULL,
  project_id        uuid NOT NULL,
  employee_id       uuid NOT NULL,
  asked_by_user_id  uuid NOT NULL,
  note              text NOT NULL CHECK (length(btrim(note)) BETWEEN 3 AND 1000),
  sent_back         boolean NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, week_id) REFERENCES timesheet_weeks (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES projects (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, asked_by_user_id) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE timesheet_queries IS 'Z-34a (D-23 (1)): a project manager''s question on a timesheet entry of their project; sent_back when it returned the submitted week to the employee. The entry may later be deleted; the question stays. Written only by app.query_timesheet_entry; append-only.';
CREATE INDEX timesheet_queries_week_idx ON timesheet_queries (tenant_id, week_id, created_at);
SELECT app.apply_tenant_policy('timesheet_queries');
REVOKE ALL ON timesheet_queries FROM acube_app, acube_platform;
GRANT SELECT ON timesheet_queries TO acube_app;
CREATE POLICY timesheet_queries_select ON timesheet_queries AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id) OR asked_by_user_id = (SELECT app.current_user_id())
         OR (SELECT app.bound_user_all_scope('timesheets.view'))
         OR employee_id IN (SELECT app.bound_user_reports())
         OR employee_id IN (SELECT app.bound_user_covered_employees('timesheets.view')));
CREATE TRIGGER timesheet_queries_append_only BEFORE UPDATE OR DELETE ON timesheet_queries FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER timesheet_queries_no_truncate BEFORE TRUNCATE ON timesheet_queries FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

-- The manager of an entry's project queries it: never their own entry, never an approved week. A
-- submitted week goes back to the employee; a draft or returned week only gets the note.
-- +goose StatementBegin
CREATE FUNCTION app.query_timesheet_entry(p_entry uuid, p_note text) RETURNS TABLE (outcome text, query_id uuid, employee_id uuid, week_start date, project_code text, project_name text, created_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
  v_user uuid := app.current_user_id();
  v_note text := btrim(p_note);
  e record;
  v_id uuid;
  v_at timestamptz;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  SELECT x.id, x.week_id, x.project_id, x.employee_id, w.status, w.approval_request_id, w.week_start, p.manager_employee_id, p.code, p.name INTO e
    FROM public.timesheet_entries x
    JOIN public.timesheet_weeks w ON w.tenant_id = x.tenant_id AND w.id = x.week_id
    JOIN public.projects p ON p.tenant_id = x.tenant_id AND p.id = x.project_id
   WHERE x.tenant_id = v_tenant AND x.id = p_entry
   FOR UPDATE OF w;
  IF NOT FOUND OR e.manager_employee_id IS NULL OR NOT app.bound_user_is_employee(e.manager_employee_id) THEN
    RETURN QUERY SELECT 'not_found'::text, NULL::uuid, NULL::uuid, NULL::date, NULL::text, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;
  IF app.bound_user_is_employee(e.employee_id) THEN
    RETURN QUERY SELECT 'own_entry'::text, NULL::uuid, NULL::uuid, NULL::date, NULL::text, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;
  IF e.status = 'approved' THEN
    RETURN QUERY SELECT 'approved'::text, NULL::uuid, NULL::uuid, NULL::date, NULL::text, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;
  IF v_note IS NULL OR length(v_note) NOT BETWEEN 3 AND 1000 THEN
    RETURN QUERY SELECT 'note'::text, NULL::uuid, NULL::uuid, NULL::date, NULL::text, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;
  IF e.status = 'submitted' THEN
    PERFORM 1 FROM public.approval_requests r WHERE r.tenant_id = v_tenant AND r.id = e.approval_request_id FOR UPDATE;
    PERFORM app.timesheet_week_send_back(v_tenant, e.week_id, e.approval_request_id);
  END IF;
  INSERT INTO public.timesheet_queries (tenant_id, week_id, entry_id, project_id, employee_id, asked_by_user_id, note, sent_back)
  VALUES (v_tenant, e.week_id, e.id, e.project_id, e.employee_id, v_user, v_note, e.status = 'submitted')
  RETURNING id, timesheet_queries.created_at INTO v_id, v_at;
  RETURN QUERY SELECT CASE WHEN e.status = 'submitted' THEN 'sent_back' ELSE 'queried' END, v_id, e.employee_id, e.week_start, e.code, e.name, v_at;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.query_timesheet_entry(uuid, text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.query_timesheet_entry(uuid, text) TO acube_app;
COMMENT ON FUNCTION app.query_timesheet_entry(uuid, text) IS 'Z-34a (D-23 (1)): the bound manager of an entry''s project queries it with a note; a submitted week goes back to draft. not_found, own_entry, approved, note, queried or sent_back.';

-- The hours booked to a project: for its manager, or an all-branch timesheet viewer. At most 93 days.
-- +goose StatementBegin
CREATE FUNCTION app.project_timesheet_entries(p_project uuid, p_from date, p_to date)
RETURNS TABLE (entry_id uuid, employee_id uuid, employee_code text, first_name text, last_name text, preferred_name text,
               work_date date, title text, jira_ref text, estimated_hours numeric, actual_hours numeric, note text, week_id uuid, week_status text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
BEGIN
  IF v_tenant IS NULL OR p_to < p_from OR p_to - p_from > 92 THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.tenant_id = v_tenant AND p.id = p_project
                   AND ((p.manager_employee_id IS NOT NULL AND app.bound_user_is_employee(p.manager_employee_id)) OR app.bound_user_all_scope('timesheets.view'))) THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT x.id, x.employee_id, m.employee_code, m.first_name, m.last_name, m.preferred_name, x.work_date, x.title, x.jira_ref,
         x.estimated_hours::numeric, x.actual_hours::numeric, x.note, x.week_id, w.status
    FROM public.timesheet_entries x
    JOIN public.timesheet_weeks w ON w.tenant_id = x.tenant_id AND w.id = x.week_id
    JOIN public.employees m ON m.tenant_id = x.tenant_id AND m.id = x.employee_id
   WHERE x.tenant_id = v_tenant AND x.project_id = p_project AND x.work_date BETWEEN p_from AND p_to
   ORDER BY x.work_date, m.employee_code, x.id;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.project_timesheet_entries(uuid, date, date) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.project_timesheet_entries(uuid, date, date) TO acube_app;
COMMENT ON FUNCTION app.project_timesheet_entries(uuid, date, date) IS 'Z-34a (D-23 (1)): every entry booked to a project in a range of at most 93 days, for the project''s manager or an all-branch timesheet viewer; nothing otherwise.';

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (84, 'timesheet.queried', 'approvals', 'A project manager asked about your timesheet for the week of {date}', '/timesheets', true, false, 'Timesheets', 'Timesheet queried',
     'To an employee when the manager of a project they booked hours to queries an entry', 'A question about your timesheet', 'Hi {first_name}, a project manager at {company} asked about an entry in your timesheet.'),
  (85, 'timesheet.withdrawn', 'approvals', 'The timesheet for the week of {date} you were to approve was withdrawn', '/team/approvals', false, false, 'Timesheets', 'Timesheet withdrawn',
     'To the approver when the employee withdraws a submitted week', 'A timesheet was withdrawn', 'Hi {first_name}, a timesheet waiting for you at {company} was withdrawn by the employee.');
INSERT INTO app.application_audit_actions (action) VALUES ('timesheet.week_withdrawn'), ('timesheet.entry_queried');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00185 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('timesheet.week_withdrawn', 'timesheet.entry_queried');
DELETE FROM notifications WHERE notification_type IN ('timesheet.queried', 'timesheet.withdrawn');
DELETE FROM app.notification_types WHERE notification_type IN ('timesheet.queried', 'timesheet.withdrawn');
DROP FUNCTION app.project_timesheet_entries(uuid, date, date);
DROP FUNCTION app.query_timesheet_entry(uuid, text);
DROP TABLE timesheet_queries;
DROP FUNCTION app.withdraw_timesheet_week(uuid);
DROP FUNCTION app.timesheet_week_send_back(uuid, uuid, uuid);
-- The week guard as migration 00075 left it.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_timesheet_week() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.employee_id <> OLD.employee_id OR NEW.week_start <> OLD.week_start THEN
    RAISE EXCEPTION 'a timesheet week keeps its employee and dates' USING ERRCODE = '23514';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status IN ('draft', 'rejected') AND NEW.status = 'submitted')
       OR (OLD.status = 'submitted' AND NEW.status IN ('approved', 'rejected'))
       OR (OLD.status = 'approved' AND NEW.status = 'draft' AND NEW.reopened_at IS NOT NULL AND NEW.reopened_at IS DISTINCT FROM OLD.reopened_at)) THEN
    RAISE EXCEPTION 'timesheet week % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'submitted' AND OLD.status <> 'submitted' AND NOT EXISTS (
       SELECT 1 FROM public.approval_requests r
        WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.approval_request_id
          AND r.request_type = 'timesheet.week' AND r.subject_id = NEW.id AND r.status = 'pending') THEN
    RAISE EXCEPTION 'timesheet week % is submitted only with its own pending request', OLD.id USING ERRCODE = '23514';
  END IF;
  IF NEW.status = OLD.status AND (NEW.decision_comment IS DISTINCT FROM OLD.decision_comment
                                  OR NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id) THEN
    RAISE EXCEPTION 'timesheet week % changes its decision only with its status', OLD.id USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
