-- Migration 00167 (Z-30a1; KL-91 part; owner decision D-20 (2) and (3)): a leave type's minimum notice
-- and the length beyond which it asks for a document. Neither blocks a request: the request keeps, as
-- it was made, whether it came at short notice and whether it needs a document, and the approver sees
-- them flagged. Defaults (D-20, provisional): the company's sick leave type (leave policy
-- sick_leave_code) asks for a document beyond 2 days; earned or privilege leave (codes EL and PL) needs
-- 3 days' notice; every other type none. Every number is a setting of the type.

-- +goose Up
ALTER TABLE leave_types
  ADD COLUMN notice_days smallint NOT NULL DEFAULT 0 CHECK (notice_days BETWEEN 0 AND 90),
  ADD COLUMN document_after_days numeric(4,1) CHECK (document_after_days >= 0 AND document_after_days * 2 = trunc(document_after_days * 2));
COMMENT ON COLUMN leave_types.notice_days IS 'Z-30a1 (D-20 (3)): calendar days of notice before the leave starts; a request with less is flagged short notice, never refused. 0: none.';
COMMENT ON COLUMN leave_types.document_after_days IS 'Z-30a1 (D-20 (2)): a request of more days than this needs a document (a medical certificate); it is still accepted, and the approver sees the document missing. Null: never.';
ALTER TABLE leave_requests
  ADD COLUMN short_notice boolean NOT NULL DEFAULT false,
  ADD COLUMN document_required boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN leave_requests.short_notice IS 'Z-30a1 (D-20 (3)): made with less notice than its type asked for at the time.';
COMMENT ON COLUMN leave_requests.document_required IS 'Z-30a1 (D-20 (2)): longer than its type''s document_after_days at the time, so it needs a document.';
GRANT INSERT (notice_days, document_after_days) ON leave_types TO acube_app;
GRANT UPDATE (notice_days, document_after_days) ON leave_types TO acube_app;
GRANT INSERT (short_notice, document_required) ON leave_requests TO acube_app;

UPDATE leave_types t SET document_after_days = 2
  FROM leave_policy_settings p WHERE p.tenant_id = t.tenant_id AND t.code = p.sick_leave_code;
UPDATE leave_types SET notice_days = 3 WHERE code IN ('EL', 'PL');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00167 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER TABLE leave_requests DROP COLUMN document_required, DROP COLUMN short_notice;
ALTER TABLE leave_types DROP COLUMN document_after_days, DROP COLUMN notice_days;
