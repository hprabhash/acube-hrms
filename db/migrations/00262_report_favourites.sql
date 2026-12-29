-- +goose Up
-- UX-E-415 (D-79, owner 2026-12-27): report favourites. A reports.view holder stars reports for
-- themselves; the stars list first in the report library. A personal preference: the database sets
-- the user, nobody else reads or changes another's stars, and starring changes nothing the person
-- may open. Not audited (no record of anyone's data).
CREATE TABLE report_favourites (
  tenant_id  uuid NOT NULL REFERENCES tenants (id),
  user_id    uuid NOT NULL DEFAULT app.current_user_id(),
  report_key text NOT NULL CHECK (report_key IN ('headcount', 'movement', 'leave', 'attendance', 'timesheets', 'billable_expenses',
                                                 'project_income', 'utilisation', 'assets', 'helpdesk', 'claims_advances', 'access_review')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, report_key),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE report_favourites IS 'A report a person starred (UX-E-415; D-79, owner 2026-12-27), listed first in their report library. Theirs only; never shared.';
SELECT app.apply_tenant_policy('report_favourites');

REVOKE ALL ON report_favourites FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON report_favourites TO acube_app;
GRANT INSERT (tenant_id, report_key) ON report_favourites TO acube_app;
CREATE POLICY report_favourites_own ON report_favourites AS RESTRICTIVE TO acube_app
  USING (user_id = app.current_user_id() AND app.current_user_has_permission('reports.view'))
  WITH CHECK (user_id = app.current_user_id() AND app.current_user_has_permission('reports.view'));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00262 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TABLE report_favourites;
