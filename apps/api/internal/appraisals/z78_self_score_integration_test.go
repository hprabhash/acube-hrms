//go:build integration

package appraisals_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-E-409 (D-80 (14)): the employee may give themselves a score with the self-review, on the
// cycle's scale; the appraiser sees it beside the review; it never changes the rating. Fictional.
func TestAppraisalSelfScore(t *testing.T) {
	e, hr, asha, mohan := setup(t)
	open(t, e, hr, "open-self-score")
	a := find(apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", asha, nil), 200), ashaEmployee)
	if a.SelfScore != nil {
		t.Fatalf("a score before the self-review: %v", *a.SelfScore)
	}
	selfReview := "/api/v1/me/appraisals/" + a.Id + "/self-review"
	// On the cycle's scale of five.
	for _, bad := range []int{0, 6} {
		wantCode(t, e.Do(http.MethodPost, selfReview, asha, map[string]any{"selfReview": "Fictional: shipped the leave module.", "selfScore": bad}), 422, "/selfScore", "off the scale")
	}
	got := apitest.JSON[appraisal](t, e.Do(http.MethodPost, selfReview, asha, map[string]any{"selfReview": "Fictional: shipped the leave module.", "selfScore": 4}), 200)
	if got.SelfScore == nil || *got.SelfScore != 4 || got.Stage != "manager_review" {
		t.Fatalf("submitted: %+v", got)
	}
	// The appraiser sees it beside the review.
	team := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/team/appraisals", mohan, nil), 200)
	if len(team.Data) != 1 || team.Data[0].SelfScore == nil || *team.Data[0].SelfScore != 4 {
		t.Fatalf("Mohan's team: %+v", team)
	}
	// Rating differently leaves both as they are.
	r := apitest.JSON[appraisal](t, e.Do(http.MethodPut, "/api/v1/team/appraisals/"+a.Id+"/rating", mohan, map[string]any{"rating": 2, "comments": "Fictional: more to do."}), 200)
	if r.Rating == nil || r.Rating.Rating != 2 || r.SelfScore == nil || *r.SelfScore != 4 {
		t.Fatalf("rated: %+v", r)
	}
	// HR's reading of the appraisal shows it with the review.
	hd := apitest.JSON[appraisal](t, e.Do(http.MethodGet, "/api/v1/hr/appraisals/"+a.Id, hr, nil), 200)
	if hd.SelfScore == nil || *hd.SelfScore != 4 {
		t.Fatalf("HR's reading: %+v", hd)
	}
	// Written once, with the review: the database keeps it.
	if n := e.Count(`SELECT count(*) FROM appraisals WHERE id = $1 AND self_score = 4`, a.Id); n != 1 {
		t.Fatalf("stored: %d", n)
	}
}
