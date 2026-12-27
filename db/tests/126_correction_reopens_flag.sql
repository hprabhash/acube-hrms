-- Migration 00104 (IMP-227, KL-127): approving an attendance correction sends a confirmed loss-of-pay flag
-- on its day back to HR (open, decision cleared) and audits it; a dismissed flag, another day's or another
-- person's flag, and any flag in an approved payroll month are left alone. Red first: before 00104 the
-- confirmed flag stays confirmed. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set asha '''00000000-0000-7000-8000-0000000000a5'''
\set uHr '''00000000-0000-7000-8000-0000001264c1'''
\set ePo '''00000000-0000-7000-8000-0000001264e1'''

INSERT INTO users (id, tenant_id, email, display_name, status) VALUES (:uHr, :A, 'reopen-hr@tenant-a.example', 'Hema HR', 'active');
INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
  (:ePo, :A, 'ATS-126001', 'Other', 'Person', '2025-01-01', 'active');
INSERT INTO attendance_flags (id, tenant_id, employee_id, work_date, kind, status, decided_by, decided_at, reason) VALUES
  ('00000000-0000-7000-8000-0000001264f1', :A, :asha, '2026-11-04', 'absent', 'confirmed_lop', :uHr, now(), 'No punches'),
  ('00000000-0000-7000-8000-0000001264f2', :A, :asha, '2026-11-05', 'absent', 'dismissed', :uHr, now(), 'Was on site'),
  ('00000000-0000-7000-8000-0000001264f3', :A, :asha, '2026-11-06', 'absent', 'confirmed_lop', :uHr, now(), 'No punches'),
  ('00000000-0000-7000-8000-0000001264f4', :A, :ePo, '2026-11-04', 'absent', 'confirmed_lop', :uHr, now(), 'No punches'),
  ('00000000-0000-7000-8000-0000001264f5', :A, :asha, '2026-09-08', 'absent', 'confirmed_lop', :uHr, now(), 'No punches');
CREATE FUNCTION pg_temp.flags() RETURNS text LANGUAGE sql AS $f$
  SELECT string_agg(right(id::text, 2) || ' ' || status, ', ' ORDER BY id) FROM attendance_flags WHERE id::text LIKE '%1264f%'
$f$;

-- Corrections for the 4th, the 5th and 8 September (made pending, then approved).
INSERT INTO attendance_corrections (tenant_id, employee_id, work_date, check_in, check_out, reason) VALUES
  (:A, :asha, '2026-11-04', '09:00', '18:00', 'Forgot my card'),
  (:A, :asha, '2026-11-05', '09:00', '18:00', 'Forgot my card'),
  (:A, :asha, '2026-09-08', '09:00', '18:00', 'Forgot my card');
SELECT pg_temp.assert_eq(pg_temp.flags(), 'f1 confirmed_lop, f2 dismissed, f3 confirmed_lop, f4 confirmed_lop, f5 confirmed_lop', 'a pending correction changes nothing');

-- September is closed by an approved monthly run.
INSERT INTO payroll_runs (id, tenant_id, period, pay_date, status, computed_at, computed_by, approved_at, approved_by) VALUES
  ('00000000-0000-7000-8000-0000001264a1', :A, '2026-09-01', '2026-09-30', 'approved', now(), :uHr, now(), '00000000-0000-7000-8000-0000000000a1');

-- Since 00277 an approved month's attendance is locked: its correction is approved only after HR
-- unlocks the month, and even then the closed month's confirmed flag is not reopened.
SELECT pg_temp.assert_fails($$UPDATE attendance_corrections SET status = 'approved' WHERE work_date = '2026-09-08' AND employee_id = '00000000-0000-7000-8000-0000000000a5'$$,
  'ACB17', 'no approval in a locked month');
INSERT INTO attendance_unlocks (tenant_id, period, reason, unlocked_by) VALUES (:A, '2026-09-01', 'Late correction', :uHr);
UPDATE attendance_corrections SET status = 'approved' WHERE tenant_id = :A AND employee_id = :asha;
SELECT pg_temp.assert_eq(pg_temp.flags(), 'f1 open, f2 dismissed, f3 confirmed_lop, f4 confirmed_lop, f5 confirmed_lop',
  'only the corrected day''s confirmed flag of the same person goes back to HR; a closed month''s stays');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', (decided_by IS NULL)::text, (decided_at IS NULL)::text, (reason IS NULL)::text)
  FROM attendance_flags WHERE id = '00000000-0000-7000-8000-0000001264f1'), 'true true true', 'its decision is cleared');
SELECT pg_temp.assert_eq((SELECT concat_ws(' ', actor_type, details->>'work_date') FROM audit_events
  WHERE action = 'attendance_flag.reopened' AND entity_id = '00000000-0000-7000-8000-0000001264f1'), 'system 2026-11-04', 'and audited');
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'attendance_flag.reopened' AND entity_id::text LIKE '%1264f%'), 1::bigint,
  'nothing else is reopened or audited');

-- Approving again (cancel then approve is not a path, but a repeated update is harmless).
UPDATE attendance_corrections SET reason = 'Forgot my card again' WHERE tenant_id = :A AND employee_id = :asha AND work_date = '2026-11-04';
SELECT pg_temp.assert_eq((SELECT count(*) FROM audit_events WHERE action = 'attendance_flag.reopened' AND entity_id::text LIKE '%1264f%'), 1::bigint,
  'an update that is not an approval reopens nothing');
