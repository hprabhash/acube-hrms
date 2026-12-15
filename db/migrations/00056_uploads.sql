-- Migration 00056 (IMP-119): file uploads and employee documents. The files and
-- employee_documents tables exist since 00005; this unit puts them to use under the D8 limits the
-- owner approved as A20 on 2026-12-10 ("As proposed in SECURITY_CONTROLS §10"). The limits per
-- purpose (size, types, URL lifetimes) are one Go table (internal/files); the database keeps who
-- may write and read, and the lifecycle. Gaps are filled with the recommended defaults of
-- IMPLEMENTATION_DECISIONS "IMP-119 and IMP-120".
--
-- 1. files: a bound user registers a file as its uploader (stamped), status pending, with its
--    SHA-256 checksum; the key is built from the company, purpose and file ID only. Only the
--    uploader completes it: pending to ready, or to rejected with the reason (type_mismatch,
--    infected, size_mismatch, checksum_mismatch). Nothing else changes; nothing is deleted.
-- 2. Reading a file: its uploader, and whoever may read the record it is attached to
--    (app.bound_user_reads_file, which later purposes such as tax_proof, ticket_attachment and
--    claim_bill extend without a table change). Purposes are checked by the Go policy table.
-- 3. employee_documents gains status (pending_review, verified, rejected), uploaded_by,
--    verified_by, verified_at and review_note, with checks that they agree; and the document
--    types of the spec. Aadhaar is not accepted while BR-DATA-002 is open (recorded default).
-- 4. Writing documents: an employee attaches their own ready upload, pending_review. A holder of
--    employees.documents.manage covering the employee attaches one verified at once, or reviews
--    a pending one (verified, or rejected with a note). Nobody verifies their own document: on
--    their own record a manager's upload stays pending_review. Nothing is deleted (BR-DATA-001
--    retention is open); a newer upload stands beside the old one.
-- 5. Reading documents: the employee, and holders of employees.documents.view or .manage
--    covering the employee's branch (the permission codes exist since 00008; HR holds both and
--    org_admin may assign them since 00009).
-- 6. Audit actions file.upload_rejected, file.scan_pending, employee.document_verified and
--    employee.document_rejected (file.upload_started, file.upload_completed,
--    file.download_link_issued and employee.document_attached exist since 00007).

-- +goose Up
-- Rule 6.
INSERT INTO app.application_audit_actions (action) VALUES
  ('file.upload_rejected'), ('file.scan_pending'), ('employee.document_verified'), ('employee.document_rejected');

-- Rule 1.
ALTER TABLE files
  ADD COLUMN rejection_reason text CHECK (rejection_reason IN ('type_mismatch', 'infected', 'size_mismatch', 'checksum_mismatch')),
  ADD CONSTRAINT files_rejection_reason CHECK ((status = 'rejected') = (rejection_reason IS NOT NULL)),
  ADD CONSTRAINT files_key_from_ids CHECK (object_key = 'tenants/' || tenant_id::text || '/' || purpose || '/' || id::text);
COMMENT ON COLUMN files.rejection_reason IS 'Why a file was rejected when its upload was completed (IMP-119): type_mismatch, infected, size_mismatch or checksum_mismatch.';

-- Rule 3.
ALTER TABLE employee_documents
  ADD COLUMN status      text NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'verified', 'rejected')),
  ADD COLUMN uploaded_by uuid,
  ADD COLUMN verified_by uuid,
  ADD COLUMN verified_at timestamptz,
  ADD COLUMN review_note text CHECK (length(btrim(review_note)) BETWEEN 1 AND 1000),
  ADD CONSTRAINT employee_documents_uploader_fk FOREIGN KEY (tenant_id, uploaded_by) REFERENCES users (tenant_id, id),
  ADD CONSTRAINT employee_documents_reviewer_fk FOREIGN KEY (tenant_id, verified_by) REFERENCES users (tenant_id, id),
  ADD CONSTRAINT employee_documents_reviewed CHECK ((status = 'pending_review') = (verified_by IS NULL AND verified_at IS NULL)),
  ADD CONSTRAINT employee_documents_note CHECK ((status = 'rejected') = (review_note IS NOT NULL)),
  ADD CONSTRAINT employee_documents_type CHECK (document_type IN ('offer_letter', 'appointment_letter', 'pan_card', 'passport',
    'degree_certificate', 'experience_letter', 'relieving_letter', 'address_proof', 'bank_proof', 'other'));
UPDATE employee_documents d SET uploaded_by = f.uploaded_by_user_id FROM files f WHERE f.tenant_id = d.tenant_id AND f.id = d.file_id;
COMMENT ON TABLE employee_documents IS 'An employee''s document: a file of purpose employee_document, its type and review status (IMP-119). Sensitive; never deleted while BR-DATA-001 is open.';
COMMENT ON COLUMN employee_documents.status IS 'pending_review (uploaded by the employee, or by a manager on their own record), verified or rejected (with review_note).';
COMMENT ON COLUMN employee_documents.verified_by IS 'Who verified or rejected the document; never the employee it belongs to.';

-- Rule 5. The bound user reads the employee's documents: their own, or by documents.view or
-- .manage covering the employee's branch. False when unbound.
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_reads_employee_documents(p_employee uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL
     AND (app.bound_user_is_employee(p_employee)
          OR app.bound_user_covers_employee('employees.documents.view', p_employee)
          OR app.bound_user_covers_employee('employees.documents.manage', p_employee))
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_reads_employee_documents(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_reads_employee_documents(uuid) TO acube_app;

-- Rule 2. The bound user reads the file through the record it is attached to. One branch per
-- purpose; a purpose without one is read by its uploader only (the policy's other arm).
-- +goose StatementBegin
CREATE FUNCTION app.bound_user_reads_file(p_purpose text, p_file uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT app.current_user_id() IS NOT NULL AND CASE p_purpose
    WHEN 'employee_document' THEN EXISTS (
      SELECT 1 FROM public.employee_documents d
       WHERE d.tenant_id = app.current_tenant_id() AND d.file_id = p_file
         AND app.bound_user_reads_employee_documents(d.employee_id))
    ELSE false END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.bound_user_reads_file(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bound_user_reads_file(text, uuid) TO acube_app;

-- Rule 1, who: the uploader is stamped; only the uploader completes a file; what was declared
-- never changes. An owner or maintenance connection binds nobody and may record history (seeds).
-- +goose StatementBegin
CREATE FUNCTION app.files_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.uploaded_by_user_id := v_user; NEW.created_at := now(); NEW.updated_at := now();
    RETURN NEW;
  END IF;
  IF OLD.uploaded_by_user_id IS DISTINCT FROM v_user THEN
    RAISE EXCEPTION 'only the uploader completes a file' USING ERRCODE = '42501';
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.object_key := OLD.object_key; NEW.purpose := OLD.purpose;
  NEW.original_name := OLD.original_name; NEW.content_type := OLD.content_type; NEW.size_bytes := OLD.size_bytes;
  NEW.checksum_sha256 := OLD.checksum_sha256; NEW.uploaded_by_user_id := OLD.uploaded_by_user_id; NEW.created_at := OLD.created_at;
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- Rule 1, state: a file starts pending with its checksum; it is completed once, to ready or to
-- rejected with a reason.
-- +goose StatementBegin
CREATE FUNCTION app.files_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF app.current_user_id() IS NULL THEN
    RETURN NEW; -- the owner (migrations, seeds) may record history; the table's checks still hold
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.checksum_sha256 IS NULL OR NEW.size_bytes < 1 THEN
      RAISE EXCEPTION 'a file starts pending, with its size and checksum' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT (OLD.status = 'pending' AND NEW.status IN ('ready', 'rejected')) THEN
    RAISE EXCEPTION 'file % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.files_guard(), app.files_check() FROM PUBLIC;
-- The guard is named to fire before files_updated_at and the checks (triggers fire by name).
CREATE TRIGGER files_guard BEFORE INSERT OR UPDATE ON files FOR EACH ROW EXECUTE FUNCTION app.files_guard();
CREATE TRIGGER files_verify BEFORE INSERT OR UPDATE ON files FOR EACH ROW EXECUTE FUNCTION app.files_check();
CREATE TRIGGER files_no_delete BEFORE DELETE ON files FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER files_no_truncate BEFORE TRUNCATE ON files FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON files FROM acube_app;
GRANT SELECT ON files TO acube_app;
GRANT INSERT (id, tenant_id, object_key, purpose, original_name, content_type, size_bytes, checksum_sha256),
  UPDATE (status, rejection_reason) ON files TO acube_app;
CREATE POLICY files_select ON files AS RESTRICTIVE FOR SELECT TO acube_app
  USING (uploaded_by_user_id = app.current_user_id() OR app.bound_user_reads_file(purpose, id));
CREATE POLICY files_insert ON files AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (uploaded_by_user_id = app.current_user_id());
CREATE POLICY files_update ON files AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (uploaded_by_user_id = app.current_user_id()) WITH CHECK (uploaded_by_user_id = app.current_user_id());

-- Rule 4, who: the employee attaches their own, pending_review; a manager covering the employee
-- attaches one verified at once (pending_review on their own record) and reviews pending ones,
-- never their own. The uploader and reviewer are stamped; what was attached never changes.
-- +goose StatementBegin
CREATE FUNCTION app.employee_document_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
  v_emp uuid;
  v_own boolean;
  v_mgr boolean;
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  v_emp := CASE WHEN TG_OP = 'INSERT' THEN NEW.employee_id ELSE OLD.employee_id END;
  v_own := app.bound_user_is_employee(v_emp);
  v_mgr := app.bound_user_covers_employee('employees.documents.manage', v_emp);
  IF TG_OP = 'INSERT' THEN
    IF NOT (v_own OR v_mgr) THEN
      RAISE EXCEPTION 'only the employee or a documents manager attaches a document' USING ERRCODE = '42501';
    END IF;
    NEW.uploaded_by := v_user; NEW.created_at := now(); NEW.review_note := NULL;
    IF v_mgr AND NOT v_own THEN
      NEW.status := 'verified'; NEW.verified_by := v_user; NEW.verified_at := now();
    ELSE
      NEW.status := 'pending_review'; NEW.verified_by := NULL; NEW.verified_at := NULL;
    END IF;
    RETURN NEW;
  END IF;
  IF NOT v_mgr OR v_own THEN
    RAISE EXCEPTION 'only a documents manager reviews a document, never their own' USING ERRCODE = '42501';
  END IF;
  NEW.id := OLD.id; NEW.tenant_id := OLD.tenant_id; NEW.employee_id := OLD.employee_id; NEW.file_id := OLD.file_id;
  NEW.document_type := OLD.document_type; NEW.uploaded_by := OLD.uploaded_by; NEW.created_at := OLD.created_at;
  NEW.verified_by := v_user; NEW.verified_at := now();
  RETURN NEW;
END
$$;
-- +goose StatementEnd

-- Rule 4, state: the file is a ready employee_document the caller uploaded (a file is attached
-- once: UNIQUE (tenant_id, file_id)); a review moves pending_review to verified or rejected.
-- +goose StatementBegin
CREATE FUNCTION app.employee_document_check() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM public.files f WHERE f.tenant_id = NEW.tenant_id AND f.id = NEW.file_id
                     AND f.uploaded_by_user_id = v_user AND f.purpose = 'employee_document' AND f.status = 'ready') THEN
      RAISE EXCEPTION 'attach a ready employee_document file you uploaded' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT (OLD.status = 'pending_review' AND NEW.status IN ('verified', 'rejected')) THEN
    RAISE EXCEPTION 'document % cannot go from % to %', OLD.id, OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
-- +goose StatementEnd
REVOKE EXECUTE ON FUNCTION app.employee_document_guard(), app.employee_document_check() FROM PUBLIC;
-- The guard is named to fire before the checks (triggers fire by name).
CREATE TRIGGER employee_documents_guard BEFORE INSERT OR UPDATE ON employee_documents FOR EACH ROW EXECUTE FUNCTION app.employee_document_guard();
CREATE TRIGGER employee_documents_verify BEFORE INSERT OR UPDATE ON employee_documents FOR EACH ROW EXECUTE FUNCTION app.employee_document_check();
CREATE TRIGGER employee_documents_no_delete BEFORE DELETE ON employee_documents FOR EACH ROW EXECUTE FUNCTION app.reject_change();
CREATE TRIGGER employee_documents_no_truncate BEFORE TRUNCATE ON employee_documents FOR EACH STATEMENT EXECUTE FUNCTION app.reject_change();

REVOKE ALL ON employee_documents FROM acube_app;
GRANT SELECT ON employee_documents TO acube_app;
GRANT INSERT (tenant_id, employee_id, file_id, document_type), UPDATE (status, review_note) ON employee_documents TO acube_app;
CREATE POLICY employee_documents_select ON employee_documents AS RESTRICTIVE FOR SELECT TO acube_app
  USING (app.bound_user_reads_employee_documents(employee_id));
CREATE POLICY employee_documents_insert ON employee_documents AS RESTRICTIVE FOR INSERT TO acube_app
  WITH CHECK (uploaded_by = app.current_user_id()
              AND (app.bound_user_is_employee(employee_id) OR app.bound_user_covers_employee('employees.documents.manage', employee_id)));
CREATE POLICY employee_documents_update ON employee_documents AS RESTRICTIVE FOR UPDATE TO acube_app
  USING (app.bound_user_covers_employee('employees.documents.manage', employee_id))
  WITH CHECK (app.bound_user_covers_employee('employees.documents.manage', employee_id));

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION 'migration 00056 Down is local test teardown only (fix-forward in production); refused on database %', current_database()
      USING ERRCODE = 'ACB04';
  END IF;
END
$$;
-- +goose StatementEnd
DROP POLICY employee_documents_update ON employee_documents;
DROP POLICY employee_documents_insert ON employee_documents;
DROP POLICY employee_documents_select ON employee_documents;
REVOKE ALL ON employee_documents FROM acube_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON employee_documents TO acube_app;
DROP TRIGGER employee_documents_no_truncate ON employee_documents;
DROP TRIGGER employee_documents_no_delete ON employee_documents;
DROP TRIGGER employee_documents_verify ON employee_documents;
DROP TRIGGER employee_documents_guard ON employee_documents;
DROP FUNCTION app.employee_document_check();
DROP FUNCTION app.employee_document_guard();
DROP POLICY files_update ON files;
DROP POLICY files_insert ON files;
DROP POLICY files_select ON files;
REVOKE ALL ON files FROM acube_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON files TO acube_app;
DROP TRIGGER files_no_truncate ON files;
DROP TRIGGER files_no_delete ON files;
DROP TRIGGER files_verify ON files;
DROP TRIGGER files_guard ON files;
DROP FUNCTION app.files_check();
DROP FUNCTION app.files_guard();
DROP FUNCTION app.bound_user_reads_file(text, uuid);
DROP FUNCTION app.bound_user_reads_employee_documents(uuid);
COMMENT ON TABLE employee_documents IS NULL;
ALTER TABLE employee_documents
  DROP CONSTRAINT employee_documents_type,
  DROP CONSTRAINT employee_documents_note,
  DROP CONSTRAINT employee_documents_reviewed,
  DROP CONSTRAINT employee_documents_reviewer_fk,
  DROP CONSTRAINT employee_documents_uploader_fk,
  DROP COLUMN review_note,
  DROP COLUMN verified_at,
  DROP COLUMN verified_by,
  DROP COLUMN uploaded_by,
  DROP COLUMN status;
ALTER TABLE files
  DROP CONSTRAINT files_key_from_ids,
  DROP CONSTRAINT files_rejection_reason,
  DROP COLUMN rejection_reason;
DELETE FROM app.application_audit_actions
 WHERE action IN ('file.upload_rejected', 'file.scan_pending', 'employee.document_verified', 'employee.document_rejected');
