-- The directory's bulk actions (UX-B-013; owner decisions D-79 and D-80 (13), 2026-12-27): on at
-- most 200 selected people, Announce, Assign manager and Move branch (effective-dated position
-- changes, as one person's), Send document request and Revoke portal access (only for people with
-- an exit date). The API runs each person's change on its own and audits each person
-- (employee.bulk_action). This migration adds what the actions need that did not exist:
-- * Announcements to selected people: the audience kind 'people', with its recipients in
--   announcement_recipients (written by announcement managers, all scope, as the post). A
--   recipient reads the post in their feed through app.bound_user_is_recipient (definer), so the
--   recipients list itself stays with the managers.
-- * employee_document_requests: HR asks a person to upload a document of a type (any but the
--   Aadhaar card, which has its own consented flow), with an optional note. One open request a
--   person and type. Written and read by a documents manager covering the person, read by the
--   person; marked fulfilled by the database when the person's document of that type is added.
--   The notification type document.requested tells the person.
--
-- PRODUCTION ROLLBACK POLICY: fix-forward only. The Down section exists solely for local test
-- teardown and refuses any other database.

-- +goose Up
ALTER TABLE announcements DROP CONSTRAINT announcements_audience_kind_check;
ALTER TABLE announcements ADD CONSTRAINT announcements_audience_kind_check CHECK (audience_kind IN ('all', 'branch', 'department', 'people'));

CREATE TABLE announcement_recipients (
  tenant_id       uuid NOT NULL REFERENCES tenants (id),
  announcement_id uuid NOT NULL,
  employee_id     uuid NOT NULL,
  PRIMARY KEY (tenant_id, announcement_id, employee_id),
  FOREIGN KEY (tenant_id, announcement_id) REFERENCES announcements (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id)
);
COMMENT ON TABLE announcement_recipients IS 'UX-B-013 (D-80 (13)): the people an announcement to selected people (audience_kind people) goes to; written by announcement managers with the post.';
CREATE INDEX announcement_recipients_employee_idx ON announcement_recipients (tenant_id, employee_id);
SELECT app.apply_tenant_policy('announcement_recipients');
REVOKE ALL ON announcement_recipients FROM acube_app;
GRANT SELECT, INSERT ON announcement_recipients TO acube_app;
CREATE POLICY announcement_recipients_select ON announcement_recipients AS RESTRICTIVE FOR SELECT TO acube_app
  USING ((SELECT app.bound_user_all_scope('announcements.manage')));
CREATE POLICY announcement_recipients_insert ON announcement_recipients AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK ((SELECT app.bound_user_all_scope('announcements.manage')));

-- Whether the bound user is one of a post's selected people.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_is_recipient(p_announcement uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.announcement_recipients r
      JOIN public.employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
     WHERE r.tenant_id = app.current_tenant_id() AND r.announcement_id = p_announcement AND e.user_id = app.current_user_id())
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_is_recipient(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_is_recipient(uuid) TO acube_app;

ALTER POLICY announcements_select ON announcements
  USING ((SELECT app.bound_user_all_scope('announcements.manage'))
         OR (app.announcement_state(status, publish_at) = 'published'
             AND (app.bound_user_in_audience(audience_kind, branch_id, department_id)
                  OR (audience_kind = 'people' AND app.bound_user_is_recipient(id)))));

-- The audience's size counts the selected people who may sign in.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.announcement_audience_size(p_announcement uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE WHEN NOT app.bound_user_all_scope('announcements.manage') THEN NULL
    ELSE (SELECT CASE a.audience_kind
      WHEN 'all' THEN (SELECT count(*) FROM public.users u WHERE u.tenant_id = a.tenant_id AND u.status = 'active')
      WHEN 'people' THEN (SELECT count(*) FROM public.announcement_recipients r
                            JOIN public.employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
                            JOIN public.users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id
                           WHERE r.tenant_id = a.tenant_id AND r.announcement_id = a.id AND u.status = 'active')
      ELSE (SELECT count(*) FROM public.users u
              JOIN public.employees e ON e.tenant_id = u.tenant_id AND e.user_id = u.id
              JOIN public.employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
             WHERE u.tenant_id = a.tenant_id AND u.status = 'active'
               AND p.effective_from <= app.company_today(a.tenant_id)
               AND (p.effective_to IS NULL OR p.effective_to > app.company_today(a.tenant_id))
               AND (a.audience_kind = 'branch' AND p.branch_id = a.branch_id
                    OR a.audience_kind = 'department' AND p.department_id = a.department_id)) END::integer
      FROM public.announcements a WHERE a.id = p_announcement AND a.tenant_id = app.current_tenant_id())
  END
$function$;
-- +goose StatementEnd

CREATE TABLE employee_document_requests (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id             uuid NOT NULL REFERENCES tenants (id),
  employee_id           uuid NOT NULL,
  document_type         text NOT NULL CHECK (document_type IN ('offer_letter', 'appointment_letter', 'pan_card', 'passport', 'degree_certificate',
                          'experience_letter', 'relieving_letter', 'address_proof', 'bank_proof', 'other')),
  note                  text CHECK (note = btrim(note) AND length(note) BETWEEN 1 AND 300),
  requested_by          uuid NOT NULL,
  requested_at          timestamptz NOT NULL DEFAULT now(),
  fulfilled_at          timestamptz,
  fulfilled_document_id uuid,
  UNIQUE (tenant_id, id),
  CHECK ((fulfilled_at IS NULL) = (fulfilled_document_id IS NULL)),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES users (tenant_id, id)
);
COMMENT ON TABLE employee_document_requests IS 'UX-B-013 (D-80 (13)): HR asks a person to upload a document of a type; fulfilled by the database when they add one.';
CREATE UNIQUE INDEX employee_document_requests_open ON employee_document_requests (tenant_id, employee_id, document_type) WHERE fulfilled_at IS NULL;
SELECT app.apply_tenant_policy('employee_document_requests');
REVOKE ALL ON employee_document_requests FROM acube_app;
GRANT SELECT, INSERT (tenant_id, employee_id, document_type, note, requested_by) ON employee_document_requests TO acube_app;
CREATE POLICY employee_document_requests_select ON employee_document_requests AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_covers_employee('employees.documents.manage', employee_id)
         OR employee_id IN (SELECT e.id FROM employees e WHERE e.user_id = app.current_user_id()));
CREATE POLICY employee_document_requests_insert ON employee_document_requests AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (app.bound_user_covers_employee('employees.documents.manage', employee_id) AND requested_by = app.current_user_id());

-- A person's document of a requested type fulfils the open request.
-- +goose StatementBegin
CREATE FUNCTION app.fulfil_document_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE public.employee_document_requests SET fulfilled_at = now(), fulfilled_document_id = NEW.id
   WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id AND document_type = NEW.document_type AND fulfilled_at IS NULL;
  RETURN NULL;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.fulfil_document_request() FROM PUBLIC;
CREATE TRIGGER employee_documents_fulfil_request AFTER INSERT ON employee_documents FOR EACH ROW EXECUTE FUNCTION app.fulfil_document_request();

INSERT INTO app.notification_types (position, notification_type, category, title, link_path, email, mandatory, template_group, template_name, trigger_text, default_subject, default_intro) VALUES
  (107, 'document.requested', 'system', 'HR asked you to upload a document', '/me/profile/documents', true, false, 'People', 'Document request',
     'To an employee when HR asks them to upload a document', 'Please upload a document', 'Hi {first_name}, HR at {company} asked you to upload a document to your profile.');
INSERT INTO app.application_audit_actions (action) VALUES ('employee.bulk_action');

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00275 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
DELETE FROM app.application_audit_actions WHERE action = 'employee.bulk_action';
DELETE FROM public.notifications WHERE notification_type = 'document.requested';
DELETE FROM app.notification_types WHERE notification_type = 'document.requested';
DROP TRIGGER employee_documents_fulfil_request ON employee_documents;
DROP FUNCTION app.fulfil_document_request();
DROP TABLE employee_document_requests;
ALTER POLICY announcements_select ON announcements
  USING ((SELECT app.bound_user_all_scope('announcements.manage'))
         OR (app.announcement_state(status, publish_at) = 'published' AND app.bound_user_in_audience(audience_kind, branch_id, department_id)));
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION app.announcement_audience_size(p_announcement uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE WHEN NOT app.bound_user_all_scope('announcements.manage') THEN NULL
    ELSE (SELECT CASE a.audience_kind
      WHEN 'all' THEN (SELECT count(*) FROM public.users u WHERE u.tenant_id = a.tenant_id AND u.status = 'active')
      ELSE (SELECT count(*) FROM public.users u
              JOIN public.employees e ON e.tenant_id = u.tenant_id AND e.user_id = u.id
              JOIN public.employee_positions p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
             WHERE u.tenant_id = a.tenant_id AND u.status = 'active'
               AND p.effective_from <= app.company_today(a.tenant_id)
               AND (p.effective_to IS NULL OR p.effective_to > app.company_today(a.tenant_id))
               AND (a.audience_kind = 'branch' AND p.branch_id = a.branch_id
                    OR a.audience_kind = 'department' AND p.department_id = a.department_id)) END::integer
      FROM public.announcements a WHERE a.id = p_announcement AND a.tenant_id = app.current_tenant_id())
  END
$function$;
-- +goose StatementEnd
DROP FUNCTION app.bound_user_is_recipient(uuid);
DROP TABLE announcement_recipients;
DELETE FROM announcements WHERE audience_kind = 'people';
ALTER TABLE announcements DROP CONSTRAINT announcements_audience_kind_check;
ALTER TABLE announcements ADD CONSTRAINT announcements_audience_kind_check CHECK (audience_kind IN ('all', 'branch', 'department'));
