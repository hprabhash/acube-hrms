//go:build integration

package timesheets_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type reviewSummary struct {
	Weeks []struct {
		WeekStart     string
		ApprovedHours float64
	}
	ApprovedWeeks         int
	MedianTurnaroundHours *float64
}

// UX-C-019 (D-79; Approvals.dc.html "Approved hours · last 6 weeks"): the approved hours of the
// last 6 weeks and the median turnaround, over the weeks the reviewer may see, as the week list.
func TestTimesheetReviewSummary(t *testing.T) {
	e, h, m, a := setup(t)
	empty := apitest.JSON[reviewSummary](t, e.Do(http.MethodGet, "/api/v1/timesheets/review-summary?team=true", m, nil), 200)
	if len(empty.Weeks) != 6 || empty.ApprovedWeeks != 0 || empty.MedianTurnaroundHours != nil {
		t.Fatalf("no approved weeks: %+v", empty)
	}
	for i, w := range empty.Weeks {
		d, err := time.Parse("2006-01-02", w.WeekStart)
		if err != nil || d.Weekday() != time.Monday || w.ApprovedHours != 0 || (i > 0 && w.WeekStart <= empty.Weeks[i-1].WeekStart) {
			t.Fatalf("six Mondays, oldest first: %+v", empty.Weeks)
		}
	}

	// Two weeks approved (8 h and 5.5 h), one left submitted; the turnarounds 10 h and 30 h.
	approve := func(ws string, hours float64, turnaround string) {
		apitest.JSON[entry](t, add(e, a, ws, body(ws, pos, hours, hours)), 201)
		w := apitest.JSON[tsWeek](t, e.Do(http.MethodPost, "/api/v1/me/timesheets/"+ws+"/submit", a, nil), 200)
		if turnaround == "" {
			return
		}
		ap := apitest.JSON[approval](t, e.Do(http.MethodGet, "/api/v1/approvals/requests/"+*w.ApprovalRequestID, m, nil), 200)
		apitest.JSON[approval](t, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+ap.ID+"/steps/"+ap.Steps[0].ID+"/decision", m, map[string]any{"decision": "approve"}), 200)
		e.Exec(`UPDATE approval_requests SET submitted_at = decided_at - $2::interval WHERE id = $1`, ap.ID, turnaround)
	}
	approve(empty.Weeks[2].WeekStart, 8, "10 hours")
	approve(empty.Weeks[4].WeekStart, 5.5, "30 hours")
	approve(empty.Weeks[3].WeekStart, 4, "")

	got := apitest.JSON[reviewSummary](t, e.Do(http.MethodGet, "/api/v1/timesheets/review-summary?team=true", m, nil), 200)
	hours := []float64{}
	for _, w := range got.Weeks {
		hours = append(hours, w.ApprovedHours)
	}
	if want := []float64{0, 0, 8, 0, 5.5, 0}; len(hours) != 6 || hours[2] != want[2] || hours[3] != 0 || hours[4] != want[4] || got.ApprovedWeeks != 2 {
		t.Fatalf("approved hours by week %v, weeks %d", hours, got.ApprovedWeeks)
	}
	if got.MedianTurnaroundHours == nil || *got.MedianTurnaroundHours != 20 {
		t.Fatalf("median of 10 h and 30 h: %v", got.MedianTurnaroundHours)
	}
	// HR, by its timesheets.view grant, sees the same weeks; Asha has no grant and no reports.
	// The turnaround counts only approvals the caller may read (row security on approval requests):
	// HR approved none, so it has the hours and no median.
	if hr := apitest.JSON[reviewSummary](t, e.Do(http.MethodGet, "/api/v1/timesheets/review-summary", h, nil), 200); hr.ApprovedWeeks != 2 || hr.Weeks[2].ApprovedHours != 8 || hr.MedianTurnaroundHours != nil {
		t.Fatalf("HR: %+v", hr)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/timesheets/review-summary", a, nil), 403, "no timesheets.view")
	if own := apitest.JSON[reviewSummary](t, e.Do(http.MethodGet, "/api/v1/timesheets/review-summary?team=true", a, nil), 200); own.ApprovedWeeks != 0 {
		t.Fatalf("an employee's own weeks are not their team's: %+v", own)
	}
	// Another company's reviewer sees none of it.
	b := e.User(apitest.TenantB, "hr@tenant-b.example", "HR B")
	e.Grant(b, "timesheets.view")
	if other := apitest.JSON[reviewSummary](t, e.Do(http.MethodGet, "/api/v1/timesheets/review-summary", e.SignIn("hr@tenant-b.example"), nil), 200); other.ApprovedWeeks != 0 {
		t.Fatalf("tenant B: %+v", other)
	}
}
