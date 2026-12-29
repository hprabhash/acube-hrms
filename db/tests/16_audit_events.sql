-- Gate 1 final correction (owner decision 5, 2026-12-07): exact audit event names.
-- Names written by database functions are reserved (app.database_audit_actions).
-- acube_app may write only the names in app.application_audit_actions: the contract's
-- x-acube-audit tenant names that no database function writes, exactly as spelled there
-- (db/scripts/check-audit-actions.mjs compares both lists with the contract). Database
-- writers use the contract names: user.sessions_revoked, auth.totp_enabled,
-- auth.identity_linked, auth.password_reset_completed, and on the platform log
-- platform.sign_in_succeeded, platform.signed_out, platform.totp_enabled and
-- platform.two_step_succeeded. Actor and database-set metadata stay protected (G1-6).
-- Fixtures are committed by db/scripts/test.sh.
\set A '''00000000-0000-7000-8000-00000000000a'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''

SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action COLLATE "C") FROM app.database_audit_actions),
  -- 00177 (Z-32e): attendance_flag.reraised.
  -- 00274 (UX-B-019, D-79): employee.about_updated.
  'account_action.approved,account_action.cancelled,account_action.invalidated,account_action.rejected,account_action.requested,attendance.device_punches_received,attendance.relocked,attendance.unlocked,attendance_flag.reopened,attendance_flag.reraised,'
  'auth.identity_linked,auth.identity_unlinked,auth.invitation_accepted,auth.oidc_sign_in_failed,auth.password_changed,auth.password_rehashed,auth.password_reset_completed,'
  -- 00055 (IMP-124, AUTH-013): auth.session_ended_exited and auth.sign_in_refused_exited.
  -- 00244 (D-52, IMP-393): auth.sign_in_network_refused and organization.ip_allowlist_*; 00245 (IMP-394) the platform's switch-off.
  'auth.password_reset_requested,auth.reauth_failed,auth.reauth_locked,auth.recovery_code_used,auth.recovery_codes_regenerated,auth.session_ended_exited,auth.sign_in_failed,auth.sign_in_network_refused,auth.sign_in_refused_exited,auth.totp_enabled,'
  'auth.totp_removed,auth.two_step_failed,branch.created,branch.updated,clearance.cancelled,clearance.completed,clearance.email_requested,clearance.expired,clearance.invalidated,clearance.started,clearance.superseded,company_suspension.actioned,company_suspension.cancelled,company_suspension.dismissed,company_suspension.requested,email.test_requested,employee.aadhaar_purged,employee.about_updated,employee.contact_updated,employee.created,'
  -- 00009 D2 (r5 D.2, D.3 #22): user.role_revoked, user.disabled and user.enabled moved here;
  -- user.action_refused is database-only.
  -- 00009 D3: user.role_granted moved here; role_grant.* are database-only. D4: role_change.*. D5: user.invitation_revoked, user.invited.
  -- D6b: first_admin.invitation_reissued (r5 D.3 #30). D6c: second_admin.* (r5 D.3 #24-#29).
  -- D7b: account_action.* and user.recovery_restricted (r5 D.3 #11-#15, #21).
  -- D7e: clearance.started, .invalidated, .expired, .cancelled (r5 D.3 #31, #34-#36).
  -- 00111 (Z-08, D-07 (10)): clearance.superseded, a clearance attempt replaced by a newer one.
  -- D7f: clearance.email_requested, clearance.completed, user.email_changed (r5 D.3 #16, #32, #33).
  -- D8b: company_suspension.requested, .cancelled, .actioned, .dismissed (r5 D.3 #37-#40).
  -- D9a: user.protection_cleared, user.trusted_devices_revoked (r5 D.3 #19, #20).
  -- 00070 (IMP-150): notification.template_tested.
  -- 00071 (IMP-152): policy_setting.locked, policy_setting.unlocked.
  -- 00226 (Z-52a): policy_setting.change_applied, change_blocked, change_cancelled and change_scheduled.
  -- 00082 (IMP-172): email.test_requested.
  -- 00086 (IMP-180): report.schedule_sent (the scheduled report job).
  -- 00089 (IMP-185): employee.personal_data_erased (an approved erasure) and retention.purged (the retention job).
  'employee.personal_data_erased,employee.position_changed,'
  'employee.updated,'
  -- 00154 (Z-27f, D-14 (3)): exit.former_access_ended and exit.former_access_granted (added in Z-27g2's checkpoint; missed in Z-27f).
  'exit.former_access_ended,exit.former_access_granted,'
  -- 00170 (Z-30c, IMP-298): leave.recounted, written by app.recount_leave.
  -- 00189 (Z-35a, D-25 (3)): holiday.confirmed and holiday.moved, written by app.settle_tentative_holiday.
  -- 00191 (Z-36, D-26 (3), (4)): project.assignment_ended_on_exit and project.billing_rates_closed, written by the triggers.
  'first_admin.invitation_reissued,holiday.confirmed,holiday.moved,leave.recounted,notification.template_tested,organization.ip_allowlist_approved,organization.ip_allowlist_cancelled,organization.ip_allowlist_disabled_by_platform,organization.ip_allowlist_rejected,organization.ip_allowlist_requested,organization.ip_allowlist_updated,policy_setting.change_applied,policy_setting.change_blocked,policy_setting.change_cancelled,policy_setting.change_scheduled,policy_setting.locked,policy_setting.unlocked,project.assignment_ended_on_exit,project.billing_rates_closed,report.schedule_file_sent,report.schedule_sent,retention.purged,retention_terms.confirmed,retention_terms.updated,role.created,role.retired,role.updated,role_change.applied,role_change.cancelled,role_change.invalidated,role_change.rejected,role_change.requested,'
  'role_grant.approved,role_grant.cancelled,role_grant.invalidated,role_grant.rejected,role_grant.requested,'
  'second_admin.cancelled,second_admin.completed,second_admin.expired,second_admin.fulfilled,second_admin.requested,second_admin.voided,'
  -- 00122 (Z-20, D-10): statutory_format.confirmed, statutory_rule.confirmed and statutory_rule.versioned.
  -- 00237 (Z-92a2, D-40): report.schedule_file_sent, written by app.queue_report_file.
  'statutory_format.confirmed,statutory_rule.confirmed,statutory_rule.versioned,'
  'user.action_refused,user.all_sessions_revoked,user.authenticator_reset,user.disabled,user.email_changed,user.enabled,user.google_unlinked,user.invitation_revoked,user.invited,user.protection_cleared,user.recovery_restricted,user.role_granted,user.role_revoked,user.sessions_revoked,user.trusted_devices_revoked', 'reserved database event names');
SELECT pg_temp.assert_eq((SELECT string_agg(action, ',' ORDER BY action COLLATE "C") FROM app.application_audit_actions),
  -- 00081 (IMP-170): aadhaar.settings_updated, employee.aadhaar_removed, employee.aadhaar_set.
  'aadhaar.settings_updated,'
  -- 00080 (IMP-168): accessory.created, issued, returned, settings_updated, updated.
  'accessory.created,accessory.issued,accessory.returned,accessory.settings_updated,accessory.updated,'
  'announcement.archived,announcement.created,announcement.pinned,announcement.published,announcement.read,announcement.restored,announcement.unpinned,announcement.updated,'
  -- 00088 (IMP-182): the appraisal names. 00199 (Z-39a): appraisal.person_added and person_removed. 00200 (Z-39b): appraisal.reminded.
  'appraisal.appraiser_changed,appraisal.cycle_closed,appraisal.cycle_opened,appraisal.cycle_updated,appraisal.person_added,appraisal.person_removed,appraisal.rated,appraisal.reminded,appraisal.self_review_submitted,appraisal.settings_updated,appraisal.signed_off,appraisal.viewed,appraisals.ratings_exported,'
  -- 00268 (D-78 (7)): appraisals.ratings_exported.
  -- 00270 (D-80 (7)): reminder.sent.
  -- 00271 (D-80 (3)): employee.verified.
  -- 00273 (D-80 (4)): employee.aadhaar_viewed.
  -- 00074 (IMP-158): approval.delegation_cancelled, approval.delegation_created, approval.settings_updated.
  'approval.delegation_cancelled,approval.delegation_created,approval.settings_updated,approval.step_decided,asset.acknowledged,asset.assigned,asset.created,asset.imported,asset.maintenance_recorded,asset.returned,asset.transferred,asset.updated,asset_request.advanced,asset_request.cancelled,asset_request.created,asset_request.loaner_given,assets.requests_exported,'
  -- 00068 (IMP-146): the shift and night-work names.
  -- 00073 (IMP-156): attendance.flag_decided.
  -- 00176 (Z-32d, D-08): attendance.register_exported.
  -- 00267 (D-80 (12)): asset_request.loaner_given.
  -- 00258 (D-75, D-08): the seven list exports' names, sorted in: assets.requests_exported, attendance.own_exported,
  -- employees.directory_exported, payroll.declarations_exported, payroll.loans_exported, payroll.reimbursements_exported, projects.own_hours_exported.
  'attendance.correction_cancelled,attendance.correction_requested,attendance.device_registered,attendance.device_retired,attendance.device_user_mapped,attendance.device_user_unmapped,attendance.flag_decided,attendance.geofence_set,attendance.night_consent_recorded,attendance.night_consent_revoked,attendance.night_safeguards_confirmed,attendance.overtime_approval_withdrawn,attendance.overtime_approved,attendance.overtime_eligibility_ended,attendance.overtime_eligibility_set,attendance.own_exported,attendance.punched,attendance.register_exported,attendance.roster_ended,attendance.roster_set,attendance.settings_updated,audit.export_started,auth.oidc_sign_in_succeeded,'
  'auth.session_revoked,auth.sign_in_succeeded,auth.signed_out,auth.totp_enrolment_started,auth.trusted_device_revoked,'
  -- 00079 (IMP-166): claim.settings_updated. 00169 (Z-30b, IMP-297): comp_off.cancelled and comp_off.requested.
  'auth.two_step_succeeded,branch.default_shift_set,claim.settings_updated,claim_type.created,claim_type.suggested_added,claim_type.updated,client.created,client.updated,comp_off.cancelled,comp_off.requested,department.created,department.updated,'
  -- 00082 (IMP-172): email.sending_updated. 00275 (UX-B-013): employee.bulk_action.
  'designation.created,designation.updated,email.sending_updated,employee.aadhaar_removed,employee.aadhaar_set,employee.aadhaar_viewed,employee.bank_account_added,employee.bank_account_closed,employee.bank_account_primary_set,employee.bank_account_verified,employee.bank_accounts_imported,employee.bank_accounts_viewed,employee.bank_change_approved,employee.bank_change_cancelled,employee.bank_change_rejected,employee.bank_change_requested,employee.bulk_action,employee.certification_added,employee.certification_removed,employee.certification_updated,employee.certification_verified,employee.change_request_revealed,employee.detail_change_approved,employee.detail_change_cancelled,employee.detail_change_rejected,employee.detail_change_requested,employee.document_attached,employee.document_rejected,employee.document_verified,employee.eps_membership_set,'
  -- 00089 (IMP-185): employee.erasure_approved, _cancelled, _rejected, _requested and retention.settings_updated.
  'employee.erasure_approved,employee.erasure_cancelled,employee.erasure_rejected,employee.erasure_requested,employee.family_added,employee.family_removed,employee.family_updated,employee.imported,employee.nomination_saved,employee.nomination_verified,employee.pan_change_approved,employee.pan_change_cancelled,employee.pan_change_rejected,employee.pan_change_requested,employee.pan_revealed,employee.pan_set,employee.passport_removed,employee.passport_revealed,employee.passport_set,employee.passport_verified,employee.pf_options_set,employee.previous_employment_added,employee.previous_employment_removed,employee.previous_employment_updated,employee.pt_exemption_set,employee.qualification_added,employee.qualification_removed,employee.qualification_updated,employee.skill_added,employee.skill_endorsed,employee.skill_removed,employee.skill_updated,employee.statutory_numbers_set,employee.verified,employee.visa_added,employee.visa_removed,employee.visa_updated,'
  'employee_records.settings_updated,employee_salary.created,employee_salary.ctc_review_viewed,employee_salary.ctc_revised,employee_salary.imported,employee_salary.viewed,employees.directory_exported,'
  -- 00238 (HR-016, IMP-383): employee.qualification_* and employee.previous_employment_*, sorted in above.
  -- 00055 (IMP-124) and 00058 (IMP-125): the exit names.
  'exit.accepted,exit.asset_recovery_added,exit.asset_recovery_withdrawn,exit.cancelled,exit.clearance_updated,exit.closed,exit.confirmed,exit.interview_saved,exit.interview_viewed,exit.letter_downloaded,exit.resigned,exit.settings_updated,exit.settled,exit.settling,exit.started,exit.withdrawn,'
  'file.download_link_issued,file.scan_pending,file.upload_completed,file.upload_rejected,file.upload_started,'
  -- 00067 (IMP-144): grade.created and grade.updated.
  'grade.created,grade.updated,helpdesk.attachment_added,helpdesk.note_added,helpdesk.question_asked,helpdesk.reply_added,helpdesk.settings_updated,helpdesk.ticket_assigned,helpdesk.ticket_closed,helpdesk.ticket_raised,helpdesk.ticket_rated,helpdesk.ticket_reopened,helpdesk.ticket_resolved,helpdesk.ticket_taken_over,'
  'holiday.added,holiday.changed,holiday.removed,holiday_calendar.copied,holiday_calendar.created,holiday_calendar.published,'
  -- 00272 (UX-B-026, D-80 (5)): job_opening.created and job_opening.updated.
  'job_opening.created,job_opening.updated,'
  -- 00072 (IMP-154): leave.policy_updated, leave.year_closed, wfh.cancelled and wfh.requested.
  -- 00168 (Z-30a2, IMP-296): leave.document_attached.
  -- 00236 (Z-92c, owner decision D-43): the four leave encashment request names.
  'leave.balance_adjusted,leave.cancelled,leave.document_attached,leave.encashment_approved,leave.encashment_cancelled,leave.encashment_rejected,leave.encashment_requested,leave.opening_balances_imported,leave.policy_updated,leave.requested,leave.settings_updated,leave.type_created,leave.type_updated,leave.year_closed,' ||
  -- 00193 (Z-37b, IMP-322): the licence names.
  'licence.created,licence.seat_assigned,licence.seat_released,licence.updated,' ||
  -- 00077 (IMP-164): loan.settings_updated.
  'loan.approved,loan.cancelled,loan.list_viewed,loan.perquisite_terms_set,loan.rejected,loan.requested,loan.settings_updated,loan.settlement_set,'
  -- 00164 (Z-28e, IMP-291): statutory_filing.recorded and .removed; 00165 (Z-28f, IMP-292): payroll_run.lwf_register_exported (found by checkpoint cp9).
  'notification.preferences_updated,notification.settings_updated,on_duty.cancelled,on_duty.requested,onboarding.advanced,onboarding.created,onboarding.item_done,onboarding.item_undone,onboarding.item_verified,onboarding.offer_viewed,onboarding.reminded,onboarding.settings_updated,onboarding.updated,onboarding.withdrawn,organization.employee_id_prefix_changed,organization.legal_details_updated,organization.legal_texts_updated,organization.list_value_added,organization.list_value_hidden,organization.list_value_renamed,organization.list_value_shown,organization.list_values_suggested_added,organization.settings_updated,payroll.ctc_band_set,payroll.declarations_exported,payroll.gratuity_coverage_changed,payroll.loans_exported,payroll.payslip_template_updated,payroll.reimbursements_exported,payroll.report_exported,payroll.statutory_output_settings_updated,payroll.tax_certificate_draft_exported,payroll.tax_certificate_issued,payroll.ytd_imported,payroll_report.department_cost_viewed,payroll_report.gratuity_viewed,payroll_report.salary_structure_viewed,payroll_report.schedule_removed,payroll_report.schedule_set,payroll_report.tax_declarations_viewed,payroll_report.year_to_date_viewed,payroll_run.approved,payroll_run.bank_advice_exported,payroll_run.computed,payroll_run.created,payroll_run.disbursed,payroll_run.ecr_exported,payroll_run.esi_register_exported,payroll_run.esi_upload_exported,payroll_run.hold_released,payroll_run.inputs_changed,payroll_run.lwf_register_exported,payroll_run.pt_register_exported,payroll_run.register_viewed,payroll_run.unlock_declined,payroll_run.unlock_requested,payroll_run.unlocked,payroll_run.variance_viewed,payroll_run.viewed,payroll_settings.updated,policy.acknowledged,policy.created,policy.draft_discarded,policy.draft_saved,policy.reminded,policy.settings_updated,policy.updated,policy.version_published,project.assignment_created,project.assignment_updated,'
  -- 00064 (IMP-131): project.settings_updated. 00065 (IMP-140): project.planner_settings_updated.
  -- 00086 (IMP-180): report.saved_created, .saved_deleted, .saved_exported, .saved_updated, .schedule_removed and .schedule_set.
  -- 00115 (Z-09b3a): report.exported. 00116 (Z-09b3b): payroll.report_exported.
  'project.billing_rate_set,project.created,project.planner_settings_updated,project.settings_updated,project.updated,projects.own_hours_exported,reimbursement.bill_removed,reimbursement.list_viewed,reimbursement.rejected,reimbursement.sent_back,reimbursement.submitted,reimbursement.verified,reimbursement.withdrawn,reminder.sent,report.exported,report.saved_created,report.saved_deleted,report.saved_exported,report.saved_updated,report.schedule_removed,report.schedule_set,retention.settings_updated,salary_component.created,salary_component.updated,'
  'salary_structure.created,salary_structure.updated,settlement.computed,settlement.gratuity_forfeited,settlement.statement_downloaded,settlement.viewed,shift.assigned,shift.created,shift.updated,staffing.declined,staffing.fulfilled,staffing.requested,statutory_filing.recorded,statutory_filing.removed,tax_declaration.changed_by_payroll,tax_declaration.saved,tax_declaration.submitted,tax_declaration.viewed,tax_declaration_window.set,tax_proof.info_requested,tax_proof.pushed,tax_proof.rejected,tax_proof.reminded,tax_proof.submitted,tax_proof.undone,tax_proof.verified,tax_proof.viewed,timesheet.entry_added,timesheet.entry_deleted,timesheet.entry_queried,timesheet.entry_updated,' ||
  -- 00129 (Z-21g): tax_proof.pushed and tax_proof.reminded. 00130 (Z-22a): settlement.gratuity_forfeited. 00131 (Z-22b): payroll.gratuity_coverage_changed.
  -- 00132 (Z-22c): employee.family_added, family_removed, family_updated, nomination_saved, nomination_verified.
  -- 00075 (IMP-160): timesheet.settings_updated and timesheet.week_reopened.
  -- 00209 (Z-41a, D-32): organization.employee_id_prefix_changed.
  -- 00235 (Z-92f, owner decision D-48): organization.legal_texts_updated.
  -- 00210 (Z-41b): payroll.ctc_band_set.
  -- 00211 (Z-41c1): employee.skill_* and employee.certification_*.
  -- 00212 (Z-41c2): employee_records.settings_updated.
  -- 00213 (Z-41d): employee.passport_* and employee.visa_*.
  -- 00284 (UX-D-027, D-79): payroll.payslip_template_updated.
  -- 00285 (UX-A-034, D-82): on_duty.requested and on_duty.cancelled.
  -- 00283 (UX-E-110, D-78 (5)): exit.asset_recovery_added and exit.asset_recovery_withdrawn.
  -- 00282 (UX-D-021, D-78 (4)): vpf.requested, .cancelled, .approved and .rejected.
  -- 00249 (D-61 (d)): staffing.requested, staffing.fulfilled and staffing.declined.
  'timesheet.hours_exported,timesheet.settings_updated,timesheet.week_copied,timesheet.week_reopened,timesheet.week_submitted,timesheet.week_withdrawn,vpf.approved,vpf.cancelled,vpf.rejected,vpf.requested,wfh.cancelled,wfh.requested',
  'application event names (contract-derived allowlist)');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.application_audit_actions a JOIN app.database_audit_actions d USING (action)), 0::bigint, 'a name both allowed and reserved');
-- Every name a database function writes is reserved, and no function still writes an old name.
SELECT pg_temp.assert_eq((SELECT string_agg(DISTINCT m[1], ',') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'app',
    regexp_matches(p.prosrc, 'app\.write_(unauthenticated_)?audit\([^;]*?''([a-z_]+(\.[a-z_]+)+)''', 'g') AS rx, LATERAL (SELECT ARRAY[rx[2]] AS m) mm
   WHERE NOT EXISTS (SELECT 1 FROM app.database_audit_actions r WHERE r.action = m[1])), NULL::text, 'database-written names not reserved');
SELECT pg_temp.assert_eq((SELECT string_agg(p.proname, ',' ORDER BY p.proname COLLATE "C") FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'app'
   WHERE p.prosrc ~ '''(users\.sessions_revoked|auth\.totp_confirmed|auth\.google_linked|auth\.password_reset|platform\.sign_in|platform\.sign_out|platform\.totp_enrolment_confirmed|platform\.two_step_completed)'''),
  NULL::text, 'functions still writing a name the contract does not use');
-- Only write_audit and write_unauthenticated_audit insert audit events themselves, so every
-- database-written name is seen above (independent review F4). Owner-run functions and
-- triggers included.
SELECT pg_temp.assert_eq((SELECT string_agg(n.nspname || '.' || p.proname, ',') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND p.prosrc ~* 'insert\s+into\s+(public\.)?audit_events\M'
     AND p.oid NOT IN ('app.write_audit(uuid,text,uuid,text,text,uuid,jsonb)'::regprocedure,
                       'app.write_unauthenticated_audit(uuid,text,uuid,text)'::regprocedure)), NULL::text, 'functions inserting audit events directly');
-- Both name policies (and the 11.6 actor policy) restrict every acube_app insert.
SELECT pg_temp.assert_eq((SELECT string_agg(policyname, ',' ORDER BY policyname COLLATE "C") FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'audit_events' AND permissive = 'RESTRICTIVE' AND cmd = 'INSERT' AND roles = '{acube_app}'),
  'audit_actor,audit_application_actions,audit_reserved_actions,audit_sensitive_reads', 'restrictive insert policies on audit_events (00273: a sensitive mark only on its read actions)');
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'app.application_audit_actions', 'INSERT, UPDATE, DELETE, TRUNCATE')
  AND NOT has_table_privilege('acube_auth', 'app.application_audit_actions', 'INSERT, UPDATE, DELETE, TRUNCATE')
  AND NOT has_table_privilege('acube_platform', 'app.application_audit_actions', 'INSERT, UPDATE, DELETE, TRUNCATE'), 'no runtime role can change the allowlist');

-- As the bound employee a1: every allowlisted name is accepted, every other name refused.
CREATE FUNCTION pg_temp.app_writes(act text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type)
      VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', act, 'test');
    RAISE EXCEPTION USING ERRCODE = 'ZZ001', MESSAGE = 'accepted';
  EXCEPTION
    WHEN SQLSTATE 'ZZ001' THEN RETURN 'accepted';
    WHEN OTHERS THEN RETURN SQLSTATE;
  END;
END $$;
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.assert_eq((SELECT string_agg(action || '=' || r, ',') FROM (SELECT action, pg_temp.app_writes(action) AS r FROM app.application_audit_actions) x WHERE r <> 'accepted'),
  NULL::text, 'allowlisted names the application cannot write');
SELECT pg_temp.assert_eq((SELECT string_agg(action || '=' || r, ',') FROM (SELECT action, pg_temp.app_writes(action) AS r FROM app.database_audit_actions) x WHERE r <> '42501'),
  NULL::text, 'reserved names not refused');
-- Lookalikes, old database names, unknown names, platform names and wrong casing.
SELECT pg_temp.assert_eq((SELECT string_agg(n || '=' || pg_temp.app_writes(n), ',' ORDER BY n COLLATE "C") FROM unnest(ARRAY[
    'employee.updated_', 'employee.updated.x', 'employees.updated', 'auth.password_changed_', 'users.sessions_revoked',
    'user.session_revoked', 'auth.totp_confirmed', 'auth.google_linked', 'auth.password_reset', 'employee.viewed',
    'audit.forged', 'made.up', 'branch.created_', 'branchs.created', 'platform.tenant_created', 'platform.sign_in_succeeded']) n),
  'audit.forged=42501,auth.google_linked=42501,auth.password_changed_=42501,auth.password_reset=42501,auth.totp_confirmed=42501,'
  'branch.created_=42501,branchs.created=42501,employee.updated.x=42501,employee.updated_=42501,employee.viewed=42501,employees.updated=42501,'
  'made.up=42501,platform.sign_in_succeeded=42501,platform.tenant_created=42501,user.session_revoked=42501,users.sessions_revoked=42501',
  'lookalike, old, unknown and platform names refused');
SELECT pg_temp.assert_eq((SELECT string_agg(n || '=' || pg_temp.app_writes(n), ',' ORDER BY n COLLATE "C") FROM unnest(ARRAY['Branch.created', 'BRANCH.CREATED', 'branch.Created', ' branch.created', 'branch.created ']) n),
  ' branch.created=42501,BRANCH.CREATED=42501,Branch.created=42501,branch.Created=42501,branch.created =42501', 'case and spacing variants refused');
COMMIT;
-- The 00007 action format also refuses them for every writer (checked without RLS).
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000a1', 'Branch.created', 'branch')$$, '23514', 'action format constraint');
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
-- A valid application event keeps the bound actor and database metadata.
INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type, request_id) VALUES (:A, 'user', :a1, 'department.created', 'department', 'req-allow');
COMMIT;
SELECT pg_temp.assert_eq((SELECT actor_type || ' ' || actor_user_id || ' ' || (occurred_at IS NOT NULL AND id IS NOT NULL)::text FROM audit_events WHERE request_id = 'req-allow'),
  'user ' || :a1 || ' true', 'valid application event: bound actor, database ID and time');
-- An allowlisted name still cannot carry another actor.
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT pg_temp.assert_fails($$INSERT INTO audit_events (tenant_id, actor_type, actor_user_id, action, entity_type)
  VALUES ('00000000-0000-7000-8000-00000000000a', 'user', '00000000-0000-7000-8000-0000000000b1', 'department.created', 'department')$$, '42501', 'allowlisted name with another actor');
COMMIT;

-- Database-originated events still work, under the canonical name user.sessions_revoked.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES ('00000000-0000-7000-8000-0000000000a8', :A, 'other@tenant-a.example', 'Other A', 'active');
INSERT INTO roles (id, tenant_id, key, name, is_system) VALUES ('00000000-0000-7000-8000-0000000000a7', :A, 'users_admin', 'Users admin', false);
INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) VALUES (:A, '00000000-0000-7000-8000-0000000000a7', 'users.manage', 'use');
INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) VALUES (:A, :a1, '00000000-0000-7000-8000-0000000000a7', true, :a1);
BEGIN; SET LOCAL ROLE acube_app;
SELECT 1 AS bound FROM app.bind_session(repeat('a', 64)) \gset
SELECT app.admin_revoke_user_sessions('00000000-0000-7000-8000-0000000000a8') AS revoked \gset
COMMIT;
SELECT pg_temp.assert_eq((SELECT string_agg(action || ' ' || actor_user_id, ',') FROM audit_events WHERE entity_id = '00000000-0000-7000-8000-0000000000a8'),
  'user.sessions_revoked ' || :a1, 'database writes user.sessions_revoked under the bound actor');
