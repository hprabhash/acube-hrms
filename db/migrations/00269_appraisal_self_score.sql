-- UX-E-409 (D-80 (14), owner 2026-12-27): the employee may give themselves a score with their
-- self-review, on the cycle's own rating scale. It is shown to the appraiser beside the review, and it
-- never changes the rating, which stays the appraiser's alone.
-- * appraisals.self_score: 1 to the number of the cycle's rating labels; null when none was given.
-- * It is written only with the self-review, in the same change (the self-review is written once, by
--   the employee, so the score is too); app.appraisal_guard already checks who writes the review.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
ALTER TABLE appraisals ADD COLUMN self_score smallint;
ALTER TABLE appraisals ADD CONSTRAINT appraisals_self_score_check CHECK (self_score IS NULL OR (self_score BETWEEN 1 AND 10 AND self_review IS NOT NULL));
COMMENT ON COLUMN appraisals.self_score IS 'The score the employee gave themselves with their self-review, on the cycle''s scale (1 to the number of its labels); null when none was given. Never the rating (D-80 (14)).';
GRANT UPDATE (self_score) ON appraisals TO acube_app;

-- The score is set with the self-review only, and on the cycle's scale.
-- +goose StatementBegin
CREATE FUNCTION app.appraisal_self_score() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_scale integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.self_score := NULL;
    RETURN NEW;
  END IF;
  IF NEW.self_score IS NOT DISTINCT FROM OLD.self_score THEN
    RETURN NEW;
  END IF;
  IF app.current_user_id() IS NOT NULL AND NOT (OLD.self_review IS NULL AND NEW.self_review IS NOT NULL) THEN
    RAISE EXCEPTION 'the self score is given with the self-review, once' USING ERRCODE = '23514';
  END IF;
  IF NEW.self_score IS NOT NULL THEN
    SELECT pg_catalog.cardinality(c.rating_labels) INTO v_scale FROM public.appraisal_cycles c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.cycle_id;
    IF v_scale IS NULL OR NEW.self_score > v_scale THEN
      RAISE EXCEPTION 'the self score is on the cycle''s scale' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
CREATE TRIGGER appraisals_self_score BEFORE INSERT OR UPDATE OF self_score ON appraisals
  FOR EACH ROW EXECUTE FUNCTION app.appraisal_self_score();

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00269 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DROP TRIGGER appraisals_self_score ON appraisals;
DROP FUNCTION app.appraisal_self_score();
REVOKE UPDATE (self_score) ON appraisals FROM acube_app;
ALTER TABLE appraisals DROP COLUMN self_score;
