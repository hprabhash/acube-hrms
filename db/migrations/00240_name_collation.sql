-- NFR-008 (IMP-386): people's names sort the same in every environment. The name columns took
-- the database's default collation, which differs by where the database was created: locally it
-- sorted by byte ("Zara" before "arjun", accented letters after "z"), and on a managed database it
-- would be that server's locale. They now use the ICU root collation ("und-x-icu", shipped with
-- PostgreSQL's ICU builds, managed ones included): case and accents do not split the alphabet, and
-- Tamil and other Indian scripts sort by their own alphabet. The collation is deterministic, so a
-- name still equals only itself, and LIKE and the search indexes keep working. Index
-- employees_name_idx is rebuilt by the change; the table is not rewritten.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down below is for local test databases.

-- +goose Up
ALTER TABLE employees ALTER COLUMN first_name TYPE text COLLATE "und-x-icu";
ALTER TABLE employees ALTER COLUMN middle_name TYPE text COLLATE "und-x-icu";
ALTER TABLE employees ALTER COLUMN last_name TYPE text COLLATE "und-x-icu";
ALTER TABLE employees ALTER COLUMN preferred_name TYPE text COLLATE "und-x-icu";
ALTER TABLE users ALTER COLUMN display_name TYPE text COLLATE "und-x-icu";
ALTER TABLE employee_family_members ALTER COLUMN full_name TYPE text COLLATE "und-x-icu";

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00240 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
ALTER TABLE employees ALTER COLUMN first_name TYPE text COLLATE "default";
ALTER TABLE employees ALTER COLUMN middle_name TYPE text COLLATE "default";
ALTER TABLE employees ALTER COLUMN last_name TYPE text COLLATE "default";
ALTER TABLE employees ALTER COLUMN preferred_name TYPE text COLLATE "default";
ALTER TABLE users ALTER COLUMN display_name TYPE text COLLATE "default";
ALTER TABLE employee_family_members ALTER COLUMN full_name TYPE text COLLATE "default";
