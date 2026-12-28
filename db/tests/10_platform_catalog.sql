-- Prompt 06 design sections 3, 6, 8, 11.3, 11.4: platform functions (P18), the
-- function catalogue and privileges (P11), no shadowing by temporary tables (P12).
-- The catalogue is checked against the functions 00008 is allowed to grant; 00009
-- extends the expected lists.
-- Fixtures are loaded and committed by db/scripts/test.sh into this file's own database copy.
\i db/tests/_assertions.sql

\set hash1 '''$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx'''

-- P18: the operator creates a platform admin; enrolment needs the one-time token.
SET ROLE acube_owner;
SELECT app.create_platform_admin('ops@acube.example', 'Ops One', :hash1) AS enrol \gset
RESET ROLE;
SELECT id AS p1 FROM platform_users WHERE email = 'ops@acube.example' \gset
SELECT pg_temp.assert_true(:'enrol' ~ '^[0-9a-f]{64}$', 'enrolment token returned to the operator');
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT admin_id FROM app.platform_find_account('OPS@acube.example')), :'p1'::uuid, 'platform account lookup');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_sign_in(pg_temp.asrt(:'p1', 'password', '-', 'sign_in', '-'), NULL, NULL)), 0::bigint, 'tenant sign-in assertion on the platform');
SELECT session_token AS pt1 FROM app.platform_sign_in(pg_temp.asrt(:'p1', 'password', '-', 'platform_sign_in', '-'), NULL, NULL) \gset
SELECT pg_temp.assert_eq((SELECT two_step_verified::text || ' ' || authenticator_confirmed::text FROM app.platform_session(:'pt1')), 'false false', 'first platform session is unverified');
-- Every verified-only function refuses an unverified session.
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_tenants(:'pt1', NULL, NULL, 10)), 0::bigint, 'list tenants with an unverified session');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_audit_events(:'pt1', NULL, 10)), 0::bigint, 'list audit with an unverified session');
SELECT pg_temp.assert_eq(app.platform_regenerate_recovery_codes(:'pt1'), NULL::text[], 'regenerate codes with an unverified session');
-- Enrolment without, or with a wrong, enrolment token.
-- 00062 (E10): the start function returns a typed outcome; db/tests/86_platform.sql covers it.
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_totp_enrolment(:'pt1', NULL, decode(repeat('7a', 32), 'hex'))), 'invalid_code', 'enrolment without the enrolment token');
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_totp_enrolment(:'pt1', repeat('0', 64), decode(repeat('7a', 32), 'hex'))), 'invalid_code', 'enrolment with a wrong enrolment token');
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_totp_enrolment(:'pt1', :'enrol', decode(repeat('7a', 32), 'hex'))), 'ok', 'enrolment with the enrolment token');
SELECT session_token AS pt2, cardinality(codes) AS ncodes FROM app.platform_confirm_totp_enrolment(:'pt1',
  pg_temp.asrt(:'p1', 'totp', '-', 'platform_totp_enrol', encode(sha256(decode(repeat('7a', 32), 'hex')), 'hex') || ':3000')) \gset
SELECT pg_temp.assert_eq(:'ncodes'::int, 10, 'platform recovery codes issued');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_session(:'pt1')), 0::bigint, 'pre-enrolment session revoked');
SELECT pg_temp.assert_eq((SELECT two_step_verified FROM app.platform_session(:'pt2')), true, 'enrolment gives a verified session');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_tenants(:'pt2', NULL, NULL, 10)), 2::bigint, 'verified session lists tenants');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_tenants(:'pt2', 'bogus', NULL, 10)), 0::bigint, 'invalid status filter');
SELECT pg_temp.assert_eq((SELECT outcome FROM app.platform_start_totp_enrolment(:'pt2', :'enrol', decode(repeat('7b', 32), 'hex'))), 'confirmed', 'enrolment token reused after confirmation');
-- Next sign-in: two-step with step reuse refused, then completed.
SELECT session_token AS pt3 FROM app.platform_sign_in(pg_temp.asrt(:'p1', 'password', '-', 'platform_sign_in', '-'), NULL, NULL) \gset
SELECT session_id AS pt3id FROM app.platform_session(:'pt3') \gset
SELECT pg_temp.assert_eq(app.platform_complete_two_step(:'pt3', pg_temp.asrt(:'p1', 'totp', '-', 'platform_two_step', :'pt3id' || ':3000')), NULL::text, 'platform TOTP step reuse');
SELECT pg_temp.assert_eq(app.platform_complete_two_step(:'pt3', pg_temp.asrt(:'p1', 'totp', '-', 'platform_two_step', :'pt2' || ':3001')), NULL::text, 'platform two-step for another session');
SELECT app.platform_complete_two_step(:'pt3', pg_temp.asrt(:'p1', 'totp', '-', 'platform_two_step', :'pt3id' || ':3001')) AS pt4 \gset
SELECT pg_temp.assert_eq((SELECT two_step_verified FROM app.platform_session(:'pt4')), true, 'platform two-step completed');
-- Recovery code path, and the OTP lock (approved D22: 3 attempts, 15 minutes).
SELECT session_token AS pt5 FROM app.platform_sign_in(pg_temp.asrt(:'p1', 'password', '-', 'platform_sign_in', '-'), NULL, NULL) \gset
SELECT app.platform_complete_two_step_recovery(:'pt5', 'ffffffffffffffff') FROM generate_series(1, 3);
SELECT pg_temp.assert_eq((SELECT locked_until > now() FROM app.platform_two_step_context(:'pt5')), true, 'platform OTP lock after 3 failures');
RESET ROLE;
-- Forging a verified session is impossible: no table privileges.
SET ROLE acube_platform;
SELECT pg_temp.assert_fails('UPDATE platform_sessions SET mfa_verified_at = now()', '42501', 'platform role writes its own two-step state');
SELECT pg_temp.assert_fails('SELECT password_hash FROM password_credentials', '42501', 'platform role reads a tenant password hash');
SELECT pg_temp.assert_fails('SELECT * FROM platform_users', '42501', 'platform role reads platform_users');
SELECT pg_temp.assert_fails($$UPDATE employees SET first_name = 'x'$$, '42501', 'platform role updates employees');
-- No session, a revoked session, an expired session, a disabled admin.
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_tenants(NULL, NULL, NULL, 10)), 0::bigint, 'list tenants with no session');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_tenants(repeat('0', 64), NULL, NULL, 10)), 0::bigint, 'list tenants with an unknown session');
RESET ROLE;
UPDATE platform_sessions SET idle_expires_at = now() - interval '1 second' WHERE token_hash = sha256(convert_to(:'pt4', 'UTF8'));
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_tenants(:'pt4', NULL, NULL, 10)), 0::bigint, 'list tenants with an expired session');
SELECT app.platform_sign_out(:'pt2');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_list_tenants(:'pt2', NULL, NULL, 10)), 0::bigint, 'list tenants with a revoked session');
RESET ROLE;
SET ROLE acube_owner;
SELECT app.reset_platform_admin_password(:'p1', :hash1) AS enrol2 \gset
SELECT app.set_platform_admin_status(:'p1', 'disabled');
RESET ROLE;
SET ROLE acube_platform;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.platform_sign_in(pg_temp.asrt(:'p1', 'password', '-', 'platform_sign_in', '-'), NULL, NULL)), 0::bigint, 'disabled admin signs in');
RESET ROLE;
SELECT pg_temp.assert_true((SELECT count(*) FROM platform_audit_events WHERE platform_user_id = :'p1') >= 5, 'platform actions audited');
SELECT pg_temp.assert_eq((SELECT totp_confirmed_at IS NULL AND enrolment_token_hash IS NOT NULL FROM platform_users WHERE id = :'p1'), true, 'password reset requires re-enrolment');

-- P11: the catalogue (design section 6). Every function in app is owned by acube_owner
-- and has no PUBLIC execute; every SECURITY DEFINER function pins a search_path ending
-- in pg_temp. The only invoker functions are the ones section 11 lists as invoker.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app' AND pg_get_userbyid(p.proowner) <> 'acube_owner'),
  NULL::text, 'app functions not owned by acube_owner');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app' AND p.prosecdef
      AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c = 'search_path=pg_catalog, pg_temp')),
  NULL::text, 'definer functions without search_path = pg_catalog, pg_temp');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app' AND NOT p.prosecdef),
  -- 00080 (IMP-168): guard_accessory_item (trigger: an accessory goes in a shown category).
  -- 00089 (IMP-185): erased_email, personal_document_types, reject_delete_unless_purging (replacing
  -- reject_delete_except_aadhaar_card) and retention_purging.
  -- 00106 (D-36b): google_domains_valid (the check constraint on the allowed Google domains; no table access).
  -- 00155 (Z-27g): payroll_leave_encashments_unpaid (trigger: approval refuses year-end leave encashment another run paid).
  -- 00198 (Z-38b): policy_version_in_force (invoker: a document's version in force; row security applies).
  -- 00236 (Z-92c): leave_encashment_request_guard (trigger: a request is decided or cancelled once, the employee never decides).
  -- 00249 (D-61 (d)): staffing_request_guard (trigger: a staffing request is closed once, by the bound user).
  -- 00252 (performance follow-up 3): tax_submission_declared (invoker: tax_proof_declared's CASE over a submission row the caller read; no table access).
  -- 00273 (D-80 (4)): audit_result (invoker, immutable; no table access), note_settings_changes (trigger: a settings row's changed fields, with its table, kept in the transaction for its audit event).
  'announcement_check,announcement_guard,announcement_state,apply_tenant_policy,appraisal_self_score,asset_request_close_and_loaner,attendance_device_guard,audit_result,bound_user_reads_declarations,branch_geofence_stamp,branch_registrations_ok,branch_shift_guard,claim_payment_check,claim_type_write,company_today,designation_grade_guard,employee_change_request_guard,employee_change_request_no_delete,employee_code_number,employee_document_check,employee_document_guard,erasable_document_types,erased_email,exit_case_check,exit_case_guard,exit_case_settlement_move,exit_case_settlement_status,exit_clearance_guard,exit_interview_guard,exit_settings_guard,files_check,files_guard,google_domains_valid,guard_accessory_item,guard_asset_custody,guard_asset_request,guard_correction_status,guard_leave_status,guard_role_retirement,guard_timesheet_entry,guard_timesheet_week,helpdesk_message_guard,helpdesk_policy,helpdesk_settings_guard,helpdesk_ticket_check,helpdesk_ticket_guard,helpdesk_ticket_state,idempotency_begin,idempotency_check,idempotency_complete,idempotency_mark_committed,idempotency_release,ip_allowlist_covers,leave_encashment_request_guard,leave_halves,leave_payroll_lock,leave_request_needs_days,loan_recovery_check,master_value_guard,next_employee_code,night_consent_stamp,note_settings_changes,notification_settings_guard,onboarding_check,onboarding_guard,onboarding_item_check,onboarding_item_guard,onboarding_settings_guard,overtime_eligibility_stamp,payroll_arrears_row,payroll_arrears_unchanged,payroll_leave_adjustment_row,payroll_leave_adjustments_unchanged,payroll_leave_encashments_unpaid,payroll_lifecycle_lock,payroll_lifecycle_statement_lock,payroll_line_salaries_whole,payroll_line_salary_row,payroll_off_cycle_inputs,payroll_report_next_run,payroll_run_claims_agree,payroll_run_guard,payroll_run_transition,payroll_settlement_inputs,payroll_unlock_allowed,personal_document_types,pf_arrears_ok,planner_policy,policy_setting_lock_row_guard,policy_version_in_force,project_policy,project_settings_guard,records_manage_covers,reject_change,reject_delete_unless_purging,report_schedule_next,require_active_branch,retention_purging,saved_report_period,set_updated_at,settlement_row,shift_crosses_window,staffing_request_guard,statutory_rule_sha,structure_manage_all,tax_declaration_window_write,tax_declaration_write,tax_proof_check,tax_proof_declared,tax_proof_declared,tax_proof_file_guard,tax_proof_guard,tax_submission_declared,tenant_demo_fixed,valid_role_description,valid_role_name,write_employee_contact', 'invoker functions in app');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app' AND p.prokind = 'f' AND has_function_privilege('public', p.oid, 'EXECUTE')),
  NULL::text, 'app functions executable by PUBLIC');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app' AND (SELECT count(*) FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r
                                  WHERE has_function_privilege(r, p.oid, 'EXECUTE')) > 1),
  NULL::text, 'app functions granted to more than one runtime role');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app' AND has_function_privilege('acube_app', p.oid, 'EXECUTE')),
  -- 00009 D2 (reviewed 2026-12-09): admin_revoke_user_role and admin_set_user_status added.
  -- 00009 D3 (reviewed 2026-12-09): admin_grant_user_role and the grant-request decisions added.
  -- 00009 D4 (reviewed 2026-12-09): admin_request_role_change and the role-change decisions added.
  -- 00009 D5a (reviewed 2026-12-09): admin_revoke_invitation added.
  -- 00009 D5b (reviewed 2026-12-09): admin_issue_invitation added.
  -- 00009 D5c (reviewed 2026-12-09): no new acube_app or acube_auth function; acceptance re-checks grants.
  -- 00009 D7e: app_cancel_clearance_attempt added.
  -- 00009 D7f: app_request_email_confirmation, app_confirm_email, app_request_email_change and
  -- app_confirm_email_change added.
  -- 00009 D8b: admin_request_company_suspension and admin_cancel_company_suspension_request added.
  -- 00074 (IMP-158): approval_delegates, approval_step_overdue and approval_step_role added.
  -- 00075 (IMP-160): reopen_timesheet_week and timesheet_rules added.
  -- 00076 (IMP-162): payroll_pay_date, payroll_run_after_cutoff and payroll_run_cutoff added.
  -- 00077 (IMP-164): loan_rules added.
  -- 00079 (IMP-166): claim_rules added.
  -- 00081 (IMP-170): aadhaar_notice and bound_user_reads_aadhaar_card added.
  -- 00108 (Z-05, KL-19): admin_revoke_user_devices added.
  -- 00109 (Z-06, D-06): list_user_status_changes added.
  -- 00110 (Z-07, D-05): admin_invite_employee and current_user_may_invite_employee added.
  -- 00128 (Z-21f): tax_proof_declared(uuid, integer, text, text) added beside the three-argument form.
  -- 00150 (Z-27b): settlement_leave_carried added.
  -- 00151 (Z-27e): letterhead_image_key added.
  -- 00152 (Z-27d): payroll_run_esi_exits added.
  -- 00153 (Z-27c): persons_employed_max added.
  -- 00154 (Z-27f): admin_end_former_access, admin_grant_former_access and bound_session_former added.
  -- 00155 (Z-27g): leave_encashments_due added.
  -- 00157 (Z-26e): billable_expense_claims added.
  -- 00158 (Z-26f): open_claims added.
  -- 00191 (Z-36): project_income added.
  -- 00192 (Z-37a): asset_branch added.
  -- 00193 (Z-37b): licence_branch and licence_warning_days added.
  -- 00195 (Z-37d): asset_tags_taken added.
  -- 00197 (Z-38a): team_policy_status added (a manager's reports waiting on a policy).
  -- 00198 (Z-38b): bound_user_in_policy_audience, policy_audience_names, policy_audience_options and policy_version_in_force added.
  -- 00202 (Z-40a): report_leave_days_inside and report_voluntary_leavers added (D-24 (2), (3)).
  -- 00203 (Z-40b1): report_leave_days added (D-24 (3), (5)).
  -- 00206 (Z-40c2): bound_user_managed_projects, report_project_people and report_project_hours added (D-24 (6)).
  -- 00208 (Z-40e1, D-30): saved_report_period added to the invoker list, report_attachments_on to the acube_app list.
  -- 00209 (Z-41a, D-32): employee_code_number added to the invoker list, employee_id_state and set_employee_id_prefix to the acube_app list.
  -- 00210 (Z-41b): employee_grade_band added to the acube_app list.
  -- 00211 (Z-41c1): endorse_skill and verify_certification added to the acube_app list.
  -- 00212 (Z-41c2): certification_expiry_run is acube_worker's.
  -- 00213 (Z-41d): verify_passport added to the acube_app list; travel_expiry_run is acube_worker's.
  -- 00248 (D-61 (c)): app_set_employee_work_percent and employee_work_percents added.
  'aadhaar_notice,add_statutory_rule_version,admin_approve_account_action,admin_approve_role_change,admin_approve_role_grant,admin_cancel_account_action,admin_cancel_company_suspension_request,admin_cancel_ip_allowlist_request,admin_cancel_role_change,admin_cancel_role_grant,admin_cancel_second_admin_request,admin_company_suspension_status,admin_create_role,admin_decide_ip_allowlist_request,admin_end_former_access,admin_grant_former_access,admin_grant_user_role,admin_invite_employee,admin_ip_allowlist,admin_issue_invitation,admin_link_employee_user,admin_reject_account_action,admin_reject_role_change,admin_reject_role_grant,admin_request_account_action,admin_request_company_suspension,admin_request_role_change,admin_request_second_admin,admin_retire_role,admin_revoke_all_sessions,admin_revoke_invitation,admin_revoke_user_devices,admin_revoke_user_role,admin_revoke_user_sessions,admin_second_admin_status,admin_set_ip_allowlist,admin_set_user_status,admin_update_role,announcement_audience_size,announcement_state,app_cancel_clearance_attempt,app_change_employee_position,app_change_password,app_confirm_email,app_confirm_email_change,app_confirm_totp_enrolment,app_create_branch,app_create_employee,app_create_joiner,app_forget_trusted_device,app_import_employee,app_link_google,app_note_presence,app_regenerate_recovery_codes,app_remove_totp,app_request_email_change,app_request_email_confirmation,app_revoke_my_session,app_rotate_session,app_send_email_test,app_send_template_test,app_session_fresh,app_set_branch_head,app_set_branch_shift,app_set_employee_contact,app_set_employee_employment,app_set_employee_gender,app_set_employee_work_percent,app_set_head_office,app_set_joining_date,app_set_own_about,app_sign_out,app_start_totp_enrolment,app_touch_session,app_unlink_google,app_update_branch,app_update_employee,app_update_own_contact,approval_add_hr_step,approval_delegates,approval_step_overdue,approval_step_role,asset_branch,asset_request_due,asset_request_slas,asset_tags_taken,attendance_day,attendance_device_guard,attendance_leave_days,attendance_locked,attendance_on_duty_days,attendance_today_on_duty,attendance_today_parts,attendance_wfh_days,audit_result,audit_summary_today,billable_expense_claims,bind_report_delivery,bind_session,bound_session_former,bound_user_all_scope,bound_user_approves,bound_user_covered_branches,bound_user_covered_employees,bound_user_covers_branch,bound_user_covers_employee,bound_user_covers_joiner,bound_user_covers_project,bound_user_downloads_file,bound_user_employees,bound_user_exit_teams,bound_user_handles_ticket,bound_user_holds_report_share,bound_user_in_audience,bound_user_in_policy_audience,bound_user_is_employee,bound_user_is_recipient,bound_user_managed_projects,bound_user_manages_employee,bound_user_manages_team,bound_user_owns_saved_report,bound_user_paid_in,bound_user_reads_aadhaar_card,bound_user_reads_appraisal_rating,bound_user_reads_declarations,bound_user_reads_employee_documents,bound_user_reads_file,bound_user_reads_settlement,bound_user_reports,bound_user_requires_two_step,bound_user_sees_saved_report,branch_card_summary,branch_geofence_stamp,branch_registrations_ok,cancel_policy_setting_change,claim_rules,company_retention_status,company_retention_terms,company_statutory_rules,confirm_retention_terms,confirm_statutory_format,confirm_statutory_rule,current_binding,current_tenant_id,current_tenant_plan,current_tenant_read_only,current_user_covers_employee,current_user_covers_user,current_user_has_permission,current_user_id,current_user_may_invite_employee,employee_codes_taken,employee_grade_band,employee_id_state,employee_loan_recovered,employee_night_rule,employee_profile_signals,employee_shift_days,employee_work_percents,endorse_skill,enqueue_job,eps_new_member_cutoff,erasable_document_types,erasure_former_employees,erasure_former_employees_search,erasure_preview,erasure_requests_view,exit_assets_held,exit_case_private,exit_case_settlement_move,exit_case_settlement_status,exit_case_settlement_terms,exit_clearance_context,file_object_purges_waiting,get_export,google_domains_valid,google_linked_user_count,grade_headcounts,gratuity_days_worked,gratuity_nominees,gratuity_peak_headcount,helpdesk_policy,helpdesk_queue_handlers,helpdesk_ticket_state,idempotency_begin,idempotency_check,idempotency_complete,idempotency_mark_committed,idempotency_release,idempotency_sweep,issue_job_token,joiner_never_joined,leave_approver,leave_encashments_due,leave_entitlement,legal_details_at,legal_details_for_run,letterhead_image_key,licence_branch,licence_warning_days,list_account_action_requests,list_live_sessions,list_role_change_requests,list_role_grant_requests,list_user_status_changes,loan_rules,lock_policy_setting,my_geofence,my_pf_option,my_team,my_team_member,never_joined_employees,notification_audience,notification_delivery_summary,notification_email_configured,notification_holders,notify,onboarding_counts,open_claims,payroll_employee_eps_non_members,payroll_employee_pans,payroll_employee_pf_options,payroll_employee_pt_classes,payroll_employee_statutory_numbers,payroll_employees_with_bank,payroll_esi_disabled,payroll_input_marks,payroll_maternity_births,payroll_pay_date,payroll_release_has_bank,payroll_report_next_run,payroll_run_after_cutoff,payroll_run_cutoff,payroll_run_esi_exits,payroll_settings_for_period,payroll_unpaid_leave,payslip_own_hold_released,payslip_own_identifiers,payslip_template,permission_catalogue,persons_employed_max,pf_arrears_ok,pf_wage_ceiling,planner_policy,pm_team_week,policy_acknowledgement_status,policy_audience_names,policy_audience_options,policy_closed_through,policy_setting_capture,policy_setting_version_on,policy_version_in_force,project_hour_series,project_hour_totals,project_hours_between,project_income,project_policy,project_timesheet_entries,query_timesheet_entry,queue_report_file,rate_ticket,record_export,reimbursement_paid_period,relock_attendance,reopen_timesheet_week,report_attachments_on,report_email_ready,report_leave_days,report_leave_days_inside,report_project_hours,report_project_people,report_schedule_next,report_timesheet_lines,report_unavailable_employees,report_voluntary_leavers,resource_planner_month,retention_purging,saved_report_audience,schedule_policy_setting_change,set_employee_id_prefix,set_erasure_document_types,set_retention_terms,settle_tentative_holiday,settlement_calendar,settlement_earned_leave,settlement_leave_carried,start_export,statutory_format_confirmations,statutory_output_settings_for_run,statutory_rule_sha,tax_proof_declared,tax_proof_declared,tax_submission_declared,tax_year_payroll_closed,team_away,team_policy_status,timesheet_rules,unlock_attendance,unlock_policy_setting,users_last_sign_in,users_with_two_step,verify_certification,verify_passport,withdraw_timesheet_week',
  -- 00012 (P09, IMP-046): issue_job_token added.
  -- 00018 (S3, IMP-060): current_user_covers_user, permission_catalogue and users_with_two_step added.
  -- 00019 (S6a, IMP-061): current_user_covers_employee added.
  -- 00020 (S6b, IMP-062): admin_link_employee_user and bound_user_covers_employee added.
  -- 00030 (IMP-079): bound_user_paid_in and payroll_employees_with_bank added.
  -- 00048 (IMP-108): employee_loan_recovered added.
  -- 00051 (IMP-115): announcement_state, bound_user_in_audience and announcement_audience_size added.
  -- 00052 (IMP-121): app_create_joiner, app_set_joining_date, bound_user_covers_joiner, joiner_never_joined and onboarding_counts added.
  -- 00053 (IMP-117): bound_user_handles_ticket, helpdesk_policy and helpdesk_ticket_state added.
  -- 00055 (IMP-124): bound_user_exit_teams, exit_case_private and exit_clearance_context added.
  -- 00056 (IMP-119): bound_user_reads_employee_documents and bound_user_reads_file added.
  -- 00057 (IMP-119 fix): bound_user_downloads_file added.
  -- 00058 (IMP-125): bound_user_reads_settlement, exit_case_settlement_move, exit_case_settlement_status,
  -- exit_case_settlement_terms, settlement_calendar and settlement_earned_leave added.
  -- 00060 (IMP-135): notify, notification_audience, notification_holders and notification_email_configured added.
  -- 00063 (IMP-133): project_hour_series and project_hour_totals added.
  -- 00064 (IMP-131): pm_team_week, project_hours_between and project_policy added.
  -- 00065 (IMP-140): planner_policy and resource_planner_month added.
  -- 00066 (IMP-142): app_set_employee_contact and app_update_own_contact added.
  -- 00067 (IMP-144): grade_headcounts and helpdesk_queue_handlers added.
  -- 00068 (IMP-146): app_set_branch_shift, attendance_day, employee_night_rule and employee_shift_days added.
  -- 00069 (IMP-148): app_unlink_google added; app_link_google takes the Google email.
  -- 00070 (IMP-150): app_send_template_test, google_linked_user_count and notification_delivery_summary added.
  -- 00071 (IMP-152): lock_policy_setting, policy_closed_through, policy_setting_version_on and unlock_policy_setting added.
  -- 00072 (IMP-154): attendance_wfh_days and leave_entitlement added.
  -- 00082 (IMP-172): app_send_email_test added.
  -- 00083 (IMP-174): legal_details_at and legal_details_for_run added.
  -- 00084 (IMP-176): policy_acknowledgement_status added.
  -- 00085 (IMP-178): payroll_employee_statutory_numbers and statutory_output_settings_for_run added.
  -- 00112 (Z-09a, D-08): start_export and get_export (the export job; the starter sees only their own).
  -- 00113 (Z-09b, D-08): record_export (a saved-report export made in its request).
  -- 00086 (IMP-180): bound_user_holds_report_share, bound_user_owns_saved_report, bound_user_sees_saved_report,
  -- report_email_ready, report_schedule_next and saved_report_audience added.
  -- 00087 (IMP-191): eps_new_member_cutoff and payroll_employee_eps_non_members added.
  -- 00088 (IMP-182): bound_user_reads_appraisal_rating added.
  -- 00089 (IMP-185): erasure_former_employees, erasure_preview, erasure_requests_view, file_object_purges_waiting
  -- and retention_purging added.
  -- 00090 (IMP-187): pf_wage_ceiling added.
  -- 00105 (D-04): app_session_fresh added.
  -- 00106 (D-36b): google_domains_valid (the settings row's check constraint runs it on every write).
  -- 00237 (Z-92a2, D-40): bind_report_delivery and queue_report_file (a scheduled report's file, built
  -- under its recipient's one-use delivery session; only the worker mints that session).
  -- 00239 (LVE-006, IMP-384): team_away (who on the caller's team is away, without type or reason).
  -- 00242 (KL-116, IMP-389): admin_second_admin_status; 00243 (IMP-391): admin_company_suspension_status;
  -- 00244 (D-52, IMP-393): admin_ip_allowlist, admin_set_ip_allowlist, admin_decide_ip_allowlist_request
  -- and admin_cancel_ip_allowlist_request (added 2026-12-24: the list was not updated with those units).
  -- (acube_auth gains auth_ip_allowed, 00244; acube_platform gains platform_disable_ip_allowlist, 00245.)
  -- 00246 (NFR-004, IMP-387): report_timesheet_lines (the timesheet reports' hours, as the row policies allow),
  -- never_joined_employees and bound_user_covered_branches (set versions of two per-row checks).
  -- 00251 (UX-D-003, UX-D-005): payslip_own_identifiers (the last four digits of the UAN and the credited account).
  -- 00252 (performance follow-up 3): tax_submission_declared (a proof's declared amount from a submission row already read).
  -- 00253 (review of 2026-12-25): payslip_own_hold_released (whether the hold on one's own payslip line was released).
  -- 00254 (UX-B-039): audit_summary_today (the day's audit counts, the all-branch audit.view check made once).
  -- 00259 (D-77, UX-B-034): users_last_sign_in (each given user's latest web sign-in, for the role's holders).
  -- 00261 (review of D-77, UX-A-034): attendance_today_parts (today's work from home and full-day leave, set-based).
  'functions granted to acube_app');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app' AND has_function_privilege('acube_auth', p.oid, 'EXECUTE')),
  'auth_accept_invitation,auth_accept_invitation_google,auth_complete_two_step,auth_complete_two_step_recovery,auth_confirm_password_reset,auth_inspect_invitation,auth_invitation_context,auth_invitation_google_context,auth_ip_allowed,auth_password_reset_context,auth_pending_totp,auth_reauth_context,auth_record_binding_refusal,auth_record_denial,auth_record_reauth_failure,auth_record_sign_in_failure,auth_record_two_step_failure,auth_record_unauthenticated_event,auth_record_unknown_sign_in,auth_rehash_password,auth_request_password_reset,auth_sign_in,auth_two_step_context,device_push,find_google_account,find_sign_in_account,rate_limit_hit,rate_limit_refund',
  -- 00012 (P09, IMP-046): auth_request_password_reset added.
  -- 00015 (S2 W5, IMP-053): auth_password_reset_context. 00016 (S2 W9, IMP-058): auth_invitation_context.
  -- 00069 (IMP-148): auth_invitation_google_context added; auth_accept_invitation_google takes the Google email.
  -- 00105 (D-04): auth_record_reauth_failure added.
  -- 00106 (D-36b): find_google_account (issuer, subject, email and hosted domain) replaces find_external_identity.
  -- 00107 (Z-04; KL-35, KL-46, KL-50, KL-54): auth_rehash_password and rate_limit_refund added; rate_limit_peek dropped.
  -- 00117 (Z-09c, D-08): auth_record_denial, auth_record_unknown_sign_in and auth_record_binding_refusal added.
  'functions granted to acube_auth');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname, ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app' AND has_function_privilege('acube_platform', p.oid, 'EXECUTE')),
  -- 00291 (D-86): platform_start_demo_data, platform_demo_data and the six demo_data_* functions that take the load's own credential.
  'demo_data_answers,demo_data_finish,demo_data_link,demo_data_progress,demo_data_remember,demo_data_user,platform_action_suspension_request,platform_complete_two_step,platform_complete_two_step_recovery,platform_confirm_totp_enrolment,platform_create_tenant,platform_demo_data,platform_disable_ip_allowlist,platform_dismiss_suspension_request,platform_find_account,platform_fulfil_second_admin_request,platform_get_tenant,platform_list_audit_events,platform_list_second_admin_requests,platform_list_suspension_requests,platform_list_tenants,platform_overview,platform_pending_totp,platform_reactivate_tenant,platform_record_sign_in_failure,platform_record_two_step_failure,platform_record_unknown_sign_in,platform_regenerate_recovery_codes,platform_reissue_first_admin_invitation,platform_security_posture,platform_session,platform_set_tenant_limits,platform_sign_in,platform_sign_out,platform_start_demo_data,platform_start_totp_enrolment,platform_suspend_tenant,platform_tenant_limits,platform_touch_session,platform_two_step_context',
  -- 00009 D8a: platform_suspend_tenant and platform_reactivate_tenant added.
  -- 00009 D8b: platform_list_suspension_requests, platform_action_suspension_request and
  -- platform_dismiss_suspension_request added.
  -- 00062 (IMP-129): platform_get_tenant, platform_overview, platform_pending_totp,
  -- platform_security_posture and platform_touch_session added.
  -- 00117 (Z-09c, D-08): platform_record_unknown_sign_in added.
  'functions granted to acube_platform');
SELECT pg_temp.assert_eq((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('app', 'public') AND p.proname IN ('find_session', 'find_invitation', 'find_password_reset')), 0::bigint, 'hash-accepting lookups remain');
-- P11: the whole catalogue (design section 6 rule 2): every app function's signature,
-- security mode, settings and grants, as one fingerprint. It is taken from the reviewed
-- migration; any change to a function, its arguments or its grants changes it and must be
-- reviewed. To see the list, run the inner query without md5().
SELECT pg_temp.assert_eq(
  (SELECT count(*) || ' ' || md5(string_agg(p.oid::regprocedure::text || ' ' || CASE WHEN p.prosecdef THEN 'definer' ELSE 'invoker' END
       || ' ' || coalesce(array_to_string(p.proconfig, ';'), '-') || ' ' || coalesce(array_to_string(p.proacl::text[], ';'), '-'),
       ' | ' ORDER BY p.oid::regprocedure::text))
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app'),
  -- 00009 D1 (reviewed 2026-12-09): +7 owner-only definer functions with no runtime grant
  -- (guard_permission_version, bump_permission_version_ins/del/upd, guard_granted_by,
  -- is_admin_equivalent, current_user_may_assign); the three readers keep their grants.
  -- 00009 D2 (reviewed 2026-12-09): +10 = admin_equivalent_without (the shared admin-equivalence
  -- definition), seven owner-only helpers (lock_company_for_change, current_user_may_assign_role,
  -- current_user_dominates, active_admin_remains, is_protected_target, notify_admins,
  -- record_refusal) and the acube_app functions admin_revoke_user_role, admin_set_user_status;
  -- admin_revoke_user_sessions was replaced (typed result), not added.
  -- 00009 D3 (reviewed 2026-12-09): +19. admin_equivalent_without became
  -- admin_equivalent_change (same definition, plus an optional hypothetical grant for
  -- Trigger A); is_protected_target replaced (pending requests count). Owner-only, no runtime
  -- grant: guard_role_grant_request, invalidate_grant_requests and its _new/_old/_both
  -- triggers, user_has_use, user_may_assign_role, user_assignment_covers,
  -- grant_gains_sensitive, grant_approval_triggers, create_grant, grant_audit_details,
  -- notify_users, current_session_verified, current_user_may_decide_grant. acube_app:
  -- admin_grant_user_role, admin_approve_role_grant, admin_reject_role_grant,
  -- admin_cancel_role_grant.
  -- 00009 D4 (reviewed 2026-12-09): +16. admin_equivalent_change gains the hypothetical-edit
  -- arguments (same single definition). Owner-only, no runtime grant: valid_decision_reason (shared
  -- with grant rejection), guard_role_change_request, invalidate_change_requests (the D3 trigger
  -- functions now call it too), role_pairs, pairs_minus, normalize_role_set,
  -- active_admin_remains_after_edit, role_change_triggers, user_may_assign_code,
  -- current_user_may_decide_change, apply_role_change, invalidate_change_request. acube_app:
  -- admin_request_role_change, admin_approve_role_change, admin_reject_role_change,
  -- admin_cancel_role_change.
  -- 00009 D5a (reviewed 2026-12-09): +3. Owner-only, no runtime grant: user_employee_branch,
  -- current_user_code_covers. acube_app: admin_revoke_invitation.
  -- 00009 D5b (reviewed 2026-12-09): +4. Owner-only, no runtime grant: install_mailer_key,
  -- retire_mailer_key, mailer_encrypt. acube_app: admin_issue_invitation.
  -- 00009 D5c (reviewed 2026-12-09): +1 owner-only recheck_invitee_grants; grant_gains_sensitive and
  -- grant_approval_triggers gain a skip-grant argument; both acceptance functions re-check grants.
  -- 00009 D6a (reviewed 2026-12-09): +1. acube_platform: platform_create_tenant.
  -- 00009 D6b (reviewed 2026-12-09): +1. acube_platform: platform_reissue_first_admin_invitation.
  -- 00009 D6c (reviewed 2026-12-09): +11 (two triggers, five internal helpers, two acube_app and two
  -- acube_platform functions); recheck_invitee_grants gains the invitation argument; the pending-account
  -- helper gains the request email (CX-D6c-2).
  -- 00009 D7a: +6 internal (guard_recovery_protected, rights_protected, mark_recovery_protected and three
  -- statement-level trigger functions); is_protected_target replaced in place.
  -- 00009 D7b: +15 (eleven internal; four acube_app: admin_request, approve, reject and cancel_account_action);
  -- admin_set_user_status replaced in place.
  -- 00009 D7c: +1 internal (restricted_for_role); the restricted-actor bars amend existing bodies.
  -- 00009 D7d: +4 internal (guard_clearance_record, has_pending_clearance,
  -- has_eligible_containment_approver, start_containment); no new runtime grant (the audit policy
  -- expression is inline).
  -- 00009 D7e: +8 (seven internal: close_clearance_attempt, expire_clearance_attempts,
  -- invalidate_clearance_attempts, three trigger functions, start_clearance; acube_app:
  -- app_cancel_clearance_attempt); auth_complete_two_step and app_rotate_session replaced in place.
  -- 00009 D7f: +10 (six internal: guard_email_verification_token, bound_clearance_attempt,
  -- issue_clearance_token, use_clearance_token, complete_clearance, clearance_email_ok; four acube_app:
  -- app_request_email_confirmation, app_confirm_email, app_request_email_change, app_confirm_email_change).
  -- 00009 D8a: +4 (two internal: clearance_close_tokens, platform_status_change_start; two
  -- acube_platform: platform_suspend_tenant, platform_reactivate_tenant); start_clearance takes the
  -- company lock and checks the company is active.
  -- 00009 D8b: +8 (internal: suspend_company, split out of platform_suspend_tenant;
  -- guard_company_suspension_request; platform_suspension_decision_start. acube_app:
  -- admin_request_company_suspension, admin_cancel_company_suspension_request. acube_platform:
  -- platform_list_suspension_requests, platform_action_suspension_request,
  -- platform_dismiss_suspension_request).
  -- 00010 (Prompt 07, IMP-038): +2 definer functions. rate_limit_hit(bytea, integer), EXECUTE
  -- for acube_auth only; rate_limit_purge(integer), owner only. Verified: the fingerprint
  -- without these two equals the previous value 223 c04d71b371a3e8534674f50fd7c01bde.
  -- 00011 (Prompt 07, IMP-041): +1 definer function, rate_limit_peek(bytea), EXECUTE for
  -- acube_auth only. Verified: the suite asserted 225 03089909ca4246e63cf22ca8e4da146b before 00011.
  -- 00012 (P09, IMP-046): +9 definer functions. acube_app: issue_job_token. acube_auth:
  -- auth_request_password_reset. acube_worker: bind_job, job_token_purge, assertion_purge (and
  -- EXECUTE on the existing rate_limit_purge). acube_mailer: mailer_claim_next, mailer_mark_sent.
  -- Internal: current_job, outbox_source. Verified: without the nine and the acube_worker entry
  -- on rate_limit_purge, the fingerprint equals the previous value 226 d2c2263a3702385a5d06896469168f4d.
  -- 00013 (S2 W4, IMP-051): auth_complete_two_step_recovery gains p_request_id (6 arguments);
  -- auth_two_step_context gains return columns (not part of the signature). Verified by diffing
  -- the inner query at versions 12 and 13: that one signature is the only difference; count,
  -- security mode, settings and grants unchanged.
  -- 00014 (S2 W4b, IMP-052): +3 definer functions. acube_auth: auth_pending_totp(text),
  -- auth_reauth_context(text). Internal, owner only: find_live_session(text). Verified: without
  -- the three, the fingerprint equals the previous value 235 fc03322e94b5244474fa5a1ffb820088.
  -- 00015 (S2 W5, IMP-053): +1 definer function, auth_password_reset_context(text), EXECUTE for
  -- acube_auth only. Verified: without it, the fingerprint equals the previous value
  -- 238 1e89b681a4b04c8145fc2215fe1f4009.
  -- 00016 (S2 W9, IMP-058): +1 definer function, auth_invitation_context(text), EXECUTE for
  -- acube_auth only. Verified: without it, the fingerprint equals the previous value
  -- 239 e88bc65821699406a28e62335940ed28.
  -- 00018 (S3, IMP-060): +3 definer functions, EXECUTE for acube_app: permission_catalogue(),
  -- users_with_two_step(uuid[]), current_user_covers_user(text, uuid). Verified: without the
  -- three, the fingerprint equals the previous value 240 1f8391f3067cd143008073db6cfecb49.
  -- 00019 (S6a, IMP-061): +1 definer function, current_user_covers_employee(text, uuid),
  -- EXECUTE for acube_app. Verified: without it, the fingerprint equals the previous value
  -- 243 beb151076e5b623696fef19a95eba362.
  -- 00020 (S6b, IMP-062): +2 definer functions, EXECUTE for acube_app: admin_link_employee_user(uuid,
  -- uuid) and bound_user_covers_employee(text, uuid). Verified: without the two, the fingerprint
  -- equals the previous value 244 9c8f158236258f1516232ae929ae9553.
  -- 00022 (S11, IMP-064): +2 definer functions, EXECUTE for acube_app: bound_user_all_scope(text)
  -- and bound_user_covers_project(text, uuid). Verified: without the two, the fingerprint equals
  -- the previous value 246 4ed14c8f85908305c78a2827c2a134e5.
  -- 00024 (S10, IMP-066): +4 definer functions. EXECUTE for acube_app: bound_user_is_employee(uuid),
  -- bound_user_manages_employee(uuid), bound_user_approves(uuid). Owner only: add_leave_settings()
  -- (the tenants trigger). Verified: without the four, the fingerprint equals the previous value
  -- 248 78ae2982257804ac05366bb657088456.
  -- Later in 00024: +2 more, leave_approver(uuid) (definer, EXECUTE for acube_app) and
  -- guard_leave_status() (invoker trigger, owner only); without all six the fingerprint is still 248.
  -- 00025 (S9, IMP-067): +2 owner-only invoker trigger functions: stamp_attendance_punch() and
  -- guard_correction_status(). Verified: without the
  -- two, the fingerprint equals the previous value 254 b9ca80ea381500d60ca31736859fa562.
  -- Later in 00025 (review CL-S9-1 #1): +1 definer, attendance_leave_days(uuid, date, date),
  -- EXECUTE for acube_app. Verified: without it, the fingerprint equals 256 1c5e330b0eb8d915af269a792454da04.
  -- 00026 (S12, IMP-068): +2 owner-only invoker trigger functions, guard_timesheet_entry() and
  -- guard_timesheet_week(). Verified: without the two, the fingerprint equals 257 c865d355baaa7c93ac7fa5a1382e251e.
  -- 00027 (S13, IMP-069): +2 owner-only invoker trigger functions, guard_asset_custody() and
  -- guard_asset_request(). Verified: without the two, the fingerprint equals 259 d57b864da7582492e4b8b97090231dda.
  -- 00028 (S14, IMP-070, review CL-S14-1 #1): +1 definer, bound_user_covers_branch(text, uuid),
  -- EXECUTE for acube_app. Verified: without it, the fingerprint equals 261 b2dbb4672c6424feadb98fdc1db495ad.
  -- 00030 (IMP-079): +4. Owner-only invoker triggers payroll_run_transition() and
  -- payroll_run_guard(); definers bound_user_paid_in(uuid) and payroll_employees_with_bank(uuid[]),
  -- EXECUTE for acube_app. Verified: without the four, the fingerprint equals 262 71185c58e08567166bf4e2df56c16056.
  -- 00033 (IMP-090): +3 definers. payroll_release_has_bank(uuid), EXECUTE for acube_app; owner-only
  -- triggers payroll_bank_advice_order() and payroll_bank_payment_check(). Verified: the suite
  -- asserted 266 7d212277001cc4afa02e7033d10ad11f through 00032.
  -- 00035 (IMP-092): +1. Owner-only invoker trigger payroll_off_cycle_inputs(). Verified: the suite
  -- asserted 269 0da9e5b927cba0a40e27db78df944f18 through 00034.
  -- 00036 (IMP-093): +2. Owner-only invoker triggers payroll_arrears_row() and
  -- payroll_arrears_unchanged(). Verified: the suite asserted 270 7670fb7d78020fb4205b317c86bd1ddc through 00035.
  -- 00037 (IMP-094): +2. Owner-only invoker triggers payroll_line_salary_row() and payroll_line_salaries_whole().
  -- Verified: the suite asserted 272 eef3613c3c87d1c0449284c085a4a7f7 through 00036.
  -- 00038 (IMP-095): +2. payroll_unpaid_leave(uuid[], date, date) (definer, EXECUTE for acube_app) and the
  -- owner-only invoker trigger leave_payroll_lock(). Verified: the suite asserted 274 3f5e2e9a4543585841eb93631d45ab6d through 00037.
  -- 00039 (IMP-096): +1. payroll_employee_pans(uuid[]) (definer, EXECUTE for acube_app). Verified: the suite
  -- asserted 276 473ca1c23b70d13374a2f8aab65a709e through 00038.
  -- 00040 (IMP-097): +1. app_set_employee_gender(uuid,timestamptz,text) (definer, EXECUTE for acube_app).
  -- Verified: the suite asserted 277 567f57451b42b69652350e6456dfadad through 00039.
  -- 00041 (IMP-098): +5, all owner only. payroll_lifecycle_lock(uuid), payroll_lifecycle_statement_lock() and
  -- payroll_unlock_allowed(uuid,uuid) (invokers), and the definer triggers payroll_unlock_write() and payroll_unlock_apply();
  -- payroll_run_transition() replaced in place. Verified: the suite asserted 278 5a777fef6c623a4f3215298377f6f88e through 00040.
  -- 00042 (IMP-099): +1. payroll_employee_pt_classes(uuid[]) (definer, EXECUTE for acube_app). Verified: the
  -- suite asserted 283 2c2cc0ae658c47c1b8c21fc2c0d3801f through 00041.
  -- 00043 (IMP-101): +1. payroll_input_marks(uuid) (definer, EXECUTE for acube_app). Verified: the suite asserted
  -- 284 cf5e0e7d53aa77d056e2b242190656e1 through 00042.
  -- 00046 (IMP-105): +4. bound_user_reads_declarations() (invoker, EXECUTE for acube_app), the invoker
  -- triggers tax_declaration_write() and tax_declaration_window_write(), and the owner-only definer trigger
  -- tax_declaration_snapshot(). The count rose by exactly these four (285 to 289); reviewed 2026-12-15.
  -- 00048 (IMP-108): +3. employee_loan_write() (definer trigger, owner only: it numbers loans across the
  -- company), loan_recovery_check() (invoker trigger, owner only) and employee_loan_recovered(uuid) (definer,
  -- EXECUTE for acube_app: a loan's balance for its borrower and payroll readers); payroll_input_marks(uuid) is
  -- replaced with the same signature, settings and grants. The count rose by exactly these three (289 to 292);
  -- reviewed 2026-12-15.
  -- 00049 (IMP-111): +2. claim_type_write() (invoker trigger, owner only: it keeps the code and stamps
  -- updated_at) and reimbursement_claim_write() (definer trigger, owner only: it numbers claims across the company
  -- and guards each status change). No runtime grant. The count rose by exactly these two (292 to 294); reviewed
  -- 2026-12-15.
  -- 00050 (IMP-112): +3. claim_payment_check() and payroll_run_claims_agree() (invoker triggers, owner only) and reimbursement_paid_period(uuid)
  -- (definer, EXECUTE for acube_app: the month a claim was paid, for its claimant, approver and payroll readers);
  -- payroll_input_marks(uuid) is replaced with the same signature, settings and grants. The count rose by exactly
  -- these three (294 to 297); reviewed 2026-12-15.
  -- 00051 (IMP-115) adds five: announcement_state (invoker SQL, EXECUTE for acube_app), bound_user_in_audience
  -- and announcement_audience_size (definer, search_path pinned, EXECUTE for acube_app) and the invoker
  -- triggers announcement_guard and announcement_check (no EXECUTE for PUBLIC). The count rose by exactly
  -- these five (297 to 302); reviewed 2026-12-15.
  -- 00052 (IMP-121) adds eleven: joiner_branch (definer, owner only: the joiner's branch on the joining day or
  -- today), bound_user_covers_joiner, app_create_joiner, app_set_joining_date and onboarding_counts (definer,
  -- search_path pinned, EXECUTE for acube_app), onboarding_employee_status (definer trigger, owner only: it sets the
  -- employee's status on joining or withdrawing) and the invoker triggers onboarding_guard, onboarding_check,
  -- onboarding_item_guard, onboarding_item_check and onboarding_settings_guard (no EXECUTE for PUBLIC). The count
  -- rose by exactly these eleven (302 to 313); reviewed 2026-12-15. Then twelve: joiner_never_joined (definer SQL,
  -- search_path pinned, EXECUTE for acube_app: the payroll rule of BR-ONB-001, paid once joined), with
  -- payroll_input_marks(uuid) replaced with the same signature, settings and grants (302 to 314); reviewed 2026-12-15.
  -- 00053 (IMP-117) adds nine: helpdesk_policy and helpdesk_ticket_state (invoker SQL, EXECUTE for acube_app),
  -- bound_user_handles_ticket (definer, search_path pinned, EXECUTE for acube_app), helpdesk_ticket_number and
  -- helpdesk_ticket_log (definer triggers, owner only: the number and the employee and branch snapshot; the event log)
  -- and the invoker triggers helpdesk_settings_guard, helpdesk_ticket_guard, helpdesk_ticket_check and
  -- helpdesk_message_guard (no EXECUTE for PUBLIC). The count rose by exactly these nine (314 to 323); 2026-12-15.
  -- 00055 (IMP-124) adds eleven: bound_user_exit_teams, exit_case_private and exit_clearance_context (definer,
  -- search_path pinned, EXECUTE for acube_app: the clearing teams a user acts for; an exit's private fields for exit
  -- managers and the employee only; an exit's assets, loans and claims still open), user_access_ended
  -- (definer, owner only: AUTH-013, whether an employee's access has ended), exit_case_employee_status and
  -- exit_clearance_progress (definer triggers, owner only: on notice and exited; confirmed to clearing) and the invoker
  -- triggers exit_settings_guard, exit_case_guard, exit_case_check, exit_clearance_guard and exit_interview_guard (no
  -- EXECUTE for PUBLIC); auth_sign_in and bind_session are replaced with the same signatures, settings and grants.
  -- Verified: without the eleven, the fingerprint equals the previous value 323 715d1cc7278960fe4bf4b6cefbf39f0c. 2026-12-15.
  -- 00056 (IMP-119) adds six: bound_user_reads_employee_documents and bound_user_reads_file (definer SQL, search_path
  -- pinned, EXECUTE for acube_app: who reads an employee's documents, and a file through the record it is attached to)
  -- and the invoker triggers files_guard, files_check, employee_document_guard and employee_document_check (no EXECUTE
  -- for PUBLIC). The count rose by exactly these six (334 to 340); reviewed 2026-12-15.
  -- 00057 (IMP-119 fix, Codex review) adds one: bound_user_downloads_file (definer SQL, search_path pinned, EXECUTE
  -- for acube_app: a download link only for a ready file attached to a record the caller may read). The count rose
  -- by exactly this one (340 to 341); 2026-12-15.
  -- 00058 (IMP-125) adds eleven: exit_case_settlement_terms, bound_user_reads_settlement, settlement_calendar and
  -- settlement_earned_leave (definer SQL, search_path pinned, EXECUTE for acube_app: an exit's notice terms, who reads
  -- a settlement, the working calendar and the earned-leave balance, for payroll and HR); payroll_settlement_opens,
  -- payroll_settlement_moves_case and payroll_run_leavers_settled (definer triggers, owner only: a settlement opens
  -- for a confirmed exit past its LWD, moves the exit, and keeps a monthly run from paying a settled month);
  -- exit_case_settlement_move and exit_case_settlement_status (invoker, EXECUTE for acube_app: the exit's guard and
  -- check call them as the caller; false for the application role) and the invoker triggers settlement_row and
  -- payroll_settlement_inputs (no EXECUTE for PUBLIC); exit_case_guard, exit_case_check, loan_recovery_check,
  -- claim_payment_check and payroll_arrears_row are replaced with the same signatures, settings and grants. The
  -- count rose by exactly these eleven (341 to 352); 2026-12-15.
  -- Migration 00059 (IMP-137, tax proofs) adds tax_proof_declared (invoker SQL, EXECUTE for acube_app: a section's
  -- declared amount), tax_year_payroll_closed (definer, search_path pinned, EXECUTE for acube_app: whether the tax
  -- year's March run is approved), the invoker triggers tax_proof_guard, tax_proof_check and tax_proof_file_guard and
  -- the definer trigger tax_proof_log (no EXECUTE for PUBLIC); bound_user_reads_file and payroll_input_marks are
  -- replaced with the same signatures, settings and grants. The count rose by exactly these six (352 to 358); 2026-12-15.
  -- Migration 00060 (IMP-135, notifications) adds notify, notification_audience, notification_holders and
  -- notification_email_configured (definer, search_path pinned, EXECUTE for acube_app only: the one notification
  -- writer, two recipient helpers and whether a mailer key is installed), the definer trigger
  -- notification_template_guard and the invoker trigger notification_settings_guard (no EXECUTE for PUBLIC);
  -- mailer_claim_next and mailer_mark_sent are replaced with the same signatures, settings and grants
  -- (acube_mailer only). The count rose by exactly these six (358 to 364); 2026-12-15.
  -- Migration 00061 (IMP-123, idempotency store) adds idempotency_begin, idempotency_complete, idempotency_release
  -- and idempotency_check (invoker, search_path pinned, EXECUTE for acube_app: the caller's own keys under row-level
  -- security) and idempotency_sweep (definer, search_path pinned, EXECUTE for acube_app: deletes expired keys of the
  -- bound company only). The count rose by exactly these five (364 to 369); without them the fingerprint is still
  -- 364 12a9a0d286e03ceb1df60ec9a3848ea9; 2026-12-15.
  -- 00062 (IMP-129, reviewed 2026-12-15): +5 definer functions granted to acube_platform only
  -- (platform_pending_totp, platform_touch_session, platform_get_tenant, platform_overview,
  -- platform_security_posture); platform_start_totp_enrolment (typed E10 outcome) and
  -- platform_list_audit_events (admin and company names) were replaced, not added;
  -- platform_confirm_totp_enrolment, platform_record_two_step_failure,
  -- platform_complete_two_step_recovery and platform_record_sign_in_failure changed in place.
  -- The count rose by exactly these five (369 to 374).
  -- 00063 (IMP-133, 2026-12-16): +2 definer functions, search_path pinned, EXECUTE for acube_app only
  -- (project_hour_totals, project_hour_series: hours per project the caller may read, never a person).
  -- The count rose by exactly these two (374 to 376); without them it is still 374 10768790de6f7c2954a84b0c8ddf678a.
  -- 00064 (IMP-131, 2026-12-16): +4. pm_team_week and project_hours_between (definer, search_path pinned, EXECUTE for acube_app
  -- only: a week's people on the projects the caller covers, with hours, status and leave days but no entry or reason; hours per
  -- covered project over a range), project_policy (invoker SQL, EXECUTE for acube_app: the settings or the provisional defaults)
  -- and the invoker trigger project_settings_guard (no EXECUTE for PUBLIC). The count rose by exactly these four (376 to 380).
  -- 00065 (IMP-140, 2026-12-16): +2. resource_planner_month (definer, search_path pinned, EXECUTE for acube_app only: a month's
  -- people in the caller's scope with their weighted allocation; another manager's projects folded and unnamed) and planner_policy
  -- (invoker SQL, EXECUTE for acube_app: the planner thresholds or the provisional defaults). The count rose by exactly these two
  -- (380 to 382); without them it is still 380 267fb34fae5f5440f60852bef909cc9e.
  -- 00066 (IMP-142, 2026-12-16): +5. app_update_own_contact and app_set_employee_contact (definer, search_path pinned, EXECUTE
  -- for acube_app only: the employee's own self-edit fields; HR's contact fields under employees.records.manage at the employee's
  -- branch), employee_change_request_verify (definer trigger: the proof is the employee's own document of the right type),
  -- write_employee_contact (invoker, no EXECUTE for anyone: the shared writer) and the invoker trigger
  -- employee_change_request_guard. The count rose by exactly these five (382 to 387).
  -- 00067 (IMP-144, 2026-12-16): +5. grade_headcounts and helpdesk_queue_handlers (definer, search_path pinned, EXECUTE for
  -- acube_app only: counts of active people per grade; each help desk queue's active handlers, both for structure viewers),
  -- master_value_history (definer trigger: the label history), and the invoker triggers master_value_guard and
  -- designation_grade_guard. The count rose by exactly these five (387 to 392).
  -- 00068 (IMP-146, 2026-12-16): +11. app_set_branch_shift, attendance_day, employee_shift_days and employee_night_rule (definer, search_path
  -- pinned, EXECUTE for acube_app only: a branch's shift for all-branch attendance managers; each day's shift and the
  -- night window of an employee the caller may read; the attendance day of an instant); attendance_day_of, employee_state_rules, shift_assignment_guard and add_attendance_defaults
  -- (definer, owner only: the attendance day for the punch stamp, the state settings of an employee, the assignment and night-work guard, a new company's General
  -- shift); and the invoker functions shift_crosses_window, branch_shift_guard and night_consent_stamp, executable by no runtime
  -- role. stamp_attendance_punch (00025) becomes a definer trigger, to stamp the attendance day. The count rose by exactly
  -- these eleven (392 to 403).
  -- 00069 (IMP-148, 2026-12-16): +2. app_unlink_google (definer, search_path pinned, EXECUTE for acube_app only: removes the
  -- caller's Google link after re-authentication, never the last method) and auth_invitation_google_context (definer, search_path
  -- pinned, EXECUTE for acube_auth only: the invitee of an open invitation while the company allows Google). app_link_google and
  -- auth_accept_invitation_google are replaced with an email argument (same count); find_external_identity and
  -- auth_inspect_invitation follow the company's Google switch. The count rose by exactly these two (403 to 405).
  -- 00070 (IMP-150, 2026-12-16): +3. notification_delivery_summary, google_linked_user_count and app_send_template_test (definer,
  -- search_path pinned, EXECUTE for acube_app only, all-branch organization.settings.manage: the company's email deliveries by
  -- state and reason code, the count of linked Google users, and one test email of a template to the caller). The count rose by
  -- exactly these three (405 to 408).
  -- 00071 (IMP-152, 2026-12-16): +9. lock_policy_setting and unlock_policy_setting (definer, search_path pinned, EXECUTE for acube_app,
  -- all-branch organization.settings.manage, audited), policy_closed_through and policy_setting_version_on (definer, readers of the bound
  -- company), policy_closed_through_of, record_policy_setting_version and policy_setting_lock_guard (definer, owner only: the closed
  -- period, the version trigger and the lock guard, ACB11), and policy_setting_lock_row_guard (invoker trigger: a lock closes once).
  -- After the Codex review, policy_setting_snapshot (definer, owner only: an area's values with the tables it covers) is the ninth.
  -- The count rose by exactly these nine (408 to 417).
  -- 00072 (IMP-154, 2026-12-16): +5. add_leave_policy_settings (definer trigger, owner only: a company's leave policy row),
  -- record_leave_refusal (definer trigger, owner only: refused regular days), leave_entitlement_of (definer, owner only: accrual by
  -- month and the days carried in), leave_entitlement (definer, EXECUTE for acube_app: to the employee, their manager and leave
  -- readers covering them) and attendance_wfh_days (definer, EXECUTE for acube_app: approved work-from-home days, own or covered).
  -- app.settlement_earned_leave and app.policy_closed_through_of were replaced in place. The count rose by exactly these five (417 to 422).
  -- 00073 (IMP-156, 2026-12-16): +1. attendance_flag_period_guard (definer trigger, owner only: an approved payroll month freezes its
  -- flags, ACB12, after the payroll-leave lock). app.payroll_unpaid_leave was replaced in place (confirmed flags). 422 to 423.
  -- 00074 (IMP-158, 2026-12-16): +8. add_approval_settings (definer trigger, owner only: a company's approval settings row),
  -- approval_working_days (definer, owner only: working days by the weekly offs and company-wide holidays),
  -- approval_delegation_guard (definer trigger, owner only), approval_delegates (definer, EXECUTE for acube_app: whom the bound
  -- user may delegate to), approval_step_role and approval_step_overdue (definer, EXECUTE for acube_app: who may act on a step,
  -- and whether it is overdue), approval_escalation_target (definer, owner only) and approval_reminders_run (definer, EXECUTE for
  -- acube_worker only: the hourly job). app.bound_user_approves and app.exit_case_check were replaced in place. 423 to 431.
  -- 00075 (IMP-160, 2026-12-16): +7. add_timesheet_settings (definer trigger, owner only: a company's timesheet settings row),
  -- timesheet_rules_of (definer, owner only: the rules a week follows, with its version and deadline), timesheet_rules (definer,
  -- EXECUTE for acube_app: the same for the bound company), timesheet_week_rules_guard (definer trigger, owner only: the version,
  -- the late flag and the daily note at submission), reopen_timesheet_week (definer, EXECUTE for acube_app: the approver reopens
  -- an approved week with a reason), timesheet_remind (definer, owner only) and timesheet_reminders_run (definer, EXECUTE for
  -- acube_worker only: the reminder job). app.policy_closed_through_of (the timesheet_week period) and app.guard_timesheet_week
  -- (approved to draft only by reopening) were replaced in place. 431 to 438.
  -- 00076 (IMP-162, 2026-12-16): +6. payroll_pay_date_of (definer, owner only: a month's pay date by the rule),
  -- payroll_pay_date (definer, EXECUTE for acube_app: the same for the bound company, to payroll run managers and settings
  -- holders), payroll_input_cutoff_day_of and payroll_input_cutoff_of (definer, owner only: a month's cutoff day by the payroll
  -- version in force on its last day, and its instant in company time), payroll_run_cutoff and payroll_run_after_cutoff
  -- (definer, EXECUTE for acube_app: a regular run's cutoff and the inputs recorded after it, to run readers). Verified:
  -- without the six, the fingerprint equals the previous value 438 1f7e8fa0f0a58c4c51db390369a8cbae. 438 to 444.
  -- 00077 (IMP-164, 2026-12-16): +4. add_loan_settings (definer trigger, owner only: a company's loan settings row),
  -- loan_rules_of (definer, owner only: the loan and advance values a new request follows, with the loans version, source and
  -- date), loan_rules (definer, EXECUTE for acube_app: the same for the bound company, for any bound user) and
  -- employee_loan_settings_guard (definer trigger, owner only: a request's settings version; a product that is off, a tenure,
  -- limit or rate outside the settings refused). Verified: without the four, the fingerprint equals the previous value
  -- 444 475b683ce97d3de2d58562a5b599dc47. 444 to 448.
  -- 00078 (IMP-189, 2026-12-17): +1. check_salary_gross_lines (definer trigger, search_path pinned, owner only: on the
  -- with_employer_costs basis a salary's lines add up to its monthly gross, as deferred constraint triggers on employee_salaries
  -- and employee_salary_lines; the Codex High finding on IMP-189). Verified: without it, the fingerprint equals the previous
  -- value 448 2bcbb30bcb18289cca8fbccdf67a2531. 448 to 449.
  -- 00079 (IMP-166, 2026-12-17): +5. add_claim_settings (definer trigger, owner only: a company's claim settings row),
  -- claim_rules_of (definer, owner only: the reimbursement values a new claim follows, with the claims version, source and date),
  -- claim_rules (definer, EXECUTE for acube_app: the same for the bound company), reimbursement_claim_file_guard (definer trigger,
  -- owner only: a bill is the claimant's own ready claim_bill upload, before its claim, at most five) and
  -- reimbursement_claim_settings_guard (definer trigger, owner only: a claim's settings version; a benefit type that is off, a
  -- missing manager step or a missing bill above the threshold refused). bound_user_reads_file is replaced (claim_bill branch).
  -- Verified: without the five, the fingerprint equals the previous value 449 ec62571bc7620835709556fddd89b158. 449 to 454.
  -- 00080 (IMP-168, 2026-12-17): +3. add_asset_settings (definer trigger, owner only: a company's asset settings row),
  -- guard_accessory_item (invoker trigger, no runtime grant: an accessory goes in a shown category) and
  -- guard_accessory_assignment (definer trigger, owner only: an issue takes stock and never below zero, a return closes once
  -- and puts usable ones back, loss or damage needs a note). Verified: without the three, the fingerprint equals the previous
  -- value 454 9347b2c5152bbb8158692abf4820bb44. 454 to 457.
  -- 00081 (IMP-170, 2026-12-17): +10. add_aadhaar_settings (definer trigger, owner only: a company's Aadhaar notice row),
  -- aadhaar_notice_of (definer, owner only: the notice in force on a day, with its version, source and date), aadhaar_notice
  -- (definer, EXECUTE for acube_app: the same for the bound company, for any bound user), employee_aadhaar_guard (definer trigger,
  -- owner only: who records the last 4 digits, the consent stamp, the notice in force), purge_aadhaar_after_exit (definer, owner
  -- only: the last 4 digits deleted at exit + 1 year, audited), bound_user_reads_aadhaar_card (definer, EXECUTE for acube_app:
  -- records and documents access covering the employee, never their own) and employee_document_aadhaar_guard (definer trigger,
  -- owner only: HR attaches a card after consent), reject_delete_except_aadhaar_card (invoker trigger: documents and files stay
  -- append-only except one named Aadhaar card file deleted by owner code), delete_aadhaar_cards (definer, owner only: the card's
  -- document and file rows deleted, the object queued) and employee_aadhaar_removed (definer trigger, owner only: the card goes with
  -- the digits; Codex). bound_user_reads_file is replaced (the card restricted). Verified: without the ten, the fingerprint equals
  -- the previous value 457 808e684c5b2f06c7d49d94d01cab1ddc. 457 to 467.
  -- 00082 (IMP-172, IMP-173, 2026-12-17): +4. add_email_sender_settings (definer trigger, owner only: a company's email sender row),
  -- mailer_mark_failed and mailer_sender_of (definer, EXECUTE for acube_mailer only, under the claim's lease: a failed attempt's
  -- backoff or dead-letter with a reason code; the company's sender settings) and app_send_email_test (definer, EXECUTE for
  -- acube_app: an all-branch settings manager's SMTP test email to themselves, audited). notify, mailer_claim_next, mailer_mark_sent,
  -- notification_delivery_summary and policy_setting_snapshot are replaced with the same signatures, settings and grants.
  -- Verified: without the four, the fingerprint equals the previous value 467 c9db00fb7176008e8dcd1ad52d6f3b8b. 467 to 471.
  -- 00083 (IMP-174, IMP-175, 2026-12-17): +5. add_organization_legal_details (definer trigger, owner only: a company's legal
  -- details row), legal_details_of (definer, owner only: a company's details now or as of a moment, with the version),
  -- legal_details_at (definer, EXECUTE for acube_app: the bound company's details as of a moment, for letters),
  -- payroll_run_legal_details (definer trigger, owner only: a run records the legal_details version its approval saw; Codex)
  -- and legal_details_for_run (definer, EXECUTE for acube_app: what a run's payslips print).
  -- Verified: without the five, the fingerprint equals the previous value 471 63a8dba98aaeb9b6a0f658a12c1bb284 (the run at 82);
  -- without the last two it equals 474 c65abf53d17841c71919755d0a198698. 471 to 476.
  -- 00084 (IMP-176, IMP-177, 2026-12-17): +6. add_policy_settings (definer trigger, owner only: a company's policies settings
  -- row), policy_document_guard, policy_version_guard, policy_acknowledgement_guard and policy_reminder_guard (definer triggers,
  -- owner only: who writes, the stamps, version numbering under a per-document lock, a ready policy_document file of the
  -- publisher's, the latest version only, once a day is the API's) and policy_acknowledgement_status (definer, EXECUTE for
  -- acube_app: all-branch policies.manage only, who in the audience has acknowledged the latest version). bound_user_reads_file is
  -- replaced (a policy_document file for the company while its document is not archived). The count rose by exactly these six;
  -- the previous value at 83 is 476 41af17c6c027c4c11e06aed21eb8e5f3 (IMP-174's committed run). 476 to 482.
  -- 00085 (IMP-178, IMP-179, 2026-12-17): +4. add_statutory_output_settings (definer trigger, owner only: a company's
  -- statutory output settings row), payroll_run_statutory_outputs (definer trigger, owner only: the settings version a run's
  -- approval saw, as 00083's legal details), payroll_employee_statutory_numbers (definer, EXECUTE for acube_app: all-branch
  -- payroll.runs.manage only, the UAN and ESI IP number of the given employees) and statutory_output_settings_for_run
  -- (definer, EXECUTE for acube_app: run readers only, the settings of the version recorded at the run's approval). The count
  -- rose by exactly these four; the previous value at 84 is 482 30d9f80f49ed97b2ba5d01a3a8074e54. 482 to 486.
  -- 00086 (IMP-180): eleven saved-report functions: user_sees_saved_report (internal), bound_user_sees_saved_report,
  -- bound_user_holds_report_share, bound_user_owns_saved_report, saved_report_audience and report_email_ready (definer, acube_app),
  -- report_schedule_next (invoker, immutable, acube_app), the guards saved_report_guard, report_schedule_guard and
  -- report_recipient_guard, and report_schedules_run (acube_worker). 486 to 497.
  -- 00087 (IMP-191, IMP-192, 2026-12-17): +2. payroll_employee_eps_non_members (definer, EXECUTE for acube_app: run viewers,
  -- managers or approvers for all branches, who of the given employees is outside EPS) and eps_new_member_cutoff (definer,
  -- EXECUTE for acube_app: the bound company's cutoff, for the bank-detail manager's check). payroll_input_marks is replaced
  -- (same signature). 497 to 499.
  -- 00088 (IMP-182, 2026-12-17): +8. appraisal_settings_guard, add_appraisal_settings (the tenants trigger), appraisal_cycle_guard,
  -- appraisal_cycle_open (after insert: one appraisal per employee in post), appraisal_guard, appraisal_rating_guard and
  -- appraisal_rating_stage (definer triggers, owner only), and bound_user_reads_appraisal_rating (definer, EXECUTE for acube_app:
  -- the appraiser, the employee once signed off, or HR covering the employee who is not they). The count rose by exactly these
  -- eight; the previous value at 87 is 499 9da0673dc6768a7017f10b94e15513f1. 499 to 507.
  -- 00089 (IMP-185, IMP-186, 2026-12-17): +22 -1. Owner only: add_retention_settings (definer trigger: a company's
  -- retention row), delete_employee_documents, clear_employee_contact, delete_helpdesk_tickets, retention_purge,
  -- erasure_counts, erase_personal_data (definer: the purge and erasure pieces), erasure_request_guard (definer trigger:
  -- maker-checker and the erasure on approval), retention_months_in_force (definer: the period in force after the
  -- 7-day safety delay) and the invokers personal_document_types and erased_email. Invoker triggers:
  -- reject_delete_unless_purging (replacing 00081's reject_delete_except_aadhaar_card, dropped). For acube_app:
  -- erasure_preview, erasure_former_employees, erasure_requests_view (definer: all-branch employees.erasure.manage),
  -- file_object_purges_waiting (definer: counts only) and retention_purging (invoker: the onboarding triggers' WHEN).
  -- For acube_worker: retention_due_companies, retention_run_company, file_object_purges_due, file_object_purge_done
  -- and file_object_purge_failed. guard_timesheet_entry is replaced (same signature and grants). The previous value
  -- at 88 is 507 2e1e83b987777afe1605d3678c713991. 507 to 528.
  -- 00090 (IMP-187, 2026-12-17): +1. pf_wage_ceiling (definer, EXECUTE for acube_app: the bound company's PF wage
  -- ceiling and its date). payroll_input_marks is replaced (same signature and grants). Verified: without it, the
  -- fingerprint equals the previous value 528 fa8c30d4971d8c46d6ef5c5895af1158. 528 to 529.
  -- 00091 (IMP-198, 2026-12-18): +1. list_role_grant_requests (definer, EXECUTE for acube_app: the bound company's
  -- role-grant requests with the viewer facts, for access.roles.assign). Verified: without it, the fingerprint
  -- equals the previous value 529 1574b2987c2cc272e7ac781802840bf0. 529 to 530.
  -- 00096 (IMP-216, 2026-12-19): +1. list_live_sessions (definer, EXECUTE for acube_app: the bound company's
  -- live sessions for users.view within its scope; sessions are own-rows for the app role). Verified:
  -- without it, the fingerprint equals the previous value 530 3afffc219e1149048f8ff993cdd70e48. 530 to 531.
  -- 00097 (IMP-217, 2026-12-19): +1. list_account_action_requests (definer, EXECUTE for acube_app: the bound
  -- company's account-action requests for users.manage, U-18 kept). Verified: without it, the fingerprint
  -- equals the previous value 531 19ba9368cfd0dae1f82b8a305d28a1ec. 531 to 532.
  -- 00098 (IMP-218, 2026-12-19): +1. list_role_change_requests (definer, EXECUTE for acube_app: the bound
  -- company's role-change requests for access.roles.assign). Verified: without it, the fingerprint equals
  -- the previous value 532 ea6be358db8e0eebf5c5840ed887e431. 532 to 533.
  -- 00099 (IMP-220, 2026-12-19): +1. employee_bank_accounts_guard (definer trigger function, no EXECUTE for
  -- any runtime role: own-record writes, closed accounts, verification once, the recorded actor). Verified:
  -- without it, the fingerprint equals the previous value 533 a6ed45aa47abe6836fbc7641bad669f0. 533 to 534.
  -- 00101 (IMP-224, 2026-12-19): +1. admin_revoke_all_sessions (definer, EXECUTE for acube_app: sign everyone
  -- out for an all-branch users.manage holder, per-person dominance and restriction, the caller last). Verified:
  -- without it, the fingerprint equals the previous value 534 e60d7e94ca1ccb5d2da7940f69a10f6a. 534 to 535.
  -- 00102 (IMP-225, 2026-12-19): +3. bound_user_reports, bound_user_employees and
  -- bound_user_covered_employees (definer, EXECUTE for acube_app: sets equal to bound_user_manages_employee,
  -- bound_user_is_employee and bound_user_covers_employee; test 124). Verified: without bound_user_reports the
  -- fingerprint equals the previous value 535 b8c693aa23873546d8367ee506d6fba3, and without the other two it is
  -- 536 d58287cbcd72aae40bb6b78da18942d3. 535 to 538.
  -- 00103 (IMP-226, 2026-12-19): +2. payroll_settings_for_period (definer, EXECUTE for acube_app: a closed
  -- month's recorded settings, all-branch run makers only; test 125) and payroll_run_settings_version (trigger,
  -- not granted). Verified: without them, the fingerprint equals the previous value 538 6ce73c59...186f2.
  -- 00104 (IMP-227): +1. reopen_flag_on_correction (trigger, not granted; KL-127). Verified: without it, 540
  -- eb9eb9beb9b2617674e65b65fa272564. 538 to 541.
  -- 00105 (D-04, 2026-12-20): +2. auth_record_reauth_failure (definer, EXECUTE for acube_auth: a wrong
  -- re-authentication counts toward the lockout and a lock revokes the sessions; test 127) and app_session_fresh
  -- (definer, EXECUTE for acube_app: whether the bound session began within N minutes). app_confirm_totp_enrolment
  -- is replaced (same signature). 541 to 543.
  -- 00106 (D-36b, 2026-12-20): +4 -1. google_domains_valid (invoker, EXECUTE for acube_app: the check on the allowed Google domains),
  -- google_domain_ok and google_email_listed (definer, owner only: the domain and hosted-domain checks), and
  -- find_google_account (definer, EXECUTE for acube_auth), which replaces find_external_identity. app_link_google
  -- and auth_accept_invitation_google take the hosted domain; auth_inspect_invitation and
  -- auth_invitation_google_context are replaced (same signature). 543 to 546.
  -- 00107 (Z-04, 2026-12-20): +3 -1. rate_limit_refund and auth_rehash_password (definer, EXECUTE for
  -- acube_auth), password_rehashing (definer, owner only: tells the password triggers a rehash is under way);
  -- rate_limit_peek dropped. bind_job takes the job id; epoch_on_password and revoke_on_password_change are
  -- replaced (same signature). 546 to 548.
  -- 00108 (Z-05, D-03, 2026-12-20): +3. admin_revoke_user_devices (definer, EXECUTE for acube_app: another user's
  -- trusted devices, with the restricted-actor bar, KL-19), recovery_email_ok and end_recovered_access (definer,
  -- owner only: a recovery address's shape; ending a recovered user's sessions and devices). execute_account_action
  -- and add_recovery_restriction take one more argument (the change; the address set), same count;
  -- account_action_code, start_account_action, admin_request_account_action, admin_approve_account_action,
  -- clearance_email_ok, record_refusal, guard_recovery_restriction and mailer_claim_next are replaced (same
  -- signature). 548 to 551.
  -- 00109 (Z-06, D-06, 2026-12-20): +4. list_user_status_changes (definer, EXECUTE for acube_app: the status
  -- history with notes, users.manage covering the person), status_change_ok, status_change_clean and
  -- record_status_change (definer, owner only). admin_set_user_status takes the reason and the note (the
  -- two-argument form is dropped, same count); execute_account_action and admin_request_account_action are
  -- replaced (same signature). 551 to 555.
  -- 00110 (Z-07, D-05, 2026-12-20): +4. admin_invite_employee and current_user_may_invite_employee (definer,
  -- EXECUTE for acube_app: an employee's first invitation from a branch; whether the caller may send it),
  -- employee_invitation_branch and holds_only_basic_employee_role (definer, owner only). admin_issue_invitation
  -- is replaced (same signature). 555 to 559.
  -- 00111 (Z-08, D-07, 2026-12-20): +2. second_admin_platform_log (trigger, owner only: every
  -- second-admin step in the platform log) and second_admin_expiry_purge (definer, EXECUTE for
  -- acube_worker only: KL-16). list_role_change_requests is dropped and re-created with holders_now;
  -- nine functions are replaced with the same signatures. 559 to 561.
  -- 00112 (Z-09a, D-08): the export job. start_export and get_export (EXECUTE for acube_app);
  -- export_job_begin, export_audit_rows, export_job_finish, export_job_fail and export_expiry_purge
  -- (acube_worker only); export_close_stale and export_bound (internal, no runtime grant).
  -- bound_user_reads_file is replaced with the same signature (the export branch). 561 to 570.
  -- 00113 (Z-09b, D-08): +1. record_export (definer, EXECUTE for acube_app: an export made in its
  -- request, under the export permission and limits). 570 to 571.
  -- 00114 (Z-09b2, D-08): record_export is dropped and re-created with the content type (same
  -- count): the payroll files are text, CSV or PDF.
  -- 00117 (Z-09c, D-08): the security alerts, +13. auth_record_denial, auth_record_unknown_sign_in
  -- and auth_record_binding_refusal (acube_auth only); platform_record_unknown_sign_in
  -- (acube_platform only); notify_in, alert_parameter, record_signal, alert_admins, alert_platform
  -- and record_unknown_sign_in (internal, no runtime grant); the triggers tenant_lock_started,
  -- platform_lock_started and export_started_alert (owner only). notify keeps its signature (it
  -- wraps notify_in); platform_security_posture is dropped and re-created with the alert counts.
  -- 571 to 584.
  -- 00118 (Z-10, D-09): +1. mail_always_sent (internal, no runtime grant: the owner's security
  -- notices the mailer sends whatever the status). mailer_claim_next and
  -- notification_delivery_summary are replaced with the same signatures. 584 to 585.
  -- 00121 (Z-13, KL-68): +1. bound_user_requires_two_step (definer, acube_app: whether the
  -- signed-in user's roles require two-step, for the session's prompt). 598 to 599.
  -- 00122 (Z-20, D-10): +4. statutory_rule_sha (invoker, pure: a rule's fingerprint),
  -- company_statutory_rules, add_statutory_rule_version and confirm_statutory_rule (definer,
  -- acube_app); and for the file formats (KL-153) statutory_format_confirmations and
  -- confirm_statutory_format (definer, acube_app). 599 to 605.
  -- 00128 (Z-21f): +1. tax_proof_declared(uuid, integer, text, text) (invoker, acube_app: the
  -- declared amount of a proof's section and item); the three-argument form wraps it. 606 to 607.
  -- 00130 (Z-22a): +2. app_set_employee_employment (definer, acube_app: the employment type with the
  -- record-edit checks) and gratuity_days_worked (definer, acube_app: days worked before an exit). 607 to 609.
  -- 00131 (Z-22b): +1. gratuity_peak_headcount (definer, acube_app: the most people employed on a day of
  -- the last 12 months, to payroll settings). 609 to 610.
  -- 00132 (Z-22c): +2. check_nomination_shares (definer, trigger, no runtime grant: each purpose's
  -- shares add up to 100) and gratuity_nominees (definer, acube_app: a person's gratuity nominees for
  -- the settlement on a death). 610 to 612.
  -- 00134 (Z-23b): +2. payroll_leave_adjustment_row and payroll_leave_adjustments_unchanged (invoker,
  -- triggers on the late unpaid leave adjustments). 612 to 614. 00137 (Z-23f) replaces the first.
  -- 00138 (Z-24): +1. payroll_esi_disabled (definer, acube_app: whether an employee is a person with
  -- a disability for the ESI ceiling, to whoever records salaries). 614 to 615.
  -- 00140 (Z-25d): +1. loan_perquisite_terms_write (definer trigger, not granted: the writer is the
  -- bound user, nobody sets their own loan's terms). 615 to 616.
  -- 00141 (Z-26a): +1. reimbursement_claim_rate (definer trigger, not granted: a claim takes its
  -- type's rate, each excess reason only at its own step). 616 to 617.
  -- 00144 (Z-53): +2. idempotency_mark_committed (invoker, acube_app: the handler's own write
  -- transaction marks its reserved key committed) and enqueue_job (definer, acube_app: the API's only
  -- way to queue a job, KL-39); 00144 also replaces idempotency begin and release. 617 to 619.
  -- 00145 (Z-42): +10. erasable_document_types (invoker), personal_document_types(uuid), company_retention_terms,
  -- retention_terms_sha, company_retention_status, retention_terms_writer, retention_terms_changed, set_retention_terms,
  -- set_erasure_document_types and confirm_retention_terms (definers; six granted to acube_app: the terms, their
  -- status, the setters and the adviser's confirm); it also replaces retention_purge, erasure_counts and
  -- erase_personal_data to read the company's document list. 619 to 629.
  -- 00146 (Z-45): +1, queue_notification_email (definer, no grant: the email rules for one notification,
  -- shared by notify_in and the reminder jobs, which it also replaces). 629 to 630.
  -- 00147 (Z-45b): +2, audience_in (definer, no grant) and announcements_due_run (definer, the worker's);
  -- notification_audience now calls audience_in. 630 to 632.
  -- 00148 (Z-42b): +1, erasure_former_employees_search (definer, acube_app: HR's search of former
  -- employees beyond the latest 1,000). 632 to 633.
  -- 00149 (Z-27a): +1, settlement_due_warnings_run (definer, the worker's: the settlement due and
  -- overdue warnings). 633 to 634.
  -- 00150 (Z-27b): +2, leave_accrued_to (definer, internal: the allowance accrued to a day) and
  -- settlement_leave_carried (definer, acube_app: the days carried into a settlement's year). 634 to 636.
  -- 00151 (Z-27e): +2, legal_details_images_guard (the letterhead images' trigger) and letterhead_image_key
  -- (definer, acube_app: the key of the company's logo or signature for a letter); bound_user_reads_file replaced. 636 to 638.
  -- 00152 (Z-27d): +1, payroll_run_esi_exits (definer, acube_app: the leavers an approved run's ESI file reports). 638 to 639.
  -- 00153 (Z-27c): +1, persons_employed_max (definer, acube_app: the most persons on the rolls on a day, for the bonus's coverage). 639 to 640.
  -- 00154 (Z-27f): +5, employee_access_ended and former_access_open (definer, internal: AUTH-013's test and an open former-employee access), bound_session_former (definer, acube_app, volatile: the bound session is a former employee's), admin_grant_former_access and admin_end_former_access (definer, acube_app: HR gives and ends the access). 640 to 645.
  -- 00155 (Z-27g): +3, payroll_leave_encashment_row (definer trigger: checks a paid closing line it may read), payroll_leave_encashments_unpaid (invoker trigger: approval refuses days another run paid), leave_encashments_due (definer, acube_app: the closing lines' encashed days no run has paid). 645 to 648.
  -- 00156 (Z-26d): +1, reimbursement_claim_file_removal (definer trigger: only the claimant removes a bill, before anyone acts, keeping one). 648 to 649.
  -- 00157 (Z-26e): +1, billable_expense_claims (definer, acube_app: project-linked claims for all-branch billing viewers). 649 to 650.
  -- 00158 (Z-26f): +2, open_claims (definer, acube_app: a person's claims waiting for a decision, to them and payroll), settlement_claims_decided (definer trigger: a settlement is approved once the leaver's claims are decided). 650 to 652.
  -- 00177 (Z-32e): +2, attendance_flag_kind_guard (definer trigger: a dismissed flag raised again as the other kind, audited)
  -- and attendance_flag_reviews_run (definer, acube_worker: the monthly flag review reminder). 665 to 667.
  -- 00180 (Z-32g2): +2, overtime_eligibility_stamp (invoker trigger: stamps who marked and ended an overtime eligibility)
  -- and overtime_approval_period_guard (definer trigger: an overtime approval is final once the month's payroll is approved). 667 to 669.
  -- 00182 (Z-32h): +1, employee_roster_guard (definer trigger: a roster's weeks, active shifts, and night safeguards and consent). 669 to 670.
  -- 00183 (Z-33a): +2, branch_geofence_stamp (invoker trigger: stamps who changed a branch geofence) and my_geofence (definer: the caller's own branch geofence today). 670 to 672.
  -- 00184 (Z-33b): +2, attendance_device_guard (invoker trigger: stamps a device, a retired one stays retired) and device_push (definer, auth pool only: a device's push as punches). 672 to 674.
  -- 00185 (Z-34a): +4, timesheet_week_send_back (definer, internal: a week back to draft, its request cancelled), withdraw_timesheet_week,
  -- query_timesheet_entry and project_timesheet_entries (definer, acube_app: withdraw, a project manager's query, a project's hours). 674 to 678.
  -- 00189 (Z-35a): +1, settle_tentative_holiday (definer, acube_app: HR confirms or moves a tentative holiday of a published calendar, recounting leave). 678 to 679.
  -- 00190 (Z-35b): +1, holiday_date_once (definer trigger: a calendar's date is a holiday or an optional holiday, never both). 679 to 680.
  -- 00191 (Z-36): +3, project_income (definer, acube_app: approved and submitted hours times the rate in force, for all-branch billing viewers),
  -- close_rates_when_unbillable and end_assignments_on_exit (definer triggers: D-26 (4) and (3)). 680 to 683.
  -- 00192 (Z-37a): +2, asset_branch (definer, acube_app: an asset's branch for the custody policies) and asset_returns_due_run (definer, acube_worker:
  --   tells a holder once when a device is due back). 683 to 685.
  -- 00193 (Z-37b): +5, licence_branch and licence_warning_days (definers, acube_app: a licence's branch for the seat policies; the warning days for branch IT), guard_licence_seat and
  --   guard_licence_seats (definer triggers: the seat count under the licence's lock) and licence_expiry_run (definer, acube_worker). 685 to 690.
  -- 00195 (Z-37d): +1, asset_tags_taken (definer, acube_app: the company's taken tags for the import's dry run). 690 to 691.
  -- 00196 (Z-37e): +1, guard_accessory_part_return (definer trigger: a part return under the item's and issue's locks); 691 to 692.
  -- 00197 (Z-38a): +3, policy_audience (internal), policy_reminder_run (acube_worker) and team_policy_status (acube_app); 692 to 695.
  -- 00198 (Z-38b): +5, policy_version_audience_guard (definer trigger), bound_user_in_policy_audience, policy_audience_names and policy_audience_options (definers, acube_app) and policy_version_in_force (invoker, row security applies); 695 to 700.
  -- 00199 (Z-39a): +2, appraisal_manager (internal) and appraisal_daily_run (acube_worker), definers; 700 to 702.
  -- 00200 (Z-39b): +2, appraisal_reminder_run (acube_worker) and appraisal_nudge_stamp (trigger), definers; 702 to 704.
  -- 00201 (Z-39c): +1, appraisal_self_review_draft_guard (trigger), a definer; 704 to 705.
  -- 00202 (Z-40a): +2, report_voluntary_leavers and report_leave_days_inside (acube_app), definers; 705 to 707.
  -- 00203 (Z-40b1): +1, report_leave_days (acube_app), a definer; 707 to 708.
  -- 00206 (Z-40c2): +3, bound_user_managed_projects, report_project_people and report_project_hours (acube_app), definers; 708 to 711.
  -- 00208 (Z-40e1): +2, saved_report_period (no grant to acube_app), invoker, and report_attachments_on (acube_app), definer; 711 to 713.
  -- 00209 (Z-41a): +3, employee_code_number (no grant), invoker, employee_id_state and set_employee_id_prefix (acube_app), definers; 713 to 716.
  -- 00210 (Z-41b): +1, employee_grade_band (acube_app), definer; 716 to 717.
  -- 00211 (Z-41c1): +4, certification_guard and skill_guard (triggers, no grant), endorse_skill and verify_certification (acube_app), definers; 717 to 721.
  -- 00212 (Z-41c2): +2, add_employee_record_settings (trigger, no grant) and certification_expiry_run (acube_worker), definers; 721 to 723.
  -- 00213 (Z-41d): +3, travel_document_guard (trigger, no grant), verify_passport (acube_app) and travel_expiry_run (acube_worker), definers; 723 to 726.
  -- 00214 (Z-41d2): erase_personal_data and erasure_counts replaced; no new function.
  -- 00215 (Z-41e): +1, employee_change_request_no_delete (invoker trigger, no grant); 726 to 727.
  -- 00216 (Z-51b): +2, app_set_branch_head and branch_card_summary (acube_app), definers; 727 to 729.
  -- 00217 (Z-43a): +2, app_import_employee and employee_codes_taken (acube_app), definers; 729 to 731.
  -- 00222 (Z-44a): +1, rate_ticket (acube_app), definer; 731 to 732.
  -- 00223 (Z-44b): +2, helpdesk_ticket_file_guard and helpdesk_ticket_file_purged (trigger definers, no grant); 732 to 734.
  -- 00224 (Z-50a): +5, tenant_plan (no grant), current_tenant_plan (acube_app), platform_tenant_limits and
  --   platform_set_tenant_limits (acube_platform), employees_seat_guard (trigger, no grant), definers; 734 to 739.
  -- 00225 (Z-50b): +2, current_tenant_read_only (acube_app) and employee_seat_activation_guard (trigger, no grant), definers; 739 to 741.
  -- 00226 (Z-52a): +6, policy_setting_row_part and policy_setting_write_row (no grant), policy_setting_capture,
  --   schedule_policy_setting_change and cancel_policy_setting_change (acube_app), apply_policy_setting_changes
  --   (acube_worker), definers; 741 to 747.
  -- 00231 to 00234 (Z-92a, b, e): functions replaced with the same signatures; no new function.
  -- 00235 (Z-92f): +1, add_legal_texts (trigger, no grant), definer; 747 to 748.
  -- 00236 (Z-92c): +1, leave_encashment_request_guard (trigger, no grant), invoker; leave_encashments_due
  --   dropped and created with a request column (same grants); 748 to 749.
  -- 00237 (Z-92a2, D-40): +4 definers, claim_report_delivery and report_delivery_link_only (acube_worker),
  --   bind_report_delivery and queue_report_file (acube_app); bind_session, list_live_sessions and
  --   report_schedules_run replaced with the same signatures; 749 to 753.
  -- 00238 (HR-016, IMP-383): +2 trigger functions, qualification_guard and previous_employment_guard
  --   (no grant); 753 to 755.
  -- 00239 (LVE-006, IMP-384): +1 definer, team_away (acube_app); 755 to 756.
  -- 00242 (KL-116, IMP-389): +1 definer, admin_second_admin_status (acube_app); 756 to 757.
  -- 00243 (IMP-391): +1 definer, admin_company_suspension_status (acube_app); 757 to 758.
  -- 00244 (D-52, IMP-393): +9: admin_ip_allowlist, admin_set_ip_allowlist, admin_decide_ip_allowlist_request,
  --   admin_cancel_ip_allowlist_request (acube_app) and auth_ip_allowed (acube_auth), definers;
  --   ip_allowlist_admin, add_ip_allowlist and ip_allowlist_session_guard (no grant), definers;
  --   ip_allowlist_covers, invoker; auth_record_unauthenticated_event replaced with the same signature; 758 to 767.
  -- 00245 (IMP-394): +1 definer, platform_disable_ip_allowlist (acube_platform); 767 to 768.
  -- 00246 (NFR-004, IMP-387): +3 definers, report_timesheet_lines, never_joined_employees and
  --   bound_user_covered_branches (acube_app); 768 to 771.
  -- (00242 to 00245 were added here 2026-12-24, with 00246: the units did not run this test.)
  -- 00247 (IMP-387): bound_user_covered_employees replaced with the same signature and grants; no change.
  -- 00248 (D-61 (c)): +2 definers, app_set_employee_work_percent and employee_work_percents (acube_app); 771 to 773.
  -- 00249 (D-61 (d)): +1 invoker, staffing_request_guard (trigger, no grant); 773 to 774.
  -- 00250 (D-66, D-67): +2 owner-only definers, policy_chapter_guard and policy_version_has_content
  -- (triggers, no grant); policy_version_guard replaced with the same signature and grants; 774 to 776.
  -- 00251 (UX-D-003, UX-D-005): +1 definer, payslip_own_identifiers (acube_app); 776 to 777.
  -- 00252 (performance follow-up 3): +1 invoker, tax_submission_declared (acube_app); 777 to 778.
  -- 00253 (review of 2026-12-25): +1 definer, payslip_own_hold_released (acube_app); payslip_own_identifiers
  -- replaced with the same signature and grants; 778 to 779.
  -- 00254 (UX-B-039): +1 definer, audit_summary_today (acube_app); 779 to 780.
  -- 00259 (D-77, UX-B-034): +1 definer, users_last_sign_in (acube_app); 780 to 781 (the full suite passed at 780 before it).
  -- 00261 (review of D-77): +1 definer, attendance_today_parts (acube_app); users_last_sign_in replaced with
  -- the same signature, settings and grants; 781 to 782.
  -- 00266 (UX-A-033, D-78 (8)): +1 definer, report_unavailable_employees (acube_app); 782 to 783.
  -- 00267 (UX-E-119, D-78 (9), D-80 (12)): +1 invoker, asset_request_close_and_loaner (a trigger, no grant), and
  -- +2 definer, asset_request_slas and asset_request_due (acube_app); 783 to 786.
  -- 00269 (UX-E-409, D-80 (14)): +1 invoker, appraisal_self_score (a trigger, no grant); 786 to 787.
  -- 00275 (UX-B-013): +1 definer, bound_user_is_recipient (acube_app), and +1 definer trigger, fulfil_document_request; to 797.
  -- 00277 (UX-D-023, D-80 (11)): +5 definer: number_payroll_run and guard_locked_attendance (triggers, no
  -- grant), attendance_locked, unlock_attendance and relock_attendance (acube_app); 797 to 802.
  -- 00282 (UX-D-021, D-78 (4)): +2 definer, employee_vpf_write (a trigger, no grant) and my_pf_option
  -- (acube_app); payroll_input_marks replaced with the same signature, settings and grants; to 807.
  -- 00283 (UX-E-110, D-78 (5)): +2 definers, exit_asset_recovery_guard (a trigger, no grant) and exit_assets_held
  -- (acube_app); payroll_input_marks replaced again, the same signature, settings and grants; to 809.
  -- 00284 (UX-D-027, D-79): +2 definers, add_payslip_settings (a trigger, no grant) and payslip_template (acube_app); to 811.
  -- 00285 (UX-A-034, D-82): +2 definers granted to acube_app, attendance_on_duty_days and attendance_today_on_duty; to 813.
  -- 00290 (D-85, D-86): +1 definer, load_common_data (owner only), and +1 invoker, tenant_demo_fixed (a trigger,
  -- no grant); platform_create_tenant replaced by one with p_demo boolean, still granted to acube_platform only; to 815.
  -- 00291 (D-86): +10 definers for the demo data load: platform_start_demo_data, platform_demo_data and six demo_data_*
  -- (acube_platform), demo_data_run and demo_data_clear_sign_in (internal, no grant); to 825.
  '825 f53de0e0344d89ddaf3216e9bd6f60ef', 'app function catalogue fingerprint');
-- P12 for every definer function, statically: no definer function names a public or app
-- relation without its schema, so a pg_temp object can never shadow one of its references.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(DISTINCT p.proname || ':' || c.relname, ', ')
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'app' AND p.prosecdef
     CROSS JOIN pg_class c JOIN pg_namespace cn ON cn.oid = c.relnamespace AND cn.nspname IN ('public', 'app')
    WHERE c.relkind IN ('r', 'v', 'p', 'S') AND p.prosrc ~* ('\m(from|join|update|into|table)\s+' || c.relname || '\M')),
  NULL::text, 'definer functions with unqualified relation references');
-- Runtime roles: no ownership, membership, CREATE or TEMPORARY.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(r || ':' || o, ', ') FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r,
     LATERAL (SELECT 'database TEMPORARY' AS o WHERE has_database_privilege(r, current_database(), 'TEMPORARY')
              UNION ALL SELECT 'CREATE on ' || s FROM unnest(ARRAY['public', 'app', 'ext', 'river']) s WHERE has_schema_privilege(r, s, 'CREATE')
              UNION ALL SELECT 'USAGE on ext' WHERE has_schema_privilege(r, 'ext', 'USAGE')
              UNION ALL SELECT 'owns ' || c.relname FROM pg_class c WHERE pg_get_userbyid(c.relowner) = r
              UNION ALL SELECT 'owns function ' || p.proname FROM pg_proc p WHERE pg_get_userbyid(p.proowner) = r) x),
  NULL::text, 'runtime roles with ownership, CREATE, TEMPORARY or ext access');
-- A new function and a new table get no privileges.
BEGIN;
SET LOCAL ROLE acube_owner;
CREATE FUNCTION app.zz_new_function() RETURNS int LANGUAGE sql AS 'SELECT 1';
CREATE TABLE public.zz_new_table (id int);
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',') FROM unnest(ARRAY['public', 'acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r
  WHERE has_function_privilege(r, 'app.zz_new_function()', 'EXECUTE')), NULL::text, 'roles that can execute a new function');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',') FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform', 'acube_worker', 'acube_mailer']) r
  WHERE has_table_privilege(r, 'public.zz_new_table', 'SELECT, INSERT, UPDATE, DELETE')), NULL::text, 'roles with privileges on a new table');
ROLLBACK;
-- Section 8: table privileges.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(c.relname, ', ' ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'app') AND c.relkind = 'r'
      AND (has_table_privilege('acube_platform', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
           OR has_any_column_privilege('acube_platform', c.oid, 'SELECT, INSERT, UPDATE'))),
  NULL::text, 'tables acube_platform can access');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(c.relname, ', ' ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'app') AND c.relkind = 'r' AND c.relname <> 'oidc_sign_in_flows'
      AND (has_table_privilege('acube_auth', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
           OR has_any_column_privilege('acube_auth', c.oid, 'SELECT, INSERT, UPDATE'))),
  NULL::text, 'tables acube_auth can access');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(t, ', ' ORDER BY t) FROM unnest(ARRAY['password_credentials', 'password_reset_tokens', 'two_step_challenges', 'oidc_sign_in_flows',
     'platform_users', 'platform_sessions', 'platform_audit_events', 'platform_recovery_codes',
     'app.tenant_bindings', 'app.assertion_keys', 'app.consumed_assertions', 'app.security_parameters',
     'app.permission_codes', 'app.auth_email_outbox', 'app.mailer_keys']) t
    WHERE has_any_column_privilege('acube_app', t, 'SELECT, INSERT, UPDATE') OR has_table_privilege('acube_app', t, 'DELETE')),
  NULL::text, 'section 8 "none" tables acube_app can access');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(t || '.' || c, ', ') FROM (VALUES ('sessions', 'token_hash'), ('trusted_devices', 'token_hash'), ('mfa_totp_factors', 'secret_ciphertext'),
     ('mfa_recovery_codes', 'code_hash'), ('invitations', 'token_hash')) v(t, c) WHERE has_column_privilege('acube_app', t, c, 'SELECT')),
  NULL::text, 'secret columns acube_app can read');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(t, ', ' ORDER BY t) FROM unnest(ARRAY['sessions', 'trusted_devices', 'external_identities', 'mfa_totp_factors', 'mfa_recovery_codes',
     'invitations', 'users', 'roles', 'role_permissions', 'user_roles', 'user_role_branches', 'tenants']) t
    WHERE has_table_privilege('acube_app', t, 'INSERT, DELETE, TRUNCATE') OR has_any_column_privilege('acube_app', t, 'INSERT')),
  NULL::text, 'identity tables acube_app can insert into or delete from');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(a.attname, ',' ORDER BY a.attname) FROM pg_attribute a WHERE a.attrelid = 'users'::regclass AND a.attnum > 0 AND NOT a.attisdropped
     AND has_column_privilege('acube_app', 'users', a.attname, 'UPDATE')), 'display_name', 'users columns acube_app can update');
-- G1R-F1 (owner decision, 2026-12-07): no employee column is directly updatable; edits go
-- through app.app_update_employee (db/tests/14).
SELECT pg_temp.assert_true(NOT has_any_column_privilege('acube_app', 'employees', 'UPDATE'), 'employees update columns');
SELECT pg_temp.assert_true(has_table_privilege('acube_app', 'audit_events', 'SELECT, INSERT') AND NOT has_table_privilege('acube_app', 'audit_events', 'UPDATE, DELETE'), 'audit_events privileges');
-- The tenant policies use only the authoritative context, never the app.tenant_id setting.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(tablename || '.' || policyname, ', ') FROM pg_policies
    WHERE coalesce(qual, '') || coalesce(with_check, '') LIKE '%tenant_id%' AND coalesce(qual, '') || coalesce(with_check, '') LIKE '%current_setting%'),
  NULL::text, 'policies reading a setting');
SELECT pg_temp.assert_eq(
  (SELECT string_agg(DISTINCT tablename || ':' || array_to_string(roles, '+'), ', ') FROM pg_policies WHERE roles <> '{acube_app}'),
  NULL::text, 'policies for roles other than acube_app');
SELECT pg_temp.assert_true(position('current_setting' IN pg_get_functiondef('app.current_tenant_id()'::regprocedure)) = 0, 'current_tenant_id reads a setting');

-- The permission catalogue (11.3, 11.7): 35 tenant and 3 platform codes, 8 sensitive (00024 added
-- leave.view and leave.manage, 00025 attendance.view and attendance.manage, 00026 timesheets.view,
-- 00027 assets.view and assets.manage, 00028 reports.view). 00029 (IMP-078) adds three sensitive
-- payroll codes and 00030 (IMP-079) three more: 41 tenant, 14 sensitive. 00051 (IMP-115) adds
-- announcements.manage, not sensitive: 42 tenant. 00052 (IMP-121) adds onboarding.manage (sensitive:
-- it creates employee records and reads offered pay), onboarding.it and onboarding.view: 45 tenant, 15 sensitive.
-- 00053 (IMP-117) adds the four help desk queue codes, HR's and Payroll's sensitive (their tickets are
-- confidential): 49 tenant, 17 sensitive. 00055 (IMP-124) adds exits.manage (sensitive: it reads resignation
-- reasons and exit interviews and ends employment), exits.clear.it and exits.clear.finance: 52 tenant, 18 sensitive. 00084 (IMP-176) adds policies.manage,
-- not sensitive (policy documents are company-wide, not personal): 53 tenant. 00088 (IMP-182) adds appraisals.manage,
-- sensitive (it reads confidential appraisals and ratings): 54 tenant, 19 sensitive. 00089 (IMP-185) adds
-- employees.erasure.manage, sensitive (it erases a former employee's personal data): 55 tenant, 20 sensitive.
-- 00108 (Z-05, D-03) adds users.recovery.manage, sensitive (it changes another user's sign-in): 56 tenant, 21 sensitive.
-- 00113 (Z-09b, D-08) adds reports.export, not sensitive (the reports are aggregates): 57 tenant.
-- 00114 (Z-09b2, D-08) adds payroll.bank_advice.export and payroll.filings.export, both sensitive
-- (account numbers; statutory numbers and pay): 59 tenant, 23 sensitive.
-- 00122 (Z-20, D-10) adds payroll.statutory.confirm, sensitive (the payroll adviser confirms and locks the
-- statutory rules): 61 tenant, 28 sensitive.
-- 00145 (Z-42, D-19) adds privacy.retention.confirm, sensitive (the legal adviser confirms and locks the
-- retention terms): 62 tenant, 29 sensitive.
-- 00176 (Z-32d, D-08) adds attendance.export, not sensitive (as attendance.view): 63 tenant.
-- 00186 (Z-34b, D-23 (4)) adds timesheets.settings.manage and 00187 (Z-34c, D-23 (5)) timesheets.export, neither sensitive: 65 tenant.
-- 00258 (D-75, D-08) adds the seven list export codes; payroll.declarations.export, payroll.loans.export and
-- payroll.reimbursements.export are sensitive (pay and tax data), the other four not: 72 tenant, 32 sensitive.
-- 00263 (UX-E-414, D-81) adds helpdesk.reports.handle, not sensitive (report requests): 73 tenant.
-- 00268 (UX-E-407, D-78 (7)) adds appraisals.export, sensitive (ratings are confidential): 74 tenant, 33 sensitive.
-- 00272 (UX-B-026, D-80 (5)) adds recruitment.manage, not sensitive (job openings only): 75 tenant.
SELECT pg_temp.assert_eq((SELECT count(*) FILTER (WHERE scope = 'tenant') || ' ' || count(*) FILTER (WHERE scope = 'platform') || ' ' || count(*) FILTER (WHERE sensitive)
  FROM app.permission_codes), '75 3 33', 'permission catalogue counts');
SELECT pg_temp.assert_fails($$INSERT INTO app.permission_codes (code, scope, delegation_policy) VALUES ('x.y', 'tenant', 'admin_assignable')$$, '23502', 'a code without sensitive');
SELECT pg_temp.assert_fails($$INSERT INTO app.permission_codes VALUES ('x.y', 'tenant', 'not_assignable', false)$$, '23514', 'not_assignable tenant code');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',') FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_platform']) r
  WHERE has_table_privilege(r, 'app.auth_email_outbox', 'SELECT, INSERT, UPDATE, DELETE')), NULL::text, 'roles with access to the mailer outbox');

-- P12: temporary tables cannot shadow what definer functions read, even if a runtime
-- role were wrongly given TEMPORARY.
SELECT format('GRANT TEMPORARY ON DATABASE %I TO acube_app', current_database()) \gexec
BEGIN; SET LOCAL ROLE acube_app;
CREATE TEMP TABLE sessions (id uuid, tenant_id uuid, user_id uuid, token_hash bytea, idle_expires_at timestamptz,
                            absolute_expires_at timestamptz, keep_signed_in boolean, mfa_verified_at timestamptz, revoked_at timestamptz);
CREATE TEMP TABLE tenant_bindings (backend_pid int, postmaster_start timestamptz, xact_id xid8, tenant_id uuid, user_id uuid, session_id uuid, bound_at timestamptz);
CREATE TEMP TABLE users (id uuid, tenant_id uuid, status text);
CREATE TEMP TABLE tenants (id uuid, status text);
INSERT INTO pg_temp.sessions VALUES (gen_random_uuid(), '00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b1',
  sha256(convert_to(repeat('d', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', false, now(), NULL);
INSERT INTO pg_temp.tenant_bindings VALUES (pg_backend_pid(), pg_postmaster_start_time(), pg_current_xact_id(), '00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b1', gen_random_uuid(), now());
GRANT SELECT ON pg_temp.sessions, pg_temp.tenant_bindings, pg_temp.users, pg_temp.tenants TO acube_owner;
SELECT pg_temp.assert_eq(app.current_tenant_id(), NULL::uuid, 'temporary binding table shadows the context');
SELECT pg_temp.assert_eq((SELECT count(*) FROM employees), 0::bigint, 'temporary binding table exposes data');
ROLLBACK;
BEGIN; SET LOCAL ROLE acube_app;
CREATE TEMP TABLE sessions (id uuid, tenant_id uuid, user_id uuid, token_hash bytea, idle_expires_at timestamptz,
                            absolute_expires_at timestamptz, keep_signed_in boolean, mfa_verified_at timestamptz, revoked_at timestamptz);
INSERT INTO pg_temp.sessions VALUES (gen_random_uuid(), '00000000-0000-7000-8000-00000000000b', '00000000-0000-7000-8000-0000000000b1',
  sha256(convert_to(repeat('d', 64), 'UTF8')), now() + interval '1 hour', now() + interval '2 hours', false, now(), NULL);
GRANT SELECT ON pg_temp.sessions TO acube_owner;
COMMIT;
BEGIN; SET LOCAL ROLE acube_app;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.bind_session(repeat('d', 64))), 0::bigint, 'temporary sessions table forges a binding');
ROLLBACK;
SELECT format('REVOKE TEMPORARY ON DATABASE %I FROM acube_app', current_database()) \gexec
