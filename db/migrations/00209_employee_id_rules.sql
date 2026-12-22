-- +goose Up
-- Z-41a (owner decision D-32; BR-HR-001, HR-003; IMP-339). Employee ID rules:
-- 1. A code is the company's prefix, a hyphen and a six-digit number from 000001; after 999999 the
--    number grows to seven digits (PREFIX-1000000) and earlier codes keep six (D-32 (3)). The
--    sequence now runs to 9,999,999.
-- 2. employees.code_legacy marks a code kept exactly from a company's earlier system (D-32 (2)),
--    written only by the import (Z-43): upper-case letters, digits and - / _ . (sign-in compares
--    upper case), up to 30 characters, unique across the platform like every code. A legacy code
--    in the company's own format moves the counter past it, so new codes continue from the
--    highest number in use.
-- 3. A code in the format that is not legacy must be the canonical form of a number. In a bound
--    transaction (anyone using the product) it may not be ahead of the counter (D-32 (5)); an
--    owner-level insert moves the counter past it. Numbers are never reused (D-32 (4): the counter
--    only rises).
-- 4. app.set_employee_id_prefix: an org admin (all-branch organization.settings.manage) changes the
--    prefix only while the company has no employee (D-32 (1)); after the first, it is locked. It
--    takes the counter's row lock, as issuing a code does, so the two never cross.
-- 5. app.employee_id_state: the prefix, the next code and whether the prefix is locked, for the
--    company's organisation settings readers.
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

INSERT INTO app.application_audit_actions (action) VALUES ('organization.employee_id_prefix_changed');

-- +goose StatementBegin
DO $$
DECLARE c text;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.employees'::regclass AND contype = 'c'
            AND pg_get_constraintdef(oid) LIKE '%employee_code%' LOOP
    EXECUTE format('ALTER TABLE public.employees DROP CONSTRAINT %I', c);
  END LOOP;
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.employee_id_sequences'::regclass AND contype = 'c'
            AND pg_get_constraintdef(oid) LIKE '%next_value%' LOOP
    EXECUTE format('ALTER TABLE public.employee_id_sequences DROP CONSTRAINT %I', c);
  END LOOP;
END
$$;
-- +goose StatementEnd
ALTER TABLE employees ADD COLUMN code_legacy boolean NOT NULL DEFAULT false;
ALTER TABLE employees ADD CONSTRAINT employees_employee_code_check CHECK (
  CASE WHEN code_legacy THEN employee_code ~ '^[A-Z0-9][A-Z0-9/_.-]{0,29}$'
       ELSE employee_code ~ '^[A-Z][A-Z0-9]{1,9}-[0-9]{6,7}$' END);
COMMENT ON COLUMN employees.code_legacy IS 'The code was kept exactly from the company''s earlier system (Z-41a, owner decision D-32 (2)); written only by the import. Otherwise the code is the company''s prefix and a number the counter issued.';
ALTER TABLE employee_id_sequences ADD CONSTRAINT employee_id_sequences_next_value_check CHECK (next_value BETWEEN 1 AND 10000000);

-- A number as a code's digits: six, zero-padded, or more from 1,000,000 (lpad would cut it).
-- +goose StatementBegin
CREATE FUNCTION app.employee_code_number(n bigint) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp
AS $$ SELECT CASE WHEN n > 999999 THEN n::text ELSE lpad(n::text, 6, '0') END $$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_code_number(bigint) FROM PUBLIC, acube_app, acube_platform;
COMMENT ON FUNCTION app.employee_code_number(bigint) IS 'An employee code''s digits (Z-41a, D-32 (3)): six, zero-padded, and seven from 1,000,000.';

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.next_employee_code() RETURNS text
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  tid      uuid := app.current_tenant_id();
  issued   integer;
  prefix   text;
BEGIN
  IF tid IS NULL THEN
    RAISE EXCEPTION 'no tenant is set' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.employee_id_sequences s SET next_value = s.next_value + 1
   WHERE s.tenant_id = tid
  RETURNING s.next_value - 1 INTO issued;
  IF issued IS NULL THEN
    RAISE EXCEPTION 'no employee ID sequence for this tenant' USING ERRCODE = 'P0002';
  END IF;
  SELECT t.employee_id_prefix INTO prefix FROM public.tenants t WHERE t.id = tid;
  RETURN prefix || '-' || app.employee_code_number(issued);
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_employee_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE prefix text; n bigint; nxt integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.employee_code IS DISTINCT FROM OLD.employee_code OR NEW.code_legacy IS DISTINCT FROM OLD.code_legacy THEN
      RAISE EXCEPTION 'employee identity is immutable' USING ERRCODE = 'ACB05';
    END IF;
    RETURN NEW;
  END IF;
  SELECT t.employee_id_prefix INTO prefix FROM public.tenants t WHERE t.id = NEW.tenant_id;
  IF prefix IS NULL OR NEW.employee_code IS NULL THEN
    RAISE EXCEPTION 'employee ID must use the company''s own prefix' USING ERRCODE = 'ACB05';
  END IF;
  -- The number of a code in the company's own canonical format, or null.
  IF NEW.employee_code ~ ('^' || prefix || '-[0-9]{6,7}$') THEN
    n := substr(NEW.employee_code, length(prefix) + 2)::bigint;
    IF NEW.employee_code <> prefix || '-' || app.employee_code_number(n) OR n < 1 THEN
      n := NULL;
    END IF;
  END IF;
  IF NEW.code_legacy THEN
    -- D-32 (2): kept exactly; one in the company's format moves the counter past it.
    IF n IS NOT NULL THEN
      UPDATE public.employee_id_sequences s SET next_value = greatest(s.next_value, n + 1) WHERE s.tenant_id = NEW.tenant_id;
    END IF;
    RETURN NEW;
  END IF;
  IF n IS NULL THEN
    RAISE EXCEPTION 'employee ID must use the company''s own prefix' USING ERRCODE = 'ACB05';
  END IF;
  -- D-32 (5): never ahead of the counter for anyone using the product (a bound transaction). An
  -- owner-level insert (an operator's or a test fixture's) moves the counter past it instead, so a
  -- number is still never issued twice (D-32 (4)).
  SELECT s.next_value INTO nxt FROM public.employee_id_sequences s WHERE s.tenant_id = NEW.tenant_id;
  IF nxt IS NULL OR n >= nxt THEN
    IF app.current_tenant_id() IS NOT NULL OR nxt IS NULL THEN
      RAISE EXCEPTION 'employee ID is ahead of the company''s counter' USING ERRCODE = 'ACB05';
    END IF;
    UPDATE public.employee_id_sequences s SET next_value = n + 1 WHERE s.tenant_id = NEW.tenant_id;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION app.employee_id_state() RETURNS TABLE (prefix text, next_code text, locked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT t.employee_id_prefix, t.employee_id_prefix || '-' || app.employee_code_number(s.next_value),
         EXISTS (SELECT 1 FROM public.employees e WHERE e.tenant_id = t.id)
    FROM public.tenants t JOIN public.employee_id_sequences s ON s.tenant_id = t.id
   WHERE t.id = app.current_tenant_id()
     AND (app.current_user_has_permission('organization.settings.view') OR app.current_user_has_permission('organization.settings.manage'))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_id_state() FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.employee_id_state() TO acube_app;
COMMENT ON FUNCTION app.employee_id_state() IS 'The bound company''s employee ID prefix, its next code and whether the prefix is locked (an employee exists) (Z-41a, owner decision D-32), for organisation settings readers; no row for anyone else.';

-- +goose StatementBegin
CREATE FUNCTION app.set_employee_id_prefix(p_prefix text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE tid uuid := app.current_tenant_id(); cur text;
BEGIN
  IF tid IS NULL OR NOT app.bound_user_all_scope('organization.settings.manage') THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = 'ACB04';
  END IF;
  IF p_prefix IS NULL OR p_prefix !~ '^[A-Z][A-Z0-9]{1,9}$' THEN
    RETURN 'invalid';
  END IF;
  -- The counter's row lock, which issuing a code takes too: an employee being added waits or is seen.
  PERFORM 1 FROM public.employee_id_sequences s WHERE s.tenant_id = tid FOR UPDATE;
  SELECT t.employee_id_prefix INTO cur FROM public.tenants t WHERE t.id = tid FOR UPDATE;
  IF cur = p_prefix THEN
    RETURN 'unchanged';
  END IF;
  IF EXISTS (SELECT 1 FROM public.employees e WHERE e.tenant_id = tid) THEN
    RETURN 'locked';
  END IF;
  IF EXISTS (SELECT 1 FROM public.tenants t WHERE t.employee_id_prefix = p_prefix) THEN
    RETURN 'taken';
  END IF;
  UPDATE public.tenants t SET employee_id_prefix = p_prefix WHERE t.id = tid;
  RETURN 'ok';
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.set_employee_id_prefix(text) FROM PUBLIC, acube_platform;
GRANT EXECUTE ON FUNCTION app.set_employee_id_prefix(text) TO acube_app;
COMMENT ON FUNCTION app.set_employee_id_prefix(text) IS 'An org admin''s change of the employee ID prefix (Z-41a, owner decision D-32 (1)): only while the company has no employee (else locked); a prefix of another company is taken. Returns ok, unchanged, invalid, locked or taken; the application audits it.';

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00209 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.set_employee_id_prefix(text);
DELETE FROM app.application_audit_actions WHERE action = 'organization.employee_id_prefix_changed';
DROP FUNCTION app.employee_id_state();
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.guard_employee_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE prefix text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.employee_code IS DISTINCT FROM OLD.employee_code THEN
      RAISE EXCEPTION 'employee identity is immutable' USING ERRCODE = 'ACB05';
    END IF;
    RETURN NEW;
  END IF;
  SELECT t.employee_id_prefix INTO prefix FROM public.tenants t WHERE t.id = NEW.tenant_id;
  IF prefix IS NULL OR NEW.employee_code IS NULL OR left(NEW.employee_code, length(prefix) + 1) <> prefix || '-' THEN
    RAISE EXCEPTION 'employee ID must use the company''s own prefix' USING ERRCODE = 'ACB05';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.next_employee_code() RETURNS text
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  tid      uuid := app.current_tenant_id();
  issued   integer;
  prefix   text;
BEGIN
  IF tid IS NULL THEN
    RAISE EXCEPTION 'no tenant is set' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.employee_id_sequences s SET next_value = s.next_value + 1
   WHERE s.tenant_id = tid
  RETURNING s.next_value - 1 INTO issued;
  IF issued IS NULL THEN
    RAISE EXCEPTION 'no employee ID sequence for this tenant' USING ERRCODE = 'P0002';
  END IF;
  SELECT t.employee_id_prefix INTO prefix FROM public.tenants t WHERE t.id = tid;
  RETURN prefix || '-' || lpad(issued::text, 6, '0');
END
$$;
-- +goose StatementEnd
DROP FUNCTION app.employee_code_number(bigint);
ALTER TABLE employee_id_sequences DROP CONSTRAINT employee_id_sequences_next_value_check;
ALTER TABLE employee_id_sequences ADD CONSTRAINT employee_id_sequences_next_value_check CHECK (next_value BETWEEN 1 AND 1000000);
ALTER TABLE employees DROP CONSTRAINT employees_employee_code_check;
ALTER TABLE employees DROP COLUMN code_legacy;
ALTER TABLE employees ADD CONSTRAINT employees_employee_code_check CHECK (employee_code ~ '^[A-Z][A-Z0-9]{1,9}-[0-9]{6}$');
