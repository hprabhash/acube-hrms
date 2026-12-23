-- +goose Up
-- Migration 00235 (Z-92f; owner decision D-48, 2026-12-23; KL-100; IMP-377): the company's Privacy
-- and Acceptable use texts.
--   1. legal_texts, one row per company: privacy_text and acceptable_use_text, null until the
--      company supplies them (the pages then say the text is to be supplied by the company). Every
--      bound user of the company reads them; an org admin (all-branch organization.settings.manage)
--      changes them.
--   2. The new policy area legal ("Privacy and acceptable use"): every change is a version
--      (IMP-152), and an org admin's lock stops changes. The agent supplies no legal wording.
--   3. The audit action organization.legal_texts_updated (recorded by the API without the text).
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
CREATE TABLE legal_texts (
  tenant_id            uuid PRIMARY KEY REFERENCES tenants (id),
  privacy_text         text CHECK (privacy_text IS NULL OR length(btrim(privacy_text)) BETWEEN 1 AND 20000),
  acceptable_use_text  text CHECK (acceptable_use_text IS NULL OR length(btrim(acceptable_use_text)) BETWEEN 1 AND 20000),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE legal_texts IS 'Per company: its Privacy and Acceptable use texts (Z-92f, D-48, IMP-377), area legal; null until the company supplies them.';
COMMENT ON COLUMN legal_texts.privacy_text IS 'The company''s privacy notice as plain text (paragraphs separated by blank lines), at most 20,000 characters; null: to be supplied by the company.';
COMMENT ON COLUMN legal_texts.acceptable_use_text IS 'The company''s acceptable use policy as plain text, at most 20,000 characters; null: to be supplied by the company.';
SELECT app.apply_tenant_policy('legal_texts');
INSERT INTO legal_texts (tenant_id) SELECT id FROM tenants;
CREATE TRIGGER legal_texts_updated_at BEFORE UPDATE ON legal_texts FOR EACH ROW EXECUTE FUNCTION app.set_updated_at();
CREATE TRIGGER legal_texts_no_delete BEFORE DELETE ON legal_texts FOR EACH ROW EXECUTE FUNCTION app.reject_change();

-- +goose StatementBegin
CREATE FUNCTION app.add_legal_texts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  INSERT INTO public.legal_texts (tenant_id) VALUES (NEW.id);
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.add_legal_texts() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER tenants_legal_texts AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION app.add_legal_texts();

REVOKE ALL ON legal_texts FROM acube_app, acube_platform;
GRANT SELECT ON legal_texts TO acube_app;
GRANT UPDATE (privacy_text, acceptable_use_text) ON legal_texts TO acube_app;
-- Every bound user of the company reads them (row security keeps them to the company).
CREATE POLICY legal_texts_update ON legal_texts AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('organization.settings.manage')) WITH CHECK (app.bound_user_all_scope('organization.settings.manage'));

-- 2.
INSERT INTO app.policy_setting_areas (key, title, store_table, lock_tables, owner_permission, period_kind, statutory, default_source, screen_path, sort_order) VALUES
  ('legal', 'Privacy and acceptable use', 'legal_texts', '{legal_texts}', 'organization.settings.manage', 'none', false,
   'No text yet: to be supplied by the company (owner decision D-48, IMP-377)', '/admin/settings/legal', 24);
INSERT INTO public.policy_setting_versions (tenant_id, area, version, value, effective_from, source, changed_by)
SELECT x.id, 'legal', 1, x.value, NULL, (SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'legal'), NULL
  FROM (SELECT tn.id, app.policy_setting_snapshot(tn.id, 'legal') AS value FROM public.tenants tn) x
 WHERE x.value IS NOT NULL;
CREATE CONSTRAINT TRIGGER zz_policy_setting_version AFTER INSERT OR UPDATE OR DELETE ON legal_texts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.record_policy_setting_version('legal');
CREATE TRIGGER a_policy_setting_lock BEFORE INSERT OR UPDATE OR DELETE ON legal_texts
  FOR EACH ROW EXECUTE FUNCTION app.policy_setting_lock_guard('legal');

-- 3.
INSERT INTO app.application_audit_actions (action) VALUES ('organization.legal_texts_updated');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00235 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'organization.legal_texts_updated';
DROP TRIGGER a_policy_setting_lock ON legal_texts;
DROP TRIGGER zz_policy_setting_version ON legal_texts;
ALTER TABLE policy_setting_versions DISABLE TRIGGER policy_setting_versions_append_only;
DELETE FROM policy_setting_versions WHERE area = 'legal';
ALTER TABLE policy_setting_versions ENABLE TRIGGER policy_setting_versions_append_only;
ALTER TABLE policy_setting_locks DISABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM policy_setting_locks WHERE area = 'legal';
ALTER TABLE policy_setting_locks ENABLE TRIGGER policy_setting_locks_no_delete;
DELETE FROM app.policy_setting_areas WHERE key = 'legal';
DROP TRIGGER tenants_legal_texts ON tenants;
DROP FUNCTION app.add_legal_texts();
DROP TABLE legal_texts;
