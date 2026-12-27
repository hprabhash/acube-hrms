//go:build integration

package policies_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-E-008 (D-80 (7)): HR reminds the people named who have not acknowledged the latest version,
// each at most once a day whoever sends it, in the app and by email; someone who has acknowledged
// is not reminded; the document's own once-a-day reminder of everyone is untouched. Synthetic.
func TestPolicyPersonReminder(t *testing.T) {
	e := apitest.New(t)
	hrID := e.User(apitest.TenantA, "policies.hr@tenant-a.example", "Priya HR")
	e.Grant(hrID, "policies.manage")
	hr := e.SignIn("policies.hr@tenant-a.example")
	asha := e.SignIn("asha@tenant-a.example")
	const ashaID = "00000000-0000-7000-8000-0000000000a5"
	doc := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies", hr, map[string]any{"title": "Code of conduct", "category": "policy"}), 201)
	file := e.UploadFor(hr, "policy_document", "Conduct.pdf", pdfType, apitest.SamplePDF("Code of conduct"))
	pub := apitest.JSON[document](t, e.Do(http.MethodPost, "/api/v1/hr/policies/"+doc.Id+"/versions", hr, map[string]any{"fileId": file, "effectiveFrom": "2026-12-17"}), 201)
	type result struct{ Reminded, AlreadyToday, NotPending int }
	remind := "/api/v1/hr/policies/" + doc.Id + "/remind"
	apitest.Status(t, e.Do(http.MethodPost, remind, asha, map[string]any{"employeeIds": []string{ashaID}}), 403, "an employee")
	got := apitest.JSON[result](t, e.Do(http.MethodPost, remind, hr, map[string]any{"employeeIds": []string{ashaID, "00000000-0000-7000-8000-00000000ffff"}}), 200)
	if got != (result{Reminded: 1, NotPending: 1}) {
		t.Fatalf("Asha, and someone unknown: %+v", got)
	}
	e.WantNotified("policy.reminder", "asha@tenant-a.example")
	if got := apitest.JSON[result](t, e.Do(http.MethodPost, remind, hr, map[string]any{"employeeIds": []string{ashaID}}), 200); got != (result{AlreadyToday: 1}) {
		t.Fatalf("once a day: %+v", got)
	}
	// Whoever sends it: another HR person, who does not read the first one's reminders.
	otherID := e.User(apitest.TenantA, "policies.hr2@tenant-a.example", "Ravi HR")
	e.Grant(otherID, "policies.manage")
	other := e.SignIn("policies.hr2@tenant-a.example")
	if got := apitest.JSON[result](t, e.Do(http.MethodPost, remind, other, map[string]any{"employeeIds": []string{ashaID}}), 200); got != (result{AlreadyToday: 1}) {
		t.Fatalf("another sender, same day: %+v", got)
	}
	// The document's reminder of everyone goes once today, and not again to Asha.
	apitest.JSON[result](t, e.Do(http.MethodPost, remind, hr, nil), 200)
	if n := e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id
		WHERE n.notification_type = 'policy.reminder' AND lower(u.email) = 'asha@tenant-a.example'`); n != 1 {
		t.Fatalf("Asha told %d times today", n)
	}
	e.Exec(`DELETE FROM reminders_sent`)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policies/"+doc.Id+"/acknowledge", asha, map[string]any{"versionId": pub.Current.Id}), 200, "acknowledged")
	if got := apitest.JSON[result](t, e.Do(http.MethodPost, remind, hr, map[string]any{"employeeIds": []string{ashaID}}), 200); got != (result{NotPending: 1}) {
		t.Fatalf("acknowledged: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPost, remind, hr, map[string]any{"employeeIds": []string{}}), 422, "nobody named")
}
