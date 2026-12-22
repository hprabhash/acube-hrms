//go:build integration

package appraisals_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-39c (KL-166, KL-168, KL-169): the employee's self-review draft, read by them alone; HR's
// sign-off after the cycle closes; the department held at the end of the period. Fictional data only.
func TestAppraisalDraftsAndClosing(t *testing.T) {
	e, hr, asha, mohan := setup(t)
	// Asha moves to Finance after the period: the cycle shows the department she held in it.
	e.Exec(`INSERT INTO departments (id, tenant_id, name) VALUES ('00000000-0000-7000-8000-0000000043f1', $1, 'Finance')`, apitest.TenantA)
	e.Exec(`UPDATE employee_positions SET effective_to = '2027-01-01' WHERE tenant_id = $1 AND employee_id = $2 AND effective_to IS NULL`, apitest.TenantA, ashaEmployee)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		VALUES ($1, $2, '2027-01-01', $3, '00000000-0000-7000-8000-0000000043f1', $4, $5)`, apitest.TenantA, ashaEmployee, headOffice, designation, mohanEmployee)
	ov := open(t, e, hr, "z39c-open")

	type draft struct{ SelfReview, SavedAt string }
	type mine struct {
		Data []struct {
			Id              string
			Employee        person
			SelfReviewDraft *draft
		}
	}
	mineNow := func() *draft {
		l := apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", asha, nil), 200)
		for _, a := range l.Data {
			if a.Employee.EmployeeId == ashaEmployee {
				return a.SelfReviewDraft
			}
		}
		t.Fatal("Asha's appraisal")
		return nil
	}
	a := find(apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", asha, nil), 200), ashaEmployee)
	path := "/api/v1/me/appraisals/" + a.Id + "/self-review-draft"
	if mineNow() != nil {
		t.Fatal("no draft yet")
	}
	apitest.Status(t, e.Do(http.MethodPut, path, asha, map[string]any{"selfReview": "  "}), 422, "a blank draft")
	d := apitest.JSON[draft](t, e.Do(http.MethodPut, path, asha, map[string]any{"selfReview": "Fictional: first thoughts"}), 200)
	if d.SelfReview != "Fictional: first thoughts" || d.SavedAt == "" {
		t.Fatalf("saved: %+v", d)
	}
	apitest.JSON[draft](t, e.Do(http.MethodPut, path, asha, map[string]any{"selfReview": "Fictional: second thoughts"}), 200)
	if got := mineNow(); got == nil || got.SelfReview != "Fictional: second thoughts" {
		t.Fatalf("Asha reads her draft: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPut, path, mohan, map[string]any{"selfReview": "Not mine"}), 404, "nobody drafts for someone else")
	type withDraft struct {
		SelfReviewDraft *draft
		Employee        person
	}
	if got := apitest.JSON[withDraft](t, e.Do(http.MethodGet, "/api/v1/hr/appraisals/"+a.Id, hr, nil), 200); got.SelfReviewDraft != nil {
		t.Fatal("HR never reads the draft")
	}

	// KL-169: the department of the period.
	type rows struct{ Appraisals []row }
	var dept *string
	for _, r := range apitest.JSON[rows](t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles/"+ov.Cycle.Id, hr, nil), 200).Appraisals {
		if r.Employee.EmployeeId == ashaEmployee {
			dept = r.Employee.Department
		}
	}
	if dept == nil || *dept == "Finance" {
		t.Fatalf("the department held in the period, not Finance: %v", dept)
	}

	// Submitting clears the draft; no draft after it.
	apitest.JSON[appraisal](t, e.Do(http.MethodPost, "/api/v1/me/appraisals/"+a.Id+"/self-review", asha, map[string]any{"selfReview": "Fictional: final"}), 200)
	if mineNow() != nil {
		t.Fatal("the draft is cleared")
	}
	wantCode(t, e.Do(http.MethodPut, path, asha, map[string]any{"selfReview": "More"}), 409, "self_review_closed", "no draft after submitting")

	// KL-168: rated, the cycle closes, HR signs off afterwards.
	apitest.JSON[appraisal](t, e.Do(http.MethodPut, "/api/v1/team/appraisals/"+a.Id+"/rating", mohan, map[string]any{"rating": 4, "comments": "Fictional: steady."}), 200)
	cur := apitest.JSON[detail](t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles/"+ov.Cycle.Id, hr, nil), 200)
	apitest.JSON[cycle](t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles/"+ov.Cycle.Id+"/close", hr, nil, "If-Match", cur.Cycle.Version), 200)
	after := apitest.JSON[detail](t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles/"+ov.Cycle.Id, hr, nil), 200)
	var canSignOff bool
	for _, r := range after.Appraisals {
		if r.Id == a.Id {
			canSignOff = r.CanSignOff
		}
	}
	if !canSignOff {
		t.Fatal("HR may still sign off a rated appraisal")
	}
	wantCode(t, e.Do(http.MethodPut, "/api/v1/team/appraisals/"+a.Id+"/rating", mohan, map[string]any{"rating": 3, "comments": "Fictional: late."}), 409, "cycle_closed", "no rating after closing")
	got := apitest.JSON[appraisal](t, e.Do(http.MethodPost, "/api/v1/hr/appraisals/"+a.Id+"/sign-off", hr, nil), 200)
	if got.Stage != "signed_off" || got.CanSignOff {
		t.Fatalf("signed off after closing: %+v", got)
	}
	mineAfter := find(apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", asha, nil), 200), ashaEmployee)
	if mineAfter.Rating == nil || mineAfter.Rating.Rating != 4 {
		t.Fatalf("Asha sees her rating: %+v", mineAfter)
	}
}
