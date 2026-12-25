-- Migration 00250 (D-66, D-67; owner decisions 2026-12-25): the HTML, versioned employee handbook.
-- A version can carry its text as chapters instead of (or with) a PDF; chapters are written only
-- with their version and never changed after; a version has a PDF, chapters or both; HR keeps one
-- draft per document that employees never see; employees record the chapters they opened and only
-- they see those rows; another company sees nothing. Red first: before 00250 the chapters, drafts
-- and reads do not exist and a version needs a file. Fictional data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-0000000025c1'''
\set uBr '''00000000-0000-7000-8000-0000000025c2'''
\set uRavi '''00000000-0000-7000-8000-0000000025c4'''
\set ravi '''00000000-0000-7000-8000-0000000025f1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:uHr, :A, 'hb-hr@tenant-a.example', 'Hema HR', 'active'),
  (:uBr, :A, 'hb-branch@tenant-a.example', 'Bindu Branch', 'active'),
  (:uRavi, :A, 'hb-ravi@tenant-a.example', 'Ravi K', 'active');
INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:ravi, :A, :uRavi, 'ATS-002501', 'Ravi', 'K', '2025-01-06', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system, requires_two_step) VALUES
  ('00000000-0000-7000-8000-0000000025d1', :A, 'hb_hr_test', 'Handbook HR test', false, false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES
  (:A, '00000000-0000-7000-8000-0000000025d1', 'policies.manage', 'use');
INSERT INTO user_roles (id, tenant_id, user_id, role_id, all_branches, granted_by) VALUES
  ('00000000-0000-7000-8000-0000000025e1', :A, :uHr, '00000000-0000-7000-8000-0000000025d1', true, :uHr),
  ('00000000-0000-7000-8000-0000000025e2', :A, :uBr, '00000000-0000-7000-8000-0000000025d1', false, :uHr);
INSERT INTO user_role_branches (tenant_id, user_role_id, branch_id)
SELECT :A, '00000000-0000-7000-8000-0000000025e2', b.id FROM branches b WHERE b.tenant_id = :A ORDER BY b.id LIMIT 1;
INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES
  (:A, :uHr, sha256(convert_to(repeat('1', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uBr, sha256(convert_to(repeat('2', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours'),
  (:A, :uRavi, sha256(convert_to(repeat('4', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours');
\set hr '''1111111111111111111111111111111111111111111111111111111111111111'''
\set br '''2222222222222222222222222222222222222222222222222222222222222222'''
\set raviT '''4444444444444444444444444444444444444444444444444444444444444444'''
\set ashaT '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set bT '''bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'''

-- Runs a query as the bound user; with immediate set, deferred checks run inside it.
CREATE FUNCTION pg_temp.as_app(tok text, query text, immediate boolean DEFAULT false) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SET LOCAL ROLE acube_app;
  PERFORM app.bind_session(tok);
  IF immediate THEN
    SET CONSTRAINTS ALL IMMEDIATE;
  END IF;
  EXECUTE query INTO v;
  IF immediate THEN
    SET CONSTRAINTS ALL DEFERRED;
  END IF;
  RESET ROLE;
  RETURN coalesce(v, 'null');
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RETURN 'error ' || SQLSTATE;
END
$$;

SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO policy_documents (tenant_id, title, category, acknowledgement_required)
  VALUES (%L, 'Employee handbook', 'handbook', true) RETURNING 1$q$, :A)), '1', 'HR adds the handbook');
SELECT quote_literal(id) AS doc FROM policy_documents WHERE tenant_id = :A AND title = 'Employee handbook' \gset

-- 1. A version with chapters and no file, published in one statement, with its label and title.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH v AS (
    INSERT INTO policy_document_versions (tenant_id, document_id, effective_from, change_summary, version_label, title)
    VALUES (%1$L, %2$L, current_date, 'First edition', '4.1', 'Employee handbook') RETURNING id, version_number),
  c AS (INSERT INTO policy_version_chapters (tenant_id, version_id, ordinal, title, body, changed)
    SELECT %1$L, v.id, x.n, x.t, x.b, true FROM v, (VALUES (1, 'Code of conduct', 'Be kind.'), (2, 'Leave', '## Annual leave' || chr(10) || '- Plan ahead')) x(n, t, b) RETURNING 1)
  SELECT v.version_number || ' ' || (SELECT count(*) FROM c) FROM v$q$, :A, :doc), true), '1 2', 'a version made of two chapters, no PDF');
SELECT pg_temp.assert_eq((SELECT version_label || ' ' || title || ' ' || (file_id IS NULL)::text FROM policy_document_versions WHERE document_id = :doc),
  '4.1 Employee handbook true', 'the label and title snapshot are kept');

-- 2. A version with neither a file nor chapters is refused when the transaction ends.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO policy_document_versions (tenant_id, document_id, effective_from, version_label)
  VALUES (%L, %L, current_date, '4.2') RETURNING 1$q$, :A, :doc), true), 'error 23514', 'an empty version is refused');

-- 3. Published text never changes: no chapter is added later, none is edited or removed.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO policy_version_chapters (tenant_id, version_id, ordinal, title, body)
  SELECT %L, id, 3, 'Added later', 'Sneaked in' FROM policy_document_versions WHERE document_id = %L RETURNING 1$q$, :A, :doc)),
  'error 23514', 'no chapter joins a published version');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$UPDATE policy_version_chapters SET body = 'Rewritten' RETURNING 1$q$), 'error 42501', 'a chapter is not edited (no grant)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_version_chapters c JOIN policy_document_versions v ON v.id = c.version_id WHERE v.document_id = :doc), 2::bigint, 'the chapters stay');
DO $$ BEGIN
  UPDATE policy_version_chapters SET body = 'Rewritten';
  RAISE EXCEPTION 'ASSERTION FAILED: the owner edited a published chapter';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'ASSERTION FAILED%' THEN RAISE; END IF;
END $$;

-- 4. A version label is unique per document and has the shape 4, 4.2 or 4.2.1.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH v AS (INSERT INTO policy_document_versions (tenant_id, document_id, effective_from, version_label)
    VALUES (%1$L, %2$L, current_date, '4.1') RETURNING id),
  c AS (INSERT INTO policy_version_chapters (tenant_id, version_id, ordinal, title, body) SELECT %1$L, v.id, 1, 'Again', 'Again' FROM v RETURNING 1)
  SELECT count(*)::text FROM c$q$, :A, :doc), true), 'error 23505', 'the same label twice is refused');
-- With chapters, so only the label check can refuse them (the empty-version check is also 23514).
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH v AS (INSERT INTO policy_document_versions (tenant_id, document_id, effective_from, version_label)
    VALUES (%1$L, %2$L, current_date, 'v4 final') RETURNING id),
  c AS (INSERT INTO policy_version_chapters (tenant_id, version_id, ordinal, title, body) SELECT %1$L, v.id, 1, 'Text', 'Text' FROM v RETURNING 1)
  SELECT count(*)::text FROM c$q$, :A, :doc), true), 'error 23514', 'a free-text label is refused');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH v AS (INSERT INTO policy_document_versions (tenant_id, document_id, effective_from, version_label)
    VALUES (%1$L, %2$L, current_date, '4.01') RETURNING id),
  c AS (INSERT INTO policy_version_chapters (tenant_id, version_id, ordinal, title, body) SELECT %1$L, v.id, 1, 'Text', 'Text' FROM v RETURNING 1)
  SELECT count(*)::text FROM c$q$, :A, :doc), true), 'error 23514', 'a label with a leading zero is refused, so 4.01 and 4.1 never both exist');

-- 5. The company reads the chapters; another company reads none; only HR for all branches publishes.
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, $q$SELECT string_agg(title, ',' ORDER BY ordinal) FROM policy_version_chapters$q$), 'Code of conduct,Leave', 'an employee reads the chapters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM policy_version_chapters$q$), '0', 'another company reads no chapter');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, format($q$WITH v AS (INSERT INTO policy_document_versions (tenant_id, document_id, effective_from, version_label)
    VALUES (%1$L, %2$L, current_date, '5') RETURNING id),
  c AS (INSERT INTO policy_version_chapters (tenant_id, version_id, ordinal, title, body) SELECT %1$L, v.id, 1, 'Mine', 'Mine' FROM v RETURNING 1)
  SELECT count(*)::text FROM c$q$, :A, :doc), true), 'error 42501', 'a one-branch manager publishes nothing');

-- 6. Chapter reads (D-67): the employee records their own, sees only theirs; HR does not see them.
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, format($q$INSERT INTO policy_chapter_reads (tenant_id, chapter_id, employee_id)
  SELECT %L, id, %L FROM policy_version_chapters WHERE ordinal = 1 RETURNING 1$q$, :A, :ravi)), '1', 'Ravi records a chapter he read');
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, format($q$INSERT INTO policy_chapter_reads (tenant_id, chapter_id, employee_id)
  SELECT %L, id, %L FROM policy_version_chapters WHERE ordinal = 2 RETURNING 1$q$, :A, :asha)), 'error 42501', 'nobody records a read for someone else');
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, $q$SELECT count(*)::text FROM policy_chapter_reads$q$), '1', 'Ravi sees his own reads');
SELECT pg_temp.assert_eq(pg_temp.as_app(:ashaT, $q$SELECT count(*)::text FROM policy_chapter_reads$q$), '0', 'a colleague sees none of them');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$SELECT count(*)::text FROM policy_chapter_reads$q$), '0', 'HR does not see who read which chapter');
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, $q$DELETE FROM policy_chapter_reads RETURNING 1$q$), 'error 42501', 'a read is not removed');

-- 7. Drafts: HR for all branches keeps one per document; nobody else sees or writes it.
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$WITH d AS (INSERT INTO policy_version_drafts (tenant_id, document_id, version_label, change_summary, updated_by)
    VALUES (%1$L, %2$L, '4.2', 'Leave chapter updated', %3$L) RETURNING id),
  c AS (INSERT INTO policy_draft_chapters (tenant_id, draft_id, ordinal, title, body, changed, change_note)
    SELECT %1$L, d.id, 1, 'Leave', 'New text', true, 'Carry-forward explained' FROM d RETURNING 1)
  SELECT count(*)::text FROM c$q$, :A, :doc, :uHr)), '1', 'HR saves a draft with a chapter');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO policy_version_drafts (tenant_id, document_id, updated_by) VALUES (%L, %L, %L) RETURNING 1$q$, :A, :doc, :uHr)),
  'error 23505', 'one draft per document');
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, $q$SELECT count(*)::text FROM policy_version_drafts$q$), '0', 'an employee never sees a draft');
SELECT pg_temp.assert_eq(pg_temp.as_app(:raviT, $q$SELECT count(*)::text FROM policy_draft_chapters$q$), '0', 'nor its chapters');
SELECT pg_temp.assert_eq(pg_temp.as_app(:br, $q$SELECT count(*)::text FROM policy_version_drafts$q$), '0', 'a one-branch manager sees no draft');
SELECT pg_temp.assert_eq(pg_temp.as_app(:bT, $q$SELECT count(*)::text FROM policy_version_drafts$q$), '0', 'another company sees no draft');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, format($q$INSERT INTO policy_version_drafts (tenant_id, document_id, updated_by) VALUES (%L, %L, %L) RETURNING 1$q$, :A, :doc, :uRavi)),
  'error 42501', 'a draft is saved in the bound user''s name');
SELECT pg_temp.assert_eq(pg_temp.as_app(:hr, $q$WITH d AS (DELETE FROM policy_version_drafts RETURNING 1) SELECT count(*)::text FROM d$q$), '1', 'HR discards the draft');
SELECT pg_temp.assert_eq((SELECT count(*) FROM policy_draft_chapters), 0::bigint, 'its chapters go with it');

-- 8. The audit actions exist.
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action) FROM app.application_audit_actions WHERE action IN ('policy.draft_saved', 'policy.draft_discarded')),
  'policy.draft_discarded,policy.draft_saved', 'the draft audit actions');
