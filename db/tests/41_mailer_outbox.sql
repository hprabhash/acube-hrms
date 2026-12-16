-- P09 migration 00012: the mailer and the outbox claim protocol (U-1, owner answer A16 of
-- 2026-12-10: lease-based claim; v16 section 11.6). mailer_claim_next() locks the oldest
-- unsent row (SKIP LOCKED), sets a 300-second lease and counts the attempt;
-- mailer_mark_sent(id, lease) succeeds only while that lease is held; an expired lease may be
-- reclaimed; after 5 attempts the row is marked failed. Each row records its source (kind and
-- id). Red first: before 00012 none of this exists. Synthetic data only.
\set A '\'00000000-0000-7000-8000-00000000000a\''
\set B '\'00000000-0000-7000-8000-00000000000b\''
\set a1 '\'00000000-0000-7000-8000-0000000000a1\''
\set b1 '\'00000000-0000-7000-8000-0000000000b1\''

-- Only acube_mailer reads the outbox, and only through its functions (00082, IMP-173: also the failure
-- record and the company's sender, both under the lease).
SELECT pg_temp.assert_eq((SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'app' AND has_function_privilege('acube_mailer', p.oid, 'EXECUTE')), 'mailer_claim_next,mailer_mark_failed,mailer_mark_sent,mailer_sender_of',
  'acube_mailer executes only its four functions');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',') FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker']) r
   WHERE has_function_privilege(r, 'app.mailer_claim_next()', 'EXECUTE') OR has_function_privilege(r, 'app.mailer_mark_sent(uuid, uuid)', 'EXECUTE')),
  NULL::text, 'no other runtime role may claim or mark');
SELECT pg_temp.assert_eq((SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname IN ('public', 'app', 'river') AND c.relkind IN ('r', 'p', 'v', 'S')
     AND (has_table_privilege('acube_mailer', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
          OR has_any_column_privilege('acube_mailer', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES'))),
  NULL::text, 'J15 acube_mailer holds no table privilege');

-- Source attribution: a writer may name its source; an invitation kind without one takes the
-- user's one open invitation (invitations_one_open_idx); anything else without a source is refused.
INSERT INTO invitations (id, tenant_id, user_id, token_hash, expires_at) VALUES
  ('00000000-0000-7000-8000-00000000e001', :A, :a1, sha256('inv-a1'), now() + interval '1 day');
INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext) VALUES (:A, :a1, 'invitation', '\x01');
SELECT pg_temp.assert_eq((SELECT source_kind || ':' || source_id FROM app.auth_email_outbox WHERE kind = 'invitation'),
  'invitation:00000000-0000-7000-8000-00000000e001', 'an invitation row records its open invitation');
SELECT pg_temp.assert_fails($$INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES ('00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b1', 'invitation', '\x01')$$, 'ACB04',
  'an invitation row with no open invitation is refused');
SELECT pg_temp.assert_fails($$INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', 'password_reset', '\x01')$$, 'ACB04',
  'a password-reset row must name its token');
SELECT pg_temp.assert_fails($$INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
  VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', 'made_up_kind', '\x01', 'x', gen_random_uuid())$$, '23514',
  'an unknown kind is refused');
DELETE FROM app.auth_email_outbox;

-- Three rows, oldest first.
INSERT INTO app.auth_email_outbox (id, tenant_id, user_id, kind, payload_ciphertext, created_at, source_kind, source_id) VALUES
  ('00000000-0000-7000-8000-00000000d001', :A, :a1, 'password_reset', '\x0a01', now() - interval '3 minutes', 'password_reset_token', gen_random_uuid()),
  ('00000000-0000-7000-8000-00000000d002', :B, :b1, 'password_reset', '\x0b02', now() - interval '2 minutes', 'password_reset_token', gen_random_uuid()),
  ('00000000-0000-7000-8000-00000000d003', :A, :a1, 'password_reset', '\x0a03', now() - interval '1 minute', 'password_reset_token', gen_random_uuid());

SET ROLE acube_mailer;
SELECT pg_temp.assert_fails($$SELECT count(*) FROM app.auth_email_outbox$$, '42501', 'the mailer cannot read the table directly');
SELECT id AS c1, lease_id AS l1, kind AS k1, recipient_email AS e1, attempt AS at1,
       lease_expires_at BETWEEN clock_timestamp() + interval '295 seconds' AND clock_timestamp() + interval '301 seconds' AS lease_ok
  FROM app.mailer_claim_next() \gset
SELECT pg_temp.assert_eq(:'c1'::uuid, '00000000-0000-7000-8000-00000000d001'::uuid, 'the oldest row is claimed first');
SELECT pg_temp.assert_true(:'lease_ok'::boolean, 'the lease is 300 seconds');
SELECT pg_temp.assert_eq(:at1::int, 1, 'the claim counts the attempt');
SELECT pg_temp.assert_eq(:'e1'::text, 'Asha@tenant-a.example'::text, 'the recipient is the user''s address');
SELECT pg_temp.assert_eq((SELECT id FROM app.mailer_claim_next()), '00000000-0000-7000-8000-00000000d002'::uuid, 'a leased row is not claimed again');
-- Marking requires the claim's lease.
SELECT pg_temp.assert_eq(app.mailer_mark_sent(:'c1', gen_random_uuid()), false, 'another lease cannot mark the row sent');
SELECT pg_temp.assert_eq(app.mailer_mark_sent(:'c1', :'l1'), true, 'the lease holder marks the row sent');
SELECT pg_temp.assert_eq(app.mailer_mark_sent(:'c1', :'l1'), false, 'a sent row cannot be marked again');
RESET ROLE;
SELECT pg_temp.assert_eq((SELECT (sent_at IS NOT NULL)::text || ' ' || (lease_id IS NULL)::text FROM app.auth_email_outbox WHERE id = :'c1'),
  'true true', 'sent_at is set and the lease released');

-- An expired lease: the old holder can no longer mark; the row is reclaimed with a new lease.
SELECT lease_id AS l2 FROM app.auth_email_outbox WHERE id = '00000000-0000-7000-8000-00000000d002' \gset
UPDATE app.auth_email_outbox SET lease_expires_at = clock_timestamp() - interval '1 second' WHERE id = '00000000-0000-7000-8000-00000000d002';
SET ROLE acube_mailer;
SELECT pg_temp.assert_eq(app.mailer_mark_sent('00000000-0000-7000-8000-00000000d002', :'l2'), false, 'an expired lease cannot mark the row sent');
SELECT id AS c2, lease_id AS l2b, attempt AS at2 FROM app.mailer_claim_next() \gset
SELECT pg_temp.assert_eq(:'c2'::uuid, '00000000-0000-7000-8000-00000000d002'::uuid, 'an expired lease is reclaimed before newer rows');
SELECT pg_temp.assert_eq(:at2::int, 2, 'the reclaim counts a second attempt');
SELECT pg_temp.assert_true(:'l2b'::uuid <> :'l2'::uuid, 'the reclaim issues a new lease');
SELECT pg_temp.assert_eq(app.mailer_mark_sent(:'c2', :'l2'), false, 'the first holder cannot mark after the reclaim');
RESET ROLE;

-- After 5 attempts the row is failed, never claimed again.
UPDATE app.auth_email_outbox SET attempts = 5, lease_expires_at = clock_timestamp() - interval '1 second' WHERE id = '00000000-0000-7000-8000-00000000d002';
SET ROLE acube_mailer;
SELECT pg_temp.assert_eq((SELECT id FROM app.mailer_claim_next()), '00000000-0000-7000-8000-00000000d003'::uuid, 'a row at 5 attempts is skipped');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.mailer_claim_next()), 0::bigint, 'nothing else is claimable');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT failed_at IS NOT NULL AND sent_at IS NULL FROM app.auth_email_outbox WHERE id = '00000000-0000-7000-8000-00000000d002'),
  'the row is marked failed');
SELECT pg_temp.assert_fails($$UPDATE app.auth_email_outbox SET attempts = 6 WHERE id = '00000000-0000-7000-8000-00000000d002'$$, '23514', 'attempts never exceed 5');
SELECT pg_temp.assert_fails($$UPDATE app.auth_email_outbox SET sent_at = now() WHERE id = '00000000-0000-7000-8000-00000000d002'$$, '23514',
  'a row is never both sent and failed');
