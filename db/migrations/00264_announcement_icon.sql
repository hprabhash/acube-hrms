-- +goose Up
-- UX-E-214 (D-79, owner 2026-12-27): each announcement keeps an icon (Announcements.dc.html POSTS):
-- a general notice, a date, a holiday, pay or tax, appraisals, an alert, training or a celebration.
-- Posts made before keep the megaphone they were drawn with.
ALTER TABLE announcements ADD COLUMN icon text NOT NULL DEFAULT 'megaphone'
  CONSTRAINT announcements_icon_check CHECK (icon IN ('megaphone', 'calendar', 'palm', 'receipt', 'star', 'alert', 'graduation', 'party'));
COMMENT ON COLUMN announcements.icon IS 'The post''s icon (UX-E-214, D-79); the megaphone for posts made before.';
GRANT INSERT (icon), UPDATE (icon) ON announcements TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00264 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER TABLE announcements DROP COLUMN icon;
