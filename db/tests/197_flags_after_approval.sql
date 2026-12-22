-- Migration 00178 (Z-32f; owner decision D-22b (4)): in an approved payroll month an open flag is
-- still raised, removed and decided once; a decided one is final. Red first: before 00178 every
-- flag there was frozen. The behaviour is tested in the API (TestFlagsAfterApproval,
-- TestLateFlagCharged). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT prosrc LIKE '%TG_OP = ''INSERT'' AND NEW.status = ''open''%' AND prosrc LIKE '%OLD.status = ''open'' AND NEW.status <> ''open''%'
                            AND prosrc LIKE '%decided flags are final%'
                            FROM pg_proc WHERE proname = 'attendance_flag_period_guard'), true, 'open flags of an approved month stay open to a decision');
