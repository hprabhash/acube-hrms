-- +goose Up
-- UX-C-032 (owner decision D-82, 2026-12-27; IMP-401): the attendance policy. HR picks one of the
-- company's policy documents as the attendance policy, versioned and lockable with the attendance area
-- (the store row); the attendance pages link its current version, as HTML and as a PDF, to whoever may
-- read it in Policies. None by default.
ALTER TABLE attendance_settings ADD COLUMN policy_document_id uuid;
ALTER TABLE attendance_settings ADD CONSTRAINT attendance_settings_policy_document_fkey
  FOREIGN KEY (tenant_id, policy_document_id) REFERENCES policy_documents (tenant_id, id);
COMMENT ON COLUMN attendance_settings.policy_document_id IS 'UX-C-032 (D-82): the policy document the attendance pages link as the attendance policy; null for none.';
GRANT UPDATE (policy_document_id) ON attendance_settings TO acube_app;

-- +goose Down
REVOKE UPDATE (policy_document_id) ON attendance_settings FROM acube_app;
ALTER TABLE attendance_settings DROP CONSTRAINT attendance_settings_policy_document_fkey;
ALTER TABLE attendance_settings DROP COLUMN policy_document_id;
