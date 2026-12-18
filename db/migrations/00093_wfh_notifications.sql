-- +goose Up
-- IMP-208 (KL-124): work from home tells the employee the decision. The approver is told with
-- leave.requested, whose catalogue entry already covers work from home (00060). The decision had
-- no notice, and the leave ones say "leave", so two catalogue types are added in the approvals
-- category: wfh.approved and wfh.rejected (in-app and email, not mandatory, link /leave where the
-- request shows). Titles carry no dates or reasons (00060's rule). No permission or rule is added.

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'wfh.approved', 'approvals', 'Your work from home request was approved', '/leave', true, false, 'Leave & attendance', 'Work from home approved',
       'When an approver approves work from home', 'Your work from home request was approved',
       'Hi {first_name}, your work from home request was approved.'
  FROM app.notification_types;
INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro)
SELECT max(position) + 1, 'wfh.rejected', 'approvals', 'Your work from home request was not approved', '/leave', true, false, 'Leave & attendance', 'Work from home not approved',
       'When an approver rejects work from home', 'Your work from home request was not approved',
       'Hi {first_name}, your work from home request was not approved. Sign in to see the details.'
  FROM app.notification_types;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00093 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.notification_types WHERE notification_type IN ('wfh.approved', 'wfh.rejected');
