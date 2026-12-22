-- Migration 00054 (IMP-128, KL-110): an onboarding reader's counts cover only the items they may
-- read. The spec ("IMP-121 and IMP-122", point 4) gives onboarding.manage every item,
-- onboarding.it (it_admin) IT's items only, onboarding.view (payroll) the payroll items, and the
-- joiner their own checklist; a user holding several codes sees the union, each code within its
-- branches. The rows already follow it (onboarding_items_select, 00052). app.onboarding_counts,
-- the definer aggregate behind progress, readiness, the key figures and the attention list,
-- counted every item for anyone who reads the onboarding, so IT and payroll learned how many of
-- the joiner's and HR's items were done, by group and owner, and when the joiner last ticked one.
-- It now applies the same rule per item as the row policy, so a reader's figures describe exactly
-- the items they are shown. Signature, security mode, settings and grants are unchanged.

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.onboarding_counts(p_onboarding uuid)
RETURNS TABLE (item_group text, owner text, done integer, total integer, last_done_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT i.item_group, i.owner, (count(*) FILTER (WHERE i.state <> 'pending'))::integer, count(*)::integer,
         max(coalesce(i.verified_at, i.done_at))
    FROM public.onboarding_items i
    JOIN public.onboardings o ON o.tenant_id = i.tenant_id AND o.id = i.onboarding_id
   WHERE i.tenant_id = app.current_tenant_id() AND i.onboarding_id = p_onboarding
     AND (app.bound_user_covers_joiner('onboarding.manage', o.employee_id) OR app.bound_user_is_employee(o.employee_id)
          OR (i.owner = 'it' AND app.bound_user_covers_joiner('onboarding.it', o.employee_id))
          OR (i.item_group = 'payroll' AND app.bound_user_covers_joiner('onboarding.view', o.employee_id)))
   GROUP BY i.item_group, i.owner
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008; added 2026-12-22,
-- when db/scripts/check-down-guards.sh found it missing.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00054 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.onboarding_counts(p_onboarding uuid)
RETURNS TABLE (item_group text, owner text, done integer, total integer, last_done_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT i.item_group, i.owner, (count(*) FILTER (WHERE i.state <> 'pending'))::integer, count(*)::integer,
         max(coalesce(i.verified_at, i.done_at))
    FROM public.onboarding_items i
    JOIN public.onboardings o ON o.tenant_id = i.tenant_id AND o.id = i.onboarding_id
   WHERE i.tenant_id = app.current_tenant_id() AND i.onboarding_id = p_onboarding
     AND (app.bound_user_covers_joiner('onboarding.manage', o.employee_id) OR app.bound_user_covers_joiner('onboarding.it', o.employee_id)
          OR app.bound_user_covers_joiner('onboarding.view', o.employee_id) OR app.bound_user_is_employee(o.employee_id))
   GROUP BY i.item_group, i.owner
$$;
-- +goose StatementEnd
