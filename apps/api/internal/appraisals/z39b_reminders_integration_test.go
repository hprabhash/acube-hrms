//go:build integration

package appraisals_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// Z-39b (KL-166): appraisal reminders. HR reminds those a cycle waits for, once a day per kind; the
// worker reminds them the settings' days before each due date; HR covering the employee is told when
// a rating is in. Fictional data only.
func TestAppraisalReminders(t *testing.T) {
	e, hr, asha, mohan := setup(t)
	type settings struct {
		ReminderDays int
		Version      string
	}
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/appraisal-settings", hr, nil), 200)
	if s.ReminderDays != 3 {
		t.Fatalf("three days by default: %+v", s)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/appraisal-settings", hr, map[string]any{"ratingLabels": []string{"Not met", "Met", "Exceeded"},
		"selfReviewEnabled": true, "selfReviewDays": 14, "managerReviewDays": 14, "minServiceDays": 90, "reminderDays": 31}, "If-Match", s.Version), 422, "up to 30")

	ov := open(t, e, hr, "z39b-open")
	remind := "/api/v1/hr/appraisal-cycles/" + ov.Cycle.Id + "/remind"
	told := func(email, kind string) int {
		return e.Count(`SELECT count(*) FROM notifications n JOIN users u ON u.id = n.recipient_user_id WHERE lower(u.email) = $1 AND n.notification_type = $2`, email, kind)
	}
	apitest.Status(t, e.Do(http.MethodPost, remind, asha, map[string]any{"kind": "self_review"}), 403, "an employee does not remind")
	type result struct {
		Kind     string
		Reminded int
	}
	r := apitest.JSON[result](t, e.Do(http.MethodPost, remind, hr, map[string]any{"kind": "self_review"}), 200)
	if r.Reminded < 1 || told("asha@tenant-a.example", "appraisal.self_review_due") != 1 {
		t.Fatalf("Asha is reminded: %+v", r)
	}
	wantCode(t, e.Do(http.MethodPost, remind, hr, map[string]any{"kind": "self_review"}), 409, "already_reminded", "once a day")
	wantCode(t, e.Do(http.MethodPost, remind, hr, map[string]any{"kind": "rating"}), 409, "nobody_waiting", "no rating waits yet")

	// Asha writes her self-review; HR reminds Mohan.
	mine := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", asha, nil), 200)
	a := find(mine, ashaEmployee)
	apitest.JSON[appraisal](t, e.Do(http.MethodPost, "/api/v1/me/appraisals/"+a.Id+"/self-review", asha, map[string]any{"selfReview": "Fictional: shipped the module."}), 200)
	apitest.JSON[result](t, e.Do(http.MethodPost, remind, hr, map[string]any{"kind": "rating"}), 200)
	if told("mohan@tenant-a.example", "appraisal.rating_reminder") != 1 {
		t.Fatal("Mohan is reminded")
	}
	type reminded struct {
		Reminded struct {
			SelfReview, Rating, AutoSelfReview, AutoRating *string
		}
	}
	d := apitest.JSON[reminded](t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles/"+ov.Cycle.Id, hr, nil), 200)
	if d.Reminded.SelfReview == nil || d.Reminded.Rating == nil || d.Reminded.AutoRating != nil {
		t.Fatalf("the cycle shows HR's reminders: %+v", d.Reminded)
	}

	// Mohan rates: HR is told it is ready for the sign-off; Mohan is not.
	apitest.JSON[appraisal](t, e.Do(http.MethodPut, "/api/v1/team/appraisals/"+a.Id+"/rating", mohan, map[string]any{"rating": 4, "comments": "Fictional: steady."}), 200)
	if told("appraisals.hr@tenant-a.example", "appraisal.ready_for_sign_off") != 1 || told("mohan@tenant-a.example", "appraisal.ready_for_sign_off") != 0 {
		t.Fatal("HR is told the rating is in")
	}

	// The worker's automatic rating reminder, three days before ratings are due (day 60).
	if _, err := jobs.AppraisalDaily(t.Context(), e.D.Pool(t, testdb.Worker), time.Now().AddDate(0, 0, 58)); err != nil {
		t.Fatal(err)
	}
	d = apitest.JSON[reminded](t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles/"+ov.Cycle.Id, hr, nil), 200)
	if d.Reminded.AutoRating == nil {
		t.Fatalf("the automatic reminder ran: %+v", d.Reminded)
	}
}
