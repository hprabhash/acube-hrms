-- +goose Up
-- Z-39b (KL-166): appraisal reminders.
-- 1. appraisal_settings.reminder_days (3; 0 to 30; 0 turns automatic reminders off): an operational
--    agent default, provisional, versioned and lockable with the appraisals area.
-- 2. appraisal_reminder_runs and app.appraisal_reminder_run(day), for the worker: that many days
--    before a cycle's self-review due date, the employees whose self-review waits are reminded
--    (appraisal.self_review_due); that many days before ratings are due, the appraisers whose rating
--    waits (appraisal.rating_reminder). Each once per cycle; removed appraisals are left out.
-- 3. appraisal_nudges: HR's own reminder from the cycle page, once a day per cycle and kind,
--    append-only, by appraisals.manage.
-- 4. appraisal.ready_for_sign_off: HR covering the employee is told when a rating is in (the API).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
ALTER TABLE appraisal_settings ADD COLUMN reminder_days smallint NOT NULL DEFAULT 3
  CONSTRAINT appraisal_settings_reminder_days_check CHECK (reminder_days BETWEEN 0 AND 30);
COMMENT ON COLUMN appraisal_settings.reminder_days IS 'Z-39b (KL-166): how many days before each due date the people a cycle waits for are reminded (3; 0 = no automatic reminders). Agent default, provisional.';
GRANT UPDATE (reminder_days) ON appraisal_settings TO acube_app;

-- 2.
CREATE TABLE appraisal_reminder_runs (
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  cycle_id   uuid NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('self_review', 'rating')),
  run_on     date NOT NULL,
  recipients integer NOT NULL CHECK (recipients >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, cycle_id, kind),
  FOREIGN KEY (tenant_id, cycle_id) REFERENCES appraisal_cycles (tenant_id, id)
);
COMMENT ON TABLE appraisal_reminder_runs IS 'Z-39b (KL-166): the automatic appraisal reminders sent for a cycle, each kind once. Written by the worker only.';
SELECT app.apply_tenant_policy('appraisal_reminder_runs');
CREATE TRIGGER appraisal_reminder_runs_append_only BEFORE UPDATE OR DELETE ON appraisal_reminder_runs FOR EACH ROW EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON appraisal_reminder_runs FROM acube_app, acube_platform;
GRANT SELECT ON appraisal_reminder_runs TO acube_app;
CREATE POLICY appraisal_reminder_runs_select ON appraisal_reminder_runs AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_has_permission('appraisals.manage'));

-- +goose StatementBegin
CREATE FUNCTION app.appraisal_reminder_run(p_today date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  c record;
  v_waiting uuid[];
  v_sent integer := 0;
BEGIN
  IF p_today IS NULL THEN
    RAISE EXCEPTION 'give a day' USING ERRCODE = '22023';
  END IF;
  FOR c IN SELECT y.tenant_id, y.id, y.self_review_due, y.manager_review_due, s.reminder_days
             FROM public.appraisal_cycles y
             JOIN public.tenants t ON t.id = y.tenant_id AND t.status = 'active'
             JOIN public.appraisal_settings s ON s.tenant_id = y.tenant_id
            WHERE y.status = 'open' AND s.reminder_days > 0
            ORDER BY y.tenant_id, y.id LOOP
    -- Self-reviews, the set days before they are due.
    IF c.self_review_due IS NOT NULL AND p_today >= c.self_review_due - c.reminder_days AND p_today < c.self_review_due
       AND NOT EXISTS (SELECT 1 FROM public.appraisal_reminder_runs x WHERE x.tenant_id = c.tenant_id AND x.cycle_id = c.id AND x.kind = 'self_review') THEN
      v_waiting := ARRAY(SELECT a.employee_id FROM public.appraisals a
                          WHERE a.tenant_id = c.tenant_id AND a.cycle_id = c.id AND a.stage = 'self_review' AND a.removed_at IS NULL);
      PERFORM app.notify_in(c.tenant_id, 'appraisal.self_review_due', NULL, v_waiting,
                            jsonb_build_object('date', to_char(c.self_review_due, 'FMDD Mon YYYY')), true);
      INSERT INTO public.appraisal_reminder_runs (tenant_id, cycle_id, kind, run_on, recipients) VALUES (c.tenant_id, c.id, 'self_review', p_today, cardinality(v_waiting));
      v_sent := v_sent + 1;
    END IF;
    -- Ratings, the set days before they are due: appraisals waiting for the rating, or still at the
    -- self-review once it is past due (the appraiser may rate then).
    IF p_today >= c.manager_review_due - c.reminder_days AND p_today < c.manager_review_due
       AND NOT EXISTS (SELECT 1 FROM public.appraisal_reminder_runs x WHERE x.tenant_id = c.tenant_id AND x.cycle_id = c.id AND x.kind = 'rating') THEN
      v_waiting := ARRAY(SELECT DISTINCT a.appraiser_employee_id FROM public.appraisals a
                          WHERE a.tenant_id = c.tenant_id AND a.cycle_id = c.id AND a.removed_at IS NULL AND a.appraiser_employee_id IS NOT NULL
                            AND (a.stage = 'manager_review' OR (a.stage = 'self_review' AND c.self_review_due < p_today)));
      PERFORM app.notify_in(c.tenant_id, 'appraisal.rating_reminder', NULL, v_waiting,
                            jsonb_build_object('date', to_char(c.manager_review_due, 'FMDD Mon YYYY')), true);
      INSERT INTO public.appraisal_reminder_runs (tenant_id, cycle_id, kind, run_on, recipients) VALUES (c.tenant_id, c.id, 'rating', p_today, cardinality(v_waiting));
      v_sent := v_sent + 1;
    END IF;
  END LOOP;
  RETURN v_sent;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.appraisal_reminder_run(date) FROM PUBLIC, acube_app, acube_platform;
GRANT EXECUTE ON FUNCTION app.appraisal_reminder_run(date) TO acube_worker;
COMMENT ON FUNCTION app.appraisal_reminder_run(date) IS 'Z-39b (KL-166): for the worker, on the company''s day: reminds those a cycle waits for, the settings'' days before each due date, each kind once per cycle. Returns the rounds sent.';

-- 3.
CREATE TABLE appraisal_nudges (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  cycle_id   uuid NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('self_review', 'rating')),
  nudged_on  date NOT NULL,
  nudged_by  uuid NOT NULL,
  recipients integer NOT NULL CHECK (recipients >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, cycle_id, kind, nudged_on),
  FOREIGN KEY (tenant_id, cycle_id) REFERENCES appraisal_cycles (tenant_id, id),
  FOREIGN KEY (tenant_id, nudged_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE appraisal_nudges IS 'Z-39b (KL-166): HR''s own reminder of the people a cycle waits for, once a day per cycle and kind; the day and who are the database''s. Never changed.';
SELECT app.apply_tenant_policy('appraisal_nudges');
CREATE TRIGGER appraisal_nudges_append_only BEFORE UPDATE OR DELETE ON appraisal_nudges FOR EACH ROW EXECUTE FUNCTION app.reject_change();
-- +goose StatementBegin
CREATE FUNCTION app.appraisal_nudge_stamp() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL OR NOT app.current_user_has_permission('appraisals.manage') THEN
    RAISE EXCEPTION 'only appraisals.manage reminds' USING ERRCODE = '42501';
  END IF;
  NEW.nudged_on := app.company_today(NEW.tenant_id);
  NEW.nudged_by := app.current_user_id();
  NEW.created_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.appraisal_nudge_stamp() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER appraisal_nudges_stamp BEFORE INSERT ON appraisal_nudges FOR EACH ROW EXECUTE FUNCTION app.appraisal_nudge_stamp();
REVOKE ALL ON appraisal_nudges FROM acube_app, acube_platform;
GRANT SELECT ON appraisal_nudges TO acube_app;
GRANT INSERT (tenant_id, cycle_id, kind, recipients) ON appraisal_nudges TO acube_app;
CREATE POLICY appraisal_nudges_select ON appraisal_nudges AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.current_user_has_permission('appraisals.manage'));
CREATE POLICY appraisal_nudges_insert ON appraisal_nudges AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.current_user_has_permission('appraisals.manage'));
INSERT INTO app.application_audit_actions (action) VALUES ('appraisal.reminded');

-- 2. and 4. The notices: titles carry a date only.
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'appraisal.self_review_due', 'system', 'Your self-review is due on {date}', '/appraisals', true, false, 'Appraisals', 'Self-review due',
       'To employees whose self-review waits, the appraisal settings'' days before it is due, or when HR reminds them', 'Your self-review is due soon',
       'Hi {first_name}, your self-review at {company} is due soon. Sign in to write it.'
  FROM app.notification_types;
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'appraisal.rating_reminder', 'approvals', 'Appraisal ratings are due on {date}', '/appraisals/team', true, false, 'Appraisals', 'Ratings due soon',
       'To appraisers whose rating waits, the appraisal settings'' days before ratings are due, or when HR reminds them', 'Appraisal ratings are due soon',
       'Hi {first_name}, appraisals at {company} are waiting for your rating. Sign in to rate them.'
  FROM app.notification_types;
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'appraisal.ready_for_sign_off', 'approvals', 'An appraisal is ready for your sign-off', '/hr/appraisals', true, false, 'Appraisals', 'Ready for sign-off',
       'To HR covering the employee when the appraiser rates an appraisal', 'An appraisal is ready for sign-off',
       'Hi {first_name}, an appraisal at {company} is rated and waits for your sign-off.'
  FROM app.notification_types;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00200 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM notification_deliveries d USING notifications n WHERE d.notification_id = n.id
   AND n.notification_type IN ('appraisal.self_review_due', 'appraisal.rating_reminder', 'appraisal.ready_for_sign_off');
DELETE FROM notifications WHERE notification_type IN ('appraisal.self_review_due', 'appraisal.rating_reminder', 'appraisal.ready_for_sign_off');
DELETE FROM notification_templates WHERE notification_type IN ('appraisal.self_review_due', 'appraisal.rating_reminder', 'appraisal.ready_for_sign_off');
DELETE FROM app.notification_types WHERE notification_type IN ('appraisal.self_review_due', 'appraisal.rating_reminder', 'appraisal.ready_for_sign_off');
DELETE FROM app.application_audit_actions WHERE action = 'appraisal.reminded';
DROP TABLE appraisal_nudges;
DROP FUNCTION app.appraisal_nudge_stamp();
DROP FUNCTION app.appraisal_reminder_run(date);
DROP TABLE appraisal_reminder_runs;
REVOKE UPDATE (reminder_days) ON appraisal_settings FROM acube_app;
ALTER TABLE appraisal_settings DROP COLUMN reminder_days;
