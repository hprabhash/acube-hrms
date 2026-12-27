//go:build integration

package appraisals_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-E-406, UX-E-413 (D-80 (7)): the appraiser reminds the people they appraise whose self-review
// waits, and HR reminds the people named (a department's); each person at most once a day per cycle
// whoever sends it, HR's reminder of everyone included. Fictional data only.
func TestAppraisalPersonReminders(t *testing.T) {
	e, hr, asha, mohan := setup(t)
	ov := open(t, e, hr, "z79-open")
	type result struct{ Reminded, AlreadyToday, NotPending int }
	told := func() int {
		return e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id
			WHERE lower(u.email) = 'asha@tenant-a.example' AND n.notification_type = 'appraisal.self_review_due'`)
	}
	team := "/api/v1/team/appraisals/reminders"
	if got := apitest.JSON[result](t, e.Do(http.MethodPost, team, asha, map[string]any{"employeeIds": []string{ashaEmployee}}), 200); got != (result{NotPending: 1}) {
		t.Fatalf("Asha appraises nobody: %+v", got)
	}
	if got := apitest.JSON[result](t, e.Do(http.MethodPost, team, mohan, map[string]any{"employeeIds": []string{ashaEmployee}}), 200); got != (result{Reminded: 1}) || told() != 1 {
		t.Fatalf("Mohan reminds Asha: %+v, told %d", got, told())
	}
	if got := apitest.JSON[result](t, e.Do(http.MethodPost, team, mohan, map[string]any{"employeeIds": []string{ashaEmployee}}), 200); got != (result{AlreadyToday: 1}) {
		t.Fatalf("once a day: %+v", got)
	}
	// HR's reminders of the people named, and of everyone, leave Asha alone today.
	remind := "/api/v1/hr/appraisal-cycles/" + ov.Cycle.Id + "/remind"
	wantCode(t, e.Do(http.MethodPost, remind, hr, map[string]any{"kind": "self_review", "employeeIds": []string{ashaEmployee}}), 409, "already_reminded", "named, already today")
	if r := e.Do(http.MethodPost, remind, hr, map[string]any{"kind": "self_review"}); r.Code != 200 && r.Code != 409 {
		t.Fatalf("everyone: %d %s", r.Code, r.Body)
	}
	if told() != 1 {
		t.Fatalf("Asha told %d times today", told())
	}
	// Tomorrow (the log cleared), HR reminds Asha by name.
	e.Exec(`DELETE FROM reminders_sent`)
	type hrResult struct {
		Reminded     int
		AlreadyToday *int
	}
	got := apitest.JSON[hrResult](t, e.Do(http.MethodPost, remind, hr, map[string]any{"kind": "self_review", "employeeIds": []string{ashaEmployee}}), 200)
	if got.Reminded != 1 || got.AlreadyToday == nil || *got.AlreadyToday != 0 || told() != 2 {
		t.Fatalf("named: %+v", got)
	}
	// Once her self-review is in, nobody reminds her of it.
	e.Exec(`DELETE FROM reminders_sent`)
	a := find(apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", asha, nil), 200), ashaEmployee)
	apitest.JSON[appraisal](t, e.Do(http.MethodPost, "/api/v1/me/appraisals/"+a.Id+"/self-review", asha, map[string]any{"selfReview": "Fictional: done."}), 200)
	if got := apitest.JSON[result](t, e.Do(http.MethodPost, team, mohan, map[string]any{"employeeIds": []string{ashaEmployee}}), 200); got != (result{NotPending: 1}) {
		t.Fatalf("submitted: %+v", got)
	}
}
