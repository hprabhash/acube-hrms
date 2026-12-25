-- +goose Up
-- Migration 00250 (D-66, D-67, owner decisions 2026-12-25): the HTML, versioned employee handbook.
-- A policy document's version can now carry its text as chapters, read in the app, searched and
-- printed; the PDF becomes an extra (an uploaded file, or one the API renders from the chapters).
-- Published history is never replaced: a version and its chapters are append-only, and a change
-- is a new version. HR prepares the next version as a draft first.
--   1. policy_document_versions: the file becomes optional (a version has a file, chapters, or
--      both); a display label ("4.2", unique per document) and a title snapshot, since the
--      document's title can change later.
--   2. policy_version_chapters: a version's chapters in order (title, text, whether the chapter
--      changed in this version and a note on what changed). Written only in the transaction that
--      publishes the version; append-only after that.
--   3. policy_version_drafts and policy_draft_chapters: the one draft per document, editable by
--      all-branch policies.manage only, removed when it is published or discarded.
--   4. policy_chapter_reads (D-67): which chapters an employee opened, per version, so they see
--      their own progress and acknowledging waits for the updated chapters. Only the employee
--      reads their own rows; HR sees acknowledgements, never chapter reads.
--   5. Audit actions policy.draft_saved and policy.draft_discarded.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- 1.
ALTER TABLE policy_document_versions ALTER COLUMN file_id DROP NOT NULL;
ALTER TABLE policy_document_versions
  -- No leading zeros, so "4.01" and "4.1" are never two labels that read alike.
  ADD COLUMN version_label text CHECK (version_label IS NULL OR version_label ~ '^(0|[1-9][0-9]{0,3})(\.(0|[1-9][0-9]{0,3})){0,2}$'),
  ADD COLUMN title text CHECK (title IS NULL OR length(btrim(title)) BETWEEN 1 AND 150),
  ADD CONSTRAINT policy_document_versions_label_unique UNIQUE (tenant_id, document_id, version_label);
COMMENT ON COLUMN policy_document_versions.file_id IS 'The version''s PDF, if one was uploaded (D-66: optional when the version has chapters).';
COMMENT ON COLUMN policy_document_versions.version_label IS 'The label people see ("4.2"), unique per document; versions before D-66 have none and show their number.';
COMMENT ON COLUMN policy_document_versions.title IS 'The document''s title when this version was published (D-66); the document''s title can change later.';
GRANT INSERT (version_label, title) ON policy_document_versions TO acube_app;

-- The guard as 00197 left it (due dates, Z-38a), now with the file optional: a given file is still
-- a ready policy_document file the publisher uploaded. Whether the version has a file or chapters
-- is checked at commit (section 2).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_version_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_required boolean;
  v_today date := app.company_today(NEW.tenant_id);
BEGIN
  -- One publisher at a time per document, so the numbers follow each other.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('policy-version:' || NEW.document_id::text, 0));
  NEW.version_number := coalesce((SELECT max(v.version_number) FROM public.policy_document_versions v
                                   WHERE v.tenant_id = NEW.tenant_id AND v.document_id = NEW.document_id), 0) + 1;
  NEW.published_at := now();
  -- Z-38a (D-29 (1)): a version asking for acknowledgement is due on a day from today to a year
  -- ahead, by default the policies settings' days after publishing; one asking for none has no date.
  SELECT d.acknowledgement_required INTO v_required FROM public.policy_documents d WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id;
  IF NOT coalesce(v_required, false) THEN
    IF NEW.due_on IS NOT NULL THEN
      RAISE EXCEPTION 'a document asking for no acknowledgement has no due date' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.due_on IS NULL THEN
    NEW.due_on := v_today + (SELECT s.acknowledgement_days FROM public.policy_settings s WHERE s.tenant_id = NEW.tenant_id);
  ELSIF NEW.due_on < v_today OR NEW.due_on > v_today + 365 THEN
    RAISE EXCEPTION 'a due date is from today to a year ahead' USING ERRCODE = '23514';
  END IF;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); the table's checks still hold
  END IF;
  IF NOT app.bound_user_all_scope('policies.manage') THEN
    RAISE EXCEPTION 'only policies.manage for all branches publishes a version' USING ERRCODE = '42501';
  END IF;
  NEW.published_by := v_user;
  IF EXISTS (SELECT 1 FROM public.policy_documents d WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id AND d.archived) THEN
    RAISE EXCEPTION 'an archived document takes no new version' USING ERRCODE = '23514';
  END IF;
  IF NEW.file_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.files f WHERE f.tenant_id = NEW.tenant_id AND f.id = NEW.file_id
                   AND f.uploaded_by_user_id = v_user AND f.purpose = 'policy_document' AND f.status = 'ready') THEN
    RAISE EXCEPTION 'publish a ready policy_document file you uploaded' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- 2.
CREATE TABLE policy_version_chapters (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  version_id  uuid NOT NULL,
  ordinal     smallint NOT NULL CHECK (ordinal BETWEEN 1 AND 200),
  title       text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 150),
  body        text NOT NULL CHECK (length(body) BETWEEN 1 AND 100000),
  changed     boolean NOT NULL DEFAULT false,
  change_note text CHECK (change_note IS NULL OR length(btrim(change_note)) BETWEEN 1 AND 500),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, version_id, ordinal),
  FOREIGN KEY (tenant_id, version_id) REFERENCES policy_document_versions (tenant_id, id)
);
COMMENT ON TABLE policy_version_chapters IS 'D-66: a published version''s chapters in order. The body is the handbook''s plain text markup (## section, - list, 1. list, > note, | table |, **bold**, [link](https://...)), rendered without HTML. Append-only.';
SELECT app.apply_tenant_policy('policy_version_chapters');

-- Chapters are added only while their version is being published (the same transaction), so a
-- published version's text can never be extended or replaced afterwards.
-- +goose StatementBegin
CREATE FUNCTION app.policy_chapter_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.policy_document_versions v
                  WHERE v.tenant_id = NEW.tenant_id AND v.id = NEW.version_id AND v.published_at = now()) THEN
    RAISE EXCEPTION 'chapters are added only with their version, never to a published one' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_chapter_guard() FROM PUBLIC, acube_app, acube_platform;
CREATE TRIGGER policy_version_chapters_guard BEFORE INSERT ON policy_version_chapters FOR EACH ROW EXECUTE FUNCTION app.policy_chapter_guard();
CREATE TRIGGER policy_version_chapters_append_only BEFORE UPDATE OR DELETE ON policy_version_chapters FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER policy_version_chapters_no_truncate BEFORE TRUNCATE ON policy_version_chapters FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();
REVOKE ALL ON policy_version_chapters FROM acube_app, acube_platform;
GRANT SELECT ON policy_version_chapters TO acube_app;
GRANT INSERT (tenant_id, version_id, ordinal, title, body, changed, change_note) ON policy_version_chapters TO acube_app;
-- Readable with the version (the version's own policy applies through it).
CREATE POLICY policy_version_chapters_select ON policy_version_chapters AS RESTRICTIVE FOR SELECT TO acube_app
  USING (EXISTS (SELECT 1 FROM policy_document_versions v WHERE v.tenant_id = policy_version_chapters.tenant_id AND v.id = policy_version_chapters.version_id));
CREATE POLICY policy_version_chapters_insert ON policy_version_chapters AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_all_scope('policies.manage'));

-- A version has a file, chapters, or both (checked at commit, once the chapters are in).
-- +goose StatementBegin
CREATE FUNCTION app.policy_version_has_content() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.file_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.policy_version_chapters c
                                          WHERE c.tenant_id = NEW.tenant_id AND c.version_id = NEW.id) THEN
    RAISE EXCEPTION 'a version has a PDF, chapters, or both' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.policy_version_has_content() FROM PUBLIC, acube_app, acube_platform;
CREATE CONSTRAINT TRIGGER zz_policy_version_has_content AFTER INSERT ON policy_document_versions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app.policy_version_has_content();

-- 3.
CREATE TABLE policy_version_drafts (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL REFERENCES tenants (id),
  document_id    uuid NOT NULL,
  version_label  text CHECK (version_label IS NULL OR version_label ~ '^(0|[1-9][0-9]{0,3})(\.(0|[1-9][0-9]{0,3})){0,2}$'),
  change_summary text CHECK (change_summary IS NULL OR length(btrim(change_summary)) BETWEEN 1 AND 500),
  updated_by     uuid NOT NULL,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  version        integer NOT NULL DEFAULT 1,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, document_id),
  FOREIGN KEY (tenant_id, document_id) REFERENCES policy_documents (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE policy_version_drafts IS 'D-66: the next version of a document being prepared (one per document); not shown to employees. Publishing copies it into a version and its chapters and removes it.';
SELECT app.apply_tenant_policy('policy_version_drafts');

CREATE TABLE policy_draft_chapters (
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  draft_id    uuid NOT NULL,
  ordinal     smallint NOT NULL CHECK (ordinal BETWEEN 1 AND 200),
  title       text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 150),
  body        text NOT NULL CHECK (length(body) BETWEEN 1 AND 100000),
  changed     boolean NOT NULL DEFAULT false,
  change_note text CHECK (change_note IS NULL OR length(btrim(change_note)) BETWEEN 1 AND 500),
  PRIMARY KEY (tenant_id, draft_id, ordinal),
  FOREIGN KEY (tenant_id, draft_id) REFERENCES policy_version_drafts (tenant_id, id) ON DELETE CASCADE
);
COMMENT ON TABLE policy_draft_chapters IS 'D-66: the chapters of a draft version, in order; replaced as a whole when the draft is saved.';
SELECT app.apply_tenant_policy('policy_draft_chapters');

REVOKE ALL ON policy_version_drafts, policy_draft_chapters FROM acube_app, acube_platform;
GRANT SELECT, DELETE ON policy_version_drafts, policy_draft_chapters TO acube_app;
GRANT INSERT (tenant_id, document_id, version_label, change_summary, updated_by) ON policy_version_drafts TO acube_app;
GRANT UPDATE (version_label, change_summary, updated_by, updated_at, version) ON policy_version_drafts TO acube_app;
GRANT INSERT (tenant_id, draft_id, ordinal, title, body, changed, change_note) ON policy_draft_chapters TO acube_app;
CREATE POLICY policy_version_drafts_all ON policy_version_drafts AS RESTRICTIVE FOR ALL TO acube_app
  USING (app.bound_user_all_scope('policies.manage'))
  WITH CHECK (app.bound_user_all_scope('policies.manage') AND updated_by = app.current_user_id());
CREATE POLICY policy_draft_chapters_all ON policy_draft_chapters AS RESTRICTIVE FOR ALL TO acube_app
  USING (app.bound_user_all_scope('policies.manage'))
  WITH CHECK (app.bound_user_all_scope('policies.manage'));

-- 4.
CREATE TABLE policy_chapter_reads (
  tenant_id   uuid NOT NULL REFERENCES tenants (id),
  chapter_id  uuid NOT NULL,
  employee_id uuid NOT NULL,
  read_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, chapter_id, employee_id),
  FOREIGN KEY (tenant_id, chapter_id) REFERENCES policy_version_chapters (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE policy_chapter_reads IS 'D-67: the chapters an employee opened, so they see their own progress and acknowledging waits for the updated chapters. Only the employee reads their rows; HR does not.';
SELECT app.apply_tenant_policy('policy_chapter_reads');
REVOKE ALL ON policy_chapter_reads FROM acube_app, acube_platform;
GRANT SELECT ON policy_chapter_reads TO acube_app;
GRANT INSERT (tenant_id, chapter_id, employee_id) ON policy_chapter_reads TO acube_app;
CREATE TRIGGER policy_chapter_reads_append_only BEFORE UPDATE OR DELETE ON policy_chapter_reads FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE POLICY policy_chapter_reads_select ON policy_chapter_reads AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_is_employee(employee_id));
CREATE POLICY policy_chapter_reads_insert ON policy_chapter_reads AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_is_employee(employee_id)
              AND EXISTS (SELECT 1 FROM policy_version_chapters c WHERE c.tenant_id = policy_chapter_reads.tenant_id AND c.id = policy_chapter_reads.chapter_id));

-- 5.
INSERT INTO app.application_audit_actions (action) VALUES ('policy.draft_saved'), ('policy.draft_discarded');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00250 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action IN ('policy.draft_saved', 'policy.draft_discarded');
DROP TABLE IF EXISTS policy_chapter_reads;
DROP TABLE IF EXISTS policy_draft_chapters;
DROP TABLE IF EXISTS policy_version_drafts;
DROP TRIGGER IF EXISTS zz_policy_version_has_content ON policy_document_versions;
DROP FUNCTION IF EXISTS app.policy_version_has_content();
DROP TABLE IF EXISTS policy_version_chapters;
DROP FUNCTION IF EXISTS app.policy_chapter_guard();
ALTER TABLE policy_document_versions DROP CONSTRAINT IF EXISTS policy_document_versions_label_unique;
ALTER TABLE policy_document_versions DROP COLUMN IF EXISTS title, DROP COLUMN IF EXISTS version_label;
-- The guard as 00197 left it: a version always has a ready file its publisher uploaded.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.policy_version_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_required boolean;
  v_today date := app.company_today(NEW.tenant_id);
BEGIN
  -- One publisher at a time per document, so the numbers follow each other.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('policy-version:' || NEW.document_id::text, 0));
  NEW.version_number := coalesce((SELECT max(v.version_number) FROM public.policy_document_versions v
                                   WHERE v.tenant_id = NEW.tenant_id AND v.document_id = NEW.document_id), 0) + 1;
  NEW.published_at := now();
  -- Z-38a (D-29 (1)): a version asking for acknowledgement is due on a day from today to a year
  -- ahead, by default the policies settings' days after publishing; one asking for none has no date.
  SELECT d.acknowledgement_required INTO v_required FROM public.policy_documents d WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id;
  IF NOT coalesce(v_required, false) THEN
    IF NEW.due_on IS NOT NULL THEN
      RAISE EXCEPTION 'a document asking for no acknowledgement has no due date' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.due_on IS NULL THEN
    NEW.due_on := v_today + (SELECT s.acknowledgement_days FROM public.policy_settings s WHERE s.tenant_id = NEW.tenant_id);
  ELSIF NEW.due_on < v_today OR NEW.due_on > v_today + 365 THEN
    RAISE EXCEPTION 'a due date is from today to a year ahead' USING ERRCODE = '23514';
  END IF;
  IF v_user IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds); the table's checks still hold
  END IF;
  IF NOT app.bound_user_all_scope('policies.manage') THEN
    RAISE EXCEPTION 'only policies.manage for all branches publishes a version' USING ERRCODE = '42501';
  END IF;
  NEW.published_by := v_user;
  IF EXISTS (SELECT 1 FROM public.policy_documents d WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id AND d.archived) THEN
    RAISE EXCEPTION 'an archived document takes no new version' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.files f WHERE f.tenant_id = NEW.tenant_id AND f.id = NEW.file_id
                   AND f.uploaded_by_user_id = v_user AND f.purpose = 'policy_document' AND f.status = 'ready') THEN
    RAISE EXCEPTION 'publish a ready policy_document file you uploaded' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
-- A version's file is required again, unless a version published without one is still there: the
-- teardown does not delete a company's handbook to restore a constraint.
-- +goose StatementBegin
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.policy_document_versions WHERE file_id IS NULL) THEN
    ALTER TABLE public.policy_document_versions ALTER COLUMN file_id SET NOT NULL;
  END IF;
END
$$;
-- +goose StatementEnd
COMMENT ON COLUMN policy_document_versions.file_id IS NULL;
