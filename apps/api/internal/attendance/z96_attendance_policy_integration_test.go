//go:build integration

package attendance_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-C-032 (owner decision D-82): HR picks a published policy as the attendance policy; the attendance
// pages link its version in force to whoever may read it in Policies.
func TestAttendancePolicy(t *testing.T) {
	e, h, ltd, a := shiftSetup(t)
	const doc, archived, empty, branchOnly, ours = "00000000-0000-7000-8000-00000000f611", "00000000-0000-7000-8000-00000000f621",
		"00000000-0000-7000-8000-00000000f622", "00000000-0000-7000-8000-00000000f623", "00000000-0000-7000-8000-00000000f624"
	e.Exec(`INSERT INTO policy_documents (id, tenant_id, title, category, acknowledgement_required) VALUES
		($2, $1, 'Attendance and working hours', 'policy', false), ($3, $1, 'Old attendance rules', 'policy', false),
		($4, $1, 'Draft only', 'policy', false), ($5, $1, 'Branch attendance', 'policy', false),
		($6, $1, 'Head office attendance', 'policy', false)`, apitest.TenantA, doc, archived, empty, branchOnly, ours)
	publish := func(document, audience string, ids []string) {
		t.Helper()
		e.Exec(`WITH v AS (INSERT INTO policy_document_versions (tenant_id, document_id, version_number, effective_from, audience, audience_ids, version_label)
			VALUES ($1, $2, 1, '2026-01-01', $3, $4::uuid[], '1.0') RETURNING tenant_id, id)
			INSERT INTO policy_version_chapters (tenant_id, version_id, ordinal, title, body) SELECT tenant_id, id, 1, 'Working hours', 'Nine to six.' FROM v`,
			apitest.TenantA, document, audience, ids)
	}
	publish(doc, "everyone", []string{})
	publish(archived, "everyone", []string{})
	publish(branchOnly, "branches", []string{"00000000-0000-7000-8000-000000000e21"})
	publish(ours, "branches", []string{headOffice})
	e.Exec(`UPDATE policy_documents SET archived = true WHERE id = $1`, archived)

	type settings struct {
		PolicyDocument *struct {
			ID, Title           string
			Archived, Published bool
		}
	}
	type link struct {
		Policy *struct {
			DocumentID, Title, VersionID string
			VersionNumber, ChapterCount  int
			Label, FileID                *string
		}
	}
	policyOf := func(s apitest.Session) link {
		t.Helper()
		return apitest.JSON[link](t, e.Do(http.MethodGet, "/api/v1/attendance/policy", s, nil), 200)
	}
	if s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil), 200); s.PolicyDocument != nil {
		t.Fatalf("none by default: %+v", s.PolicyDocument)
	}
	if l := policyOf(a); l.Policy != nil {
		t.Fatalf("nothing to link: %+v", l.Policy)
	}
	set := func(s apitest.Session, id any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPut, "/api/v1/attendance-settings/policy-document", s, map[string]any{"documentId": id})
	}
	for _, bad := range []string{archived, empty, "00000000-0000-7000-8000-00000000ffff"} {
		problem(t, set(h, bad), 422, "invalid")
	}
	apitest.Status(t, set(a, doc), 403, "an employee")
	apitest.Status(t, set(ltd, doc), 403, "a branch-limited manager")

	s := apitest.JSON[settings](t, set(h, doc), 200)
	if s.PolicyDocument == nil || s.PolicyDocument.Title != "Attendance and working hours" || s.PolicyDocument.Archived || !s.PolicyDocument.Published {
		t.Fatalf("chosen: %+v", s.PolicyDocument)
	}
	l := policyOf(a)
	if l.Policy == nil || l.Policy.DocumentID != doc || l.Policy.VersionNumber != 1 || l.Policy.ChapterCount != 1 || l.Policy.FileID != nil || *l.Policy.Label != "1.0" {
		t.Fatalf("Asha reads it: %+v", l.Policy)
	}
	// The version's audience decides, as in Policies: a branch's policy is not linked to another's.
	apitest.JSON[settings](t, set(h, branchOnly), 200)
	if l := policyOf(a); l.Policy != nil {
		t.Fatalf("not in the audience: %+v", l.Policy)
	}
	apitest.JSON[settings](t, set(h, ours), 200)
	if l := policyOf(a); l.Policy == nil || l.Policy.DocumentID != ours {
		t.Fatalf("Asha's branch's policy: %+v", l)
	}
	if l := policyOf(ltd); l.Policy != nil {
		t.Fatalf("no employee record, in no branch's audience: %+v", l.Policy)
	}
	// Archived after it was chosen: shown to HR as archived, linked to nobody.
	apitest.JSON[settings](t, set(h, doc), 200)
	e.Exec(`UPDATE policy_documents SET archived = true WHERE id = $1`, doc)
	if s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil), 200); s.PolicyDocument == nil || !s.PolicyDocument.Archived {
		t.Fatalf("archived: %+v", s.PolicyDocument)
	}
	if l := policyOf(a); l.Policy != nil {
		t.Fatalf("an archived policy is not linked: %+v", l.Policy)
	}
	if s := apitest.JSON[settings](t, set(h, nil), 200); s.PolicyDocument != nil {
		t.Fatalf("cleared: %+v", s.PolicyDocument)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'attendance.settings_updated' AND details ? 'policyDocumentId'`); n != 5 {
		t.Fatalf("audited: %d", n)
	}
}
