-- Migration 00041 (IMP-098, PAY-005, BR-APR-001): unlocking an approved payroll run.
-- Provisional defaults under the owner's directives to go with recommended defaults
-- (BUSINESS_RULE_DECISIONS.md, "Unlocking an approved payroll run").
--
-- 1. payroll_run_unlocks: a request to unlock one run, with a reason, by a payroll.runs.manage
--    holder; approved or declined (with a note) by a payroll.runs.approve holder who did not
--    request it. One open request a run. Never deleted.
-- 2. Only an approved run, never a paid one, nor one whose bank advice was exported or whose
--    held salary was released (a payment file may be with the bank), nor one with a later run
--    approved or paid (a later month, or the same month approved after it): checked when the
--    request is made and again when it is approved, with the run row locked.
-- 3. The application inserts only run and reason, and updates only status and note; the
--    trigger sets who and when, and keeps everything else. A decision is final.
-- 4. Approving returns the run to draft (an AFTER trigger with its owner's rights, since an
--    approver need not hold payroll.runs.manage): its approval is cleared and kept on the
--    request; its computation and lines stay until it is computed again. The run's transition
--    trigger allows approved to draft only in the transaction that approved an unlock of it.
-- 5. Audit actions payroll_run.unlock_requested, payroll_run.unlock_declined, payroll_run.unlocked.
-- 6. Codex review: unlocking one run and approving a later one lock different rows, so both
--    take a per-company lock ('payroll-lifecycle:' || tenant) before checking, and approval
--    refuses a run computed before an earlier run of its tax year was unlocked. Whichever
--    commits first, the other is refused. Both need READ COMMITTED, so the checks after the
--    lock wait see what the other committed.

-- +goose Up
INSERT INTO app.application_audit_actions (action) VALUES
  ('payroll_run.unlock_requested'), ('payroll_run.unlock_declined'), ('payroll_run.unlocked');

CREATE TABLE payroll_run_unlocks (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL REFERENCES tenants (id),
  run_id             uuid NOT NULL,
  reason             text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 300),
  requested_by       uuid NOT NULL DEFAULT app.current_user_id(),
  requested_at       timestamptz NOT NULL DEFAULT now(),
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  decided_by         uuid,
  decided_at         timestamptz,
  decision_note      text CHECK (length(btrim(decision_note)) BETWEEN 3 AND 300),
  approved_by_before uuid,
  approved_at_before timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES payroll_runs (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, approved_by_before) REFERENCES users (tenant_id, id),
  CHECK ((status = 'pending') = (decided_by IS NULL AND decided_at IS NULL)),
  CHECK (status <> 'declined' OR decision_note IS NOT NULL),
  CHECK ((status = 'approved') = (approved_by_before IS NOT NULL AND approved_at_before IS NOT NULL)),
  CONSTRAINT payroll_run_unlocks_maker_checker CHECK (decided_by IS NULL OR decided_by <> requested_by)
);
COMMENT ON TABLE payroll_run_unlocks IS 'A request to unlock an approved payroll run, and its decision (IMP-098); never deleted.';
CREATE UNIQUE INDEX payroll_run_unlocks_one_open ON payroll_run_unlocks (tenant_id, run_id) WHERE status = 'pending';
SELECT app.apply_tenant_policy('payroll_run_unlocks');

-- The per-company lock that serialises approving runs and unlocking them (rule 6).
-- +goose StatementBegin
CREATE FUNCTION app.payroll_lifecycle_lock(p_tenant uuid) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'approving or unlocking a payroll run runs under READ COMMITTED' USING ERRCODE = '55000';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('payroll-lifecycle:' || p_tenant::text, 0));
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_lifecycle_lock(uuid) FROM PUBLIC;

-- One lock order for every path (Codex re-check): an UPDATE locks its row before its row
-- triggers run, so a row trigger waiting for the lifecycle lock could deadlock against the
-- API, which takes that lock first. A statement trigger runs before any row is locked, so
-- updates of runs and unlock requests by a bound session take the lock first too.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_lifecycle_statement_lock() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_tenant uuid := app.current_tenant_id();
BEGIN
  IF v_tenant IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('payroll-lifecycle:' || v_tenant::text, 0));
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_lifecycle_statement_lock() FROM PUBLIC;
CREATE TRIGGER payroll_runs_lifecycle_lock BEFORE UPDATE ON payroll_runs
  FOR EACH STATEMENT EXECUTE FUNCTION app.payroll_lifecycle_statement_lock();

-- Rule 2, under the lifecycle lock and with the run row locked: raises 55000 with the reason.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_unlock_allowed(p_tenant uuid, p_run uuid) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.payroll_runs;
BEGIN
  PERFORM app.payroll_lifecycle_lock(p_tenant);
  SELECT * INTO r FROM public.payroll_runs WHERE tenant_id = p_tenant AND id = p_run FOR UPDATE;
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'payroll run % does not exist', p_run USING ERRCODE = '23503';
  END IF;
  IF r.status = 'disbursed' THEN
    RAISE EXCEPTION 'payroll run % is paid', p_run USING ERRCODE = '55000';
  END IF;
  IF r.status <> 'approved' THEN
    RAISE EXCEPTION 'payroll run % is not approved', p_run USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_bank_advices a WHERE a.tenant_id = p_tenant AND a.run_id = p_run) THEN
    RAISE EXCEPTION 'payroll run % has an exported bank advice', p_run USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_hold_releases x WHERE x.tenant_id = p_tenant AND x.run_id = p_run) THEN
    RAISE EXCEPTION 'payroll run % has a released held salary', p_run USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_runs o
              WHERE o.tenant_id = p_tenant AND o.id <> p_run AND o.status IN ('approved', 'disbursed')
                AND (o.period > r.period OR (o.period = r.period AND o.approved_at > r.approved_at))) THEN
    RAISE EXCEPTION 'a later payroll run than % is approved', p_run USING ERRCODE = '55000';
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_unlock_allowed(uuid, uuid) FROM PUBLIC;

-- Requests and decisions: who and when come from the session; nothing else changes.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_unlock_write() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  r public.payroll_runs;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.id := coalesce(NEW.id, uuidv7());
    NEW.requested_by := app.current_user_id();
    NEW.requested_at := now();
    NEW.status := 'pending';
    NEW.decided_by := NULL; NEW.decided_at := NULL; NEW.decision_note := NULL;
    NEW.approved_by_before := NULL; NEW.approved_at_before := NULL;
    PERFORM app.payroll_unlock_allowed(NEW.tenant_id, NEW.run_id);
    RETURN NEW;
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'unlock request % is already decided', OLD.id USING ERRCODE = '55000';
  END IF;
  IF NEW.status NOT IN ('approved', 'declined') THEN
    RAISE EXCEPTION 'an unlock request is approved or declined' USING ERRCODE = '55000';
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.run_id := OLD.run_id; NEW.reason := OLD.reason;
  NEW.requested_by := OLD.requested_by; NEW.requested_at := OLD.requested_at;
  NEW.decided_by := app.current_user_id();
  NEW.decided_at := now();
  NEW.approved_by_before := NULL; NEW.approved_at_before := NULL;
  IF NEW.status = 'approved' THEN
    PERFORM app.payroll_unlock_allowed(NEW.tenant_id, NEW.run_id);
    SELECT * INTO r FROM public.payroll_runs WHERE tenant_id = NEW.tenant_id AND id = NEW.run_id;
    NEW.approved_by_before := r.approved_by;
    NEW.approved_at_before := r.approved_at;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_unlock_write() FROM PUBLIC;
CREATE TRIGGER payroll_run_unlocks_write BEFORE INSERT OR UPDATE ON payroll_run_unlocks
  FOR EACH ROW EXECUTE FUNCTION app.payroll_unlock_write();
CREATE TRIGGER payroll_run_unlocks_lifecycle_lock BEFORE UPDATE ON payroll_run_unlocks
  FOR EACH STATEMENT EXECUTE FUNCTION app.payroll_lifecycle_statement_lock();

-- An approved unlock returns its run to draft.
-- +goose StatementBegin
CREATE FUNCTION app.payroll_unlock_apply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.status = 'approved' THEN
    UPDATE public.payroll_runs SET status = 'draft' WHERE tenant_id = NEW.tenant_id AND id = NEW.run_id;
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.payroll_unlock_apply() FROM PUBLIC;
CREATE TRIGGER payroll_run_unlocks_apply AFTER UPDATE ON payroll_run_unlocks
  FOR EACH ROW EXECUTE FUNCTION app.payroll_unlock_apply();
CREATE TRIGGER payroll_run_unlocks_append_only BEFORE DELETE ON payroll_run_unlocks FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER payroll_run_unlocks_no_truncate BEFORE TRUNCATE ON payroll_run_unlocks FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON payroll_run_unlocks FROM acube_app;
GRANT SELECT ON payroll_run_unlocks TO acube_app;
GRANT INSERT (tenant_id, run_id, reason) ON payroll_run_unlocks TO acube_app;
GRANT UPDATE (status, decision_note) ON payroll_run_unlocks TO acube_app;

CREATE POLICY payroll_run_unlocks_select ON payroll_run_unlocks AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
         OR app.bound_user_all_scope('payroll.runs.approve'));
CREATE POLICY payroll_run_unlocks_insert ON payroll_run_unlocks AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('payroll.runs.manage'));
CREATE POLICY payroll_run_unlocks_update ON payroll_run_unlocks AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_all_scope('payroll.runs.approve') AND requested_by IS DISTINCT FROM app.current_user_id())
  WITH CHECK (app.bound_user_all_scope('payroll.runs.approve'));

-- The run's lifecycle, with approved to draft only by an unlock approved in this transaction.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_run_transition() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.period IS DISTINCT FROM OLD.period THEN
    RAISE EXCEPTION 'a payroll run keeps its company and month' USING ERRCODE = '55000';
  END IF;
  IF NEW.status = OLD.status THEN
    IF OLD.status IN ('approved', 'disbursed') THEN
      RAISE EXCEPTION 'payroll run % is locked', OLD.id USING ERRCODE = '55000';
    END IF;
    NEW.computed_at := OLD.computed_at; NEW.computed_by := OLD.computed_by;
    NEW.approved_at := OLD.approved_at; NEW.approved_by := OLD.approved_by;
    NEW.disbursed_at := OLD.disbursed_at; NEW.disbursed_by := OLD.disbursed_by;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  CASE OLD.status || '>' || NEW.status
    WHEN 'draft>computed' THEN
      NEW.computed_at := now(); NEW.computed_by := app.current_user_id();
    WHEN 'computed>draft' THEN
      NULL;
    WHEN 'computed>approved' THEN
      IF NOT EXISTS (SELECT 1 FROM public.payroll_run_lines l WHERE l.tenant_id = OLD.tenant_id AND l.run_id = OLD.id
                       AND l.error IS DISTINCT FROM 'no_salary') THEN
        RAISE EXCEPTION 'payroll run % has no computed pay', OLD.id USING ERRCODE = '55000';
      END IF;
      IF EXISTS (SELECT 1 FROM public.payroll_run_lines l WHERE l.tenant_id = OLD.tenant_id AND l.run_id = OLD.id
                   AND l.error IN ('no_bank', 'negative_net')) THEN
        RAISE EXCEPTION 'payroll run % has problems to fix', OLD.id USING ERRCODE = '55000';
      END IF;
      -- Rule 6: serialised with unlocking (as app.payroll_lifecycle_lock, inlined: this trigger
      -- runs with the caller's rights), and refused when an earlier run of the tax year was
      -- unlocked after this one was computed.
      IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION 'approving or unlocking a payroll run runs under READ COMMITTED' USING ERRCODE = '55000';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended('payroll-lifecycle:' || OLD.tenant_id::text, 0));
      IF EXISTS (SELECT 1 FROM public.payroll_run_unlocks u
                   JOIN public.payroll_runs o ON o.tenant_id = u.tenant_id AND o.id = u.run_id
                  WHERE u.tenant_id = OLD.tenant_id AND u.status = 'approved' AND u.decided_at > OLD.computed_at
                    AND o.id <> OLD.id AND o.period <= OLD.period
                    AND o.period >= make_date(extract(year FROM OLD.period - interval '3 months')::int, 4, 1)) THEN
        RAISE EXCEPTION 'payroll run % was computed before an earlier run was unlocked', OLD.id USING ERRCODE = '55000';
      END IF;
      NEW.approved_at := now(); NEW.approved_by := app.current_user_id();
    WHEN 'approved>disbursed' THEN
      NEW.disbursed_at := now(); NEW.disbursed_by := app.current_user_id();
    WHEN 'approved>draft' THEN
      IF NOT EXISTS (SELECT 1 FROM public.payroll_run_unlocks u WHERE u.tenant_id = OLD.tenant_id AND u.run_id = OLD.id
                       AND u.status = 'approved' AND u.decided_at = now()) THEN
        RAISE EXCEPTION 'payroll run % is locked', OLD.id USING ERRCODE = '55000';
      END IF;
    ELSE
      RAISE EXCEPTION 'a payroll run cannot move from % to %', OLD.status, NEW.status USING ERRCODE = '55000';
  END CASE;
  -- Only the transition sets who acted, and when.
  IF NEW.status <> 'computed' AND OLD.status || '>' || NEW.status <> 'draft>computed' THEN
    NEW.computed_at := OLD.computed_at; NEW.computed_by := OLD.computed_by;
  END IF;
  IF OLD.status || '>' || NEW.status = 'approved>draft' THEN
    NEW.approved_at := NULL; NEW.approved_by := NULL;
  ELSIF OLD.status || '>' || NEW.status <> 'computed>approved' THEN
    NEW.approved_at := OLD.approved_at; NEW.approved_by := OLD.approved_by;
  END IF;
  IF OLD.status || '>' || NEW.status <> 'approved>disbursed' THEN
    NEW.disbursed_at := OLD.disbursed_at; NEW.disbursed_by := OLD.disbursed_by;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00041 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.payroll_run_transition() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.period IS DISTINCT FROM OLD.period THEN
    RAISE EXCEPTION 'a payroll run keeps its company and month' USING ERRCODE = '55000';
  END IF;
  IF NEW.status = OLD.status THEN
    IF OLD.status IN ('approved', 'disbursed') THEN
      RAISE EXCEPTION 'payroll run % is locked', OLD.id USING ERRCODE = '55000';
    END IF;
    NEW.computed_at := OLD.computed_at; NEW.computed_by := OLD.computed_by;
    NEW.approved_at := OLD.approved_at; NEW.approved_by := OLD.approved_by;
    NEW.disbursed_at := OLD.disbursed_at; NEW.disbursed_by := OLD.disbursed_by;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;
  CASE OLD.status || '>' || NEW.status
    WHEN 'draft>computed' THEN
      NEW.computed_at := now(); NEW.computed_by := app.current_user_id();
    WHEN 'computed>draft' THEN
      NULL;
    WHEN 'computed>approved' THEN
      IF NOT EXISTS (SELECT 1 FROM public.payroll_run_lines l WHERE l.tenant_id = OLD.tenant_id AND l.run_id = OLD.id
                       AND l.error IS DISTINCT FROM 'no_salary') THEN
        RAISE EXCEPTION 'payroll run % has no computed pay', OLD.id USING ERRCODE = '55000';
      END IF;
      IF EXISTS (SELECT 1 FROM public.payroll_run_lines l WHERE l.tenant_id = OLD.tenant_id AND l.run_id = OLD.id
                   AND l.error IN ('no_bank', 'negative_net')) THEN
        RAISE EXCEPTION 'payroll run % has problems to fix', OLD.id USING ERRCODE = '55000';
      END IF;
      NEW.approved_at := now(); NEW.approved_by := app.current_user_id();
    WHEN 'approved>disbursed' THEN
      NEW.disbursed_at := now(); NEW.disbursed_by := app.current_user_id();
    ELSE
      RAISE EXCEPTION 'a payroll run cannot move from % to %', OLD.status, NEW.status USING ERRCODE = '55000';
  END CASE;
  -- Only the transition sets who acted, and when.
  IF NEW.status <> 'computed' AND OLD.status || '>' || NEW.status <> 'draft>computed' THEN
    NEW.computed_at := OLD.computed_at; NEW.computed_by := OLD.computed_by;
  END IF;
  IF OLD.status || '>' || NEW.status <> 'computed>approved' THEN
    NEW.approved_at := OLD.approved_at; NEW.approved_by := OLD.approved_by;
  END IF;
  IF OLD.status || '>' || NEW.status <> 'approved>disbursed' THEN
    NEW.disbursed_at := OLD.disbursed_at; NEW.disbursed_by := OLD.disbursed_by;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd
DROP TRIGGER payroll_runs_lifecycle_lock ON payroll_runs;
DROP TABLE payroll_run_unlocks;
DROP FUNCTION app.payroll_lifecycle_statement_lock();
DROP FUNCTION app.payroll_unlock_apply();
DROP FUNCTION app.payroll_unlock_write();
DROP FUNCTION app.payroll_unlock_allowed(uuid, uuid);
DROP FUNCTION app.payroll_lifecycle_lock(uuid);
DELETE FROM app.application_audit_actions
 WHERE action IN ('payroll_run.unlock_requested', 'payroll_run.unlock_declined', 'payroll_run.unlocked');
