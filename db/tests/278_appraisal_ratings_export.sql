-- Migration 00268 (UX-E-407, owner decision D-78 (7); D-08): "Export ratings" is its own permission,
-- appraisals.export, sensitive and held by no role by default (an organisation administrator may
-- assign it), with its export kind, its audit name and its check in app.record_export. Red first:
-- before 00268 none of it exists. The export itself is tested in the API. Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT code || ':' || sensitive || ':' || delegation_policy || ':' || scope FROM app.permission_codes WHERE code = 'appraisals.export'),
  'appraisals.export:true:admin_assignable:tenant', 'one sensitive permission an administrator may assign');
SELECT pg_temp.assert_eq((SELECT string_agg(role_key || ':' || grant_kind, ',') FROM app.default_role_permissions WHERE permission_code = 'appraisals.export'),
  'org_admin:may_assign', 'no role uses it by default');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM public.role_permissions rp JOIN public.roles r ON r.tenant_id = rp.tenant_id AND r.id = rp.role_id
  WHERE rp.permission_code = 'appraisals.export' AND (rp.grant_kind <> 'may_assign' OR r.key <> 'org_admin')), 0, 'and no existing role was given it to use');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action = 'appraisals.ratings_exported'), 1, 'audited');
SELECT pg_temp.assert_eq((SELECT pg_get_constraintdef(oid) ~ 'asset_requests.*appraisal_ratings' FROM pg_constraint WHERE conname = 'export_jobs_kind_check'),
  true, 'an export kind of its own');
SELECT pg_temp.assert_eq((SELECT prosrc ~ $re$'appraisal_ratings' THEN app\.current_user_has_permission\('appraisals\.export'\)$re$
    AND prosrc ~ $re$'asset_requests' THEN app\.current_user_has_permission\('assets\.requests\.export'\)$re$
  FROM pg_proc WHERE proname = 'record_export'), true, 'the kind checks its own permission, and the other kinds keep theirs');
