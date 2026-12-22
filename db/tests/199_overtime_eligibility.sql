-- Migration 00180 (Z-32g2; owner decision D-22b (5)): overtime eligibility with consent, marked by HR,
-- and the direct manager's monthly approval, frozen once the month's payroll is approved. Red first:
-- before 00180 none of it exists. The behaviour is tested in the API (TestOvertimeEligibilityAndApproval). Synthetic.
\i db/tests/_assertions.sql

SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_class WHERE relname IN ('overtime_eligibility', 'overtime_approvals') AND relrowsecurity), 2, 'two tenant tables under policy');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_constraint WHERE conrelid = 'overtime_eligibility'::regclass AND pg_get_constraintdef(oid) LIKE '%consent_on <= eligible_from%'), 1, 'consent given by the start');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_policy WHERE polrelid = 'overtime_approvals'::regclass AND polname = 'overtime_approvals_insert'
                            AND pg_get_expr(polwithcheck, polrelid) LIKE '%bound_user_manages_employee%' AND pg_get_expr(polwithcheck, polrelid) LIKE '%NOT app.bound_user_is_employee%'), 1, 'the direct manager, never oneself');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM pg_trigger WHERE tgname IN ('overtime_approvals_period', 'overtime_eligibility_no_delete')), 2, 'frozen with payroll; marks never deleted');
SELECT pg_temp.assert_eq((SELECT count(*)::int FROM app.application_audit_actions WHERE action LIKE 'attendance.overtime_%'), 4, 'audited');
