-- The audit log's sensitive views, result, source and changes (UX-B-039 to UX-B-042; owner
-- decisions D-79 and D-80 (4), 2026-12-27):
-- * audit_events.sensitive (D-80 (4)): what a read by someone else showed, one of bank, pan,
--   aadhaar, salary, payslip or document. The API marks the event when it records the read and the
--   person read is not the reader; a read of one's own record is never marked. Only the read
--   actions of app.sensitive_read_actions may carry each mark (a restrictive policy), so a mark
--   cannot be put on any other event. These events form the log's "Sensitive data" category and
--   its "Sensitive views" figure.
-- * audit_events.client: the user agent of the session the event was made in, beside the address
--   (ip) the bound-context trigger already copies from the session; at most 300 characters.
-- * audit_events.changes: for a change of company settings, each field with its value before and
--   after ([{field, before, after}]); never a person's data, a secret or a sensitive value. Other
--   events name their changed fields in details, as before.
--   The company's settings tables (one row each) note their changed fields in the transaction
--   (app.note_settings_changes, after update), and the next *settings_updated event of the
--   transaction takes them, so every settings writer gives its changes without its own code.
--   Bookkeeping columns (tenant_id, created_at, updated_at, version, any *_by) are left out; a text longer
--   than 200 characters is shortened. Each noted change carries its table, and an event takes only
--   its own table's, so two areas' changes in one transaction stay apart.
-- * app.audit_result(action): success, or failure for the refused and failed attempts, named
--   (a failed or refused sign-in or two-step code, a failed or locked re-authentication); an event records an outcome, so the
--   result follows from its name and is not stored twice.
-- * app.audit_summary_today() also counts the day's sensitive views.
-- * employee.aadhaar_viewed: a read of a person's Aadhaar details by someone else, newly audited.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
CREATE TABLE app.sensitive_read_actions (
  action text PRIMARY KEY,
  kind   text NOT NULL CHECK (kind IN ('bank', 'pan', 'aadhaar', 'salary', 'payslip', 'document'))
);
COMMENT ON TABLE app.sensitive_read_actions IS 'D-80 (4): the read actions that may carry each sensitive mark on an audit event.';
INSERT INTO app.sensitive_read_actions (action, kind) VALUES
  ('employee.bank_accounts_viewed', 'bank'),
  ('employee.pan_revealed', 'pan'),
  ('employee.aadhaar_viewed', 'aadhaar'),
  ('employee_salary.viewed', 'salary'),
  ('employee_salary.ctc_review_viewed', 'salary'),
  ('payroll_run.viewed', 'payslip'),
  ('file.download_link_issued', 'document');
REVOKE ALL ON app.sensitive_read_actions FROM PUBLIC;
GRANT SELECT ON app.sensitive_read_actions TO acube_app;

INSERT INTO app.application_audit_actions (action) VALUES ('employee.aadhaar_viewed');

ALTER TABLE audit_events
  ADD COLUMN sensitive text CHECK (sensitive IN ('bank', 'pan', 'aadhaar', 'salary', 'payslip', 'document')),
  ADD COLUMN client text CHECK (length(client) <= 300),
  ADD COLUMN changes jsonb CHECK (jsonb_typeof(changes) = 'array' AND jsonb_array_length(changes) BETWEEN 1 AND 50);
COMMENT ON COLUMN audit_events.sensitive IS 'D-80 (4): what a read by someone else showed (bank, pan, aadhaar, salary, payslip, document); null for every other event.';
COMMENT ON COLUMN audit_events.client IS 'The user agent of the session the event was made in (set by the bound-context trigger), at most 300 characters.';
COMMENT ON COLUMN audit_events.changes IS 'A change of company settings: [{field, before, after}]; never a person''s data, a secret or a sensitive value.';
GRANT INSERT (sensitive, changes), SELECT (sensitive, client, changes) ON audit_events TO acube_app;
CREATE POLICY audit_sensitive_reads ON audit_events AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (sensitive IS NULL OR EXISTS (SELECT 1 FROM app.sensitive_read_actions s WHERE s.action = audit_events.action AND s.kind = audit_events.sensitive));
CREATE INDEX audit_events_sensitive_idx ON audit_events (tenant_id, occurred_at DESC) WHERE sensitive IS NOT NULL;

-- A settings row's changed fields, kept in the transaction for the audit event that follows, each
-- with its table; a text longer than 200 characters is shortened. Invoker: it reads no table.
-- +goose StatementBegin
CREATE FUNCTION app.note_settings_changes() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  noted jsonb := coalesce(nullif(current_setting('app.settings_changes', true), '')::jsonb, '[]');
  diff jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(jsonb_build_object('table', TG_TABLE_NAME, 'field', o.key,
           'before', CASE WHEN jsonb_typeof(o.value) = 'string' AND length(o.value #>> '{}') > 200 THEN to_jsonb(left(o.value #>> '{}', 200) || '…') ELSE o.value END,
           'after', CASE WHEN jsonb_typeof(n.value) = 'string' AND length(n.value #>> '{}') > 200 THEN to_jsonb(left(n.value #>> '{}', 200) || '…') ELSE n.value END)
           ORDER BY o.key), '[]')
    INTO diff
    FROM jsonb_each(to_jsonb(OLD)) o JOIN jsonb_each(to_jsonb(NEW)) n USING (key)
   WHERE o.value IS DISTINCT FROM n.value
     AND o.key NOT IN ('tenant_id', 'created_at', 'updated_at', 'version') AND o.key !~ '_by$';
  PERFORM set_config('app.settings_changes', (noted || diff)::text, true);
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.note_settings_changes() FROM PUBLIC;
CREATE TRIGGER notification_settings_note_changes AFTER UPDATE ON notification_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER appraisal_settings_note_changes AFTER UPDATE ON appraisal_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER approval_settings_note_changes AFTER UPDATE ON approval_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER asset_settings_note_changes AFTER UPDATE ON asset_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER attendance_settings_note_changes AFTER UPDATE ON attendance_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER aadhaar_settings_note_changes AFTER UPDATE ON aadhaar_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER employee_record_settings_note_changes AFTER UPDATE ON employee_record_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER exit_settings_note_changes AFTER UPDATE ON exit_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER helpdesk_settings_note_changes AFTER UPDATE ON helpdesk_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER leave_settings_note_changes AFTER UPDATE ON leave_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER onboarding_settings_note_changes AFTER UPDATE ON onboarding_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER loan_settings_note_changes AFTER UPDATE ON loan_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER statutory_output_settings_note_changes AFTER UPDATE ON statutory_output_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER policy_settings_note_changes AFTER UPDATE ON policy_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER retention_settings_note_changes AFTER UPDATE ON retention_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER project_settings_note_changes AFTER UPDATE ON project_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER claim_settings_note_changes AFTER UPDATE ON claim_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();
CREATE TRIGGER timesheet_settings_note_changes AFTER UPDATE ON timesheet_settings FOR EACH ROW EXECUTE FUNCTION app.note_settings_changes();

-- The bound-context trigger (00023) also copies the session's user agent, and gives a settings
-- event the changes its transaction noted, then forgets them.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.audit_bound_context() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record; noted jsonb;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NOT NULL THEN
    SELECT s.ip, left(s.user_agent, 300) INTO NEW.ip, NEW.client
      FROM public.sessions s WHERE s.id = b.session_id AND s.tenant_id = b.tenant_id;
  END IF;
  -- A settings event takes the changes noted for its own table (its record type, or its module's
  -- settings table: notification.settings_updated is notification_settings) and leaves the rest.
  IF right(NEW.action, 16) = 'settings_updated' THEN
    noted := coalesce(nullif(current_setting('app.settings_changes', true), '')::jsonb, '[]');
    IF NEW.changes IS NULL THEN
      NEW.changes := (SELECT jsonb_agg(c - 'table') FROM (
                        SELECT c FROM jsonb_array_elements(noted) c
                         WHERE c->>'table' IN (NEW.entity_type, split_part(NEW.action, '.', 1) || '_settings') LIMIT 50) x);
    END IF;
    PERFORM set_config('app.settings_changes',
      (SELECT coalesce(jsonb_agg(c), '[]')::text FROM jsonb_array_elements(noted) c
        WHERE c->>'table' NOT IN (NEW.entity_type, split_part(NEW.action, '.', 1) || '_settings')), true);
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.audit_result(p_action text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN p_action IN ('auth.sign_in_failed', 'auth.oidc_sign_in_failed', 'auth.two_step_failed', 'auth.reauth_failed',
                                'auth.reauth_locked', 'auth.sign_in_network_refused', 'auth.sign_in_refused_exited')
              THEN 'failure' ELSE 'success' END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.audit_result(text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.audit_result(text) TO acube_app;
-- The log's rare filters read these, not the whole log (UX-B-040: failed events, settings changes).
CREATE INDEX audit_events_failure_idx ON audit_events (tenant_id, occurred_at DESC) WHERE app.audit_result(action) = 'failure';
CREATE INDEX audit_events_settings_idx ON audit_events (tenant_id, occurred_at DESC) WHERE right(action, 16) = 'settings_updated';

DROP FUNCTION app.audit_summary_today();
-- +goose StatementBegin
CREATE FUNCTION app.audit_summary_today()
RETURNS TABLE (today date, events bigint, failed_sign_ins bigint, sensitive_views bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT d.today, count(a.id), count(a.id) FILTER (WHERE a.action IN ('auth.sign_in_failed', 'auth.oidc_sign_in_failed')),
         count(a.id) FILTER (WHERE a.sensitive IS NOT NULL)
    FROM (SELECT t.id, (now() AT TIME ZONE t.timezone)::date AS today, t.timezone
            FROM public.tenants t
           WHERE t.id = app.current_tenant_id() AND app.bound_user_all_scope('audit.view')) d
    LEFT JOIN public.audit_events a ON a.tenant_id = d.id
         AND a.occurred_at >= (d.today::timestamp AT TIME ZONE d.timezone)
         AND a.occurred_at < ((d.today + 1)::timestamp AT TIME ZONE d.timezone)
   GROUP BY d.today
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.audit_summary_today() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.audit_summary_today() TO acube_app;
COMMENT ON FUNCTION app.audit_summary_today() IS 'UX-B-039: the bound company''s date and its audit events, failed sign-ins and sensitive views (D-80 (4)) of that day, for a caller holding audit.view for all branches; no row for anyone else.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00273 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.audit_summary_today();
-- +goose StatementBegin
CREATE FUNCTION app.audit_summary_today()
RETURNS TABLE (today date, events bigint, failed_sign_ins bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT d.today, count(a.id), count(a.id) FILTER (WHERE a.action IN ('auth.sign_in_failed', 'auth.oidc_sign_in_failed'))
    FROM (SELECT t.id, (now() AT TIME ZONE t.timezone)::date AS today, t.timezone
            FROM public.tenants t
           WHERE t.id = app.current_tenant_id() AND app.bound_user_all_scope('audit.view')) d
    LEFT JOIN public.audit_events a ON a.tenant_id = d.id
         AND a.occurred_at >= (d.today::timestamp AT TIME ZONE d.timezone)
         AND a.occurred_at < ((d.today + 1)::timestamp AT TIME ZONE d.timezone)
   GROUP BY d.today
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.audit_summary_today() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.audit_summary_today() TO acube_app;
DROP INDEX audit_events_settings_idx;
DROP INDEX audit_events_failure_idx;
DROP FUNCTION app.audit_result(text);
DROP TRIGGER notification_settings_note_changes ON notification_settings;
DROP TRIGGER appraisal_settings_note_changes ON appraisal_settings;
DROP TRIGGER approval_settings_note_changes ON approval_settings;
DROP TRIGGER asset_settings_note_changes ON asset_settings;
DROP TRIGGER attendance_settings_note_changes ON attendance_settings;
DROP TRIGGER aadhaar_settings_note_changes ON aadhaar_settings;
DROP TRIGGER employee_record_settings_note_changes ON employee_record_settings;
DROP TRIGGER exit_settings_note_changes ON exit_settings;
DROP TRIGGER helpdesk_settings_note_changes ON helpdesk_settings;
DROP TRIGGER leave_settings_note_changes ON leave_settings;
DROP TRIGGER onboarding_settings_note_changes ON onboarding_settings;
DROP TRIGGER loan_settings_note_changes ON loan_settings;
DROP TRIGGER statutory_output_settings_note_changes ON statutory_output_settings;
DROP TRIGGER policy_settings_note_changes ON policy_settings;
DROP TRIGGER retention_settings_note_changes ON retention_settings;
DROP TRIGGER project_settings_note_changes ON project_settings;
DROP TRIGGER claim_settings_note_changes ON claim_settings;
DROP TRIGGER timesheet_settings_note_changes ON timesheet_settings;
DROP FUNCTION app.note_settings_changes();
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.audit_bound_context() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM app.current_binding();
  IF b.session_id IS NOT NULL THEN
    NEW.ip := (SELECT s.ip FROM public.sessions s WHERE s.id = b.session_id AND s.tenant_id = b.tenant_id);
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
DROP INDEX audit_events_sensitive_idx;
DROP POLICY audit_sensitive_reads ON audit_events;
ALTER TABLE audit_events DROP COLUMN changes, DROP COLUMN client, DROP COLUMN sensitive;
DELETE FROM app.application_audit_actions WHERE action = 'employee.aadhaar_viewed';
DROP TABLE app.sensitive_read_actions;
