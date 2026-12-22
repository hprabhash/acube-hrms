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

// Z-39a (owner decision D-31; KL-165): who a cycle includes. The minimum service is a setting the
// cycle copies; serving notice is left out and HR adds them by hand with a reason; HR removes and
// adds back with a reason; a manager change moves an appraisal not yet rated, unless HR named the
// appraiser. Joiners are covered by db test 217. Fictional data only.

const (
	omarEmployee = "00000000-0000-7000-8000-000000003a01"
	ninaEmployee = "00000000-0000-7000-8000-000000003a02"
)

type eligibleRow struct {
	Id          string
	Employee    person
	Appraiser   *person
	Stage       string
	OnProbation bool
	OnNotice    bool
	AddedReason *string
	Removed     *struct {
		Reason string
		By     *string
	}
	CanRemove bool
}

func TestAppraisalEligibility(t *testing.T) {
	e, hr, asha, mohan := setup(t)
	// Omar serves notice; Nina joined three weeks before the period ends. Both report to Mohan.
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
		($1, $3, 'ATS-000431', 'Omar', 'O', '2024-02-01', 'on_notice'),
		($2, $3, 'ATS-000432', 'Nina', 'N', '2026-12-10', 'active')`, omarEmployee, ninaEmployee, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		SELECT $1, x, '2024-02-01', $2, $3, $4, $5 FROM unnest($6::uuid[]) x`,
		apitest.TenantA, headOffice, department, designation, mohanEmployee, []string{omarEmployee, ninaEmployee})

	// (1) The setting.
	type settings struct {
		MinServiceDays int
		Version        string
	}
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/appraisal-settings", hr, nil), 200)
	if s.MinServiceDays != 90 {
		t.Fatalf("ninety days by default: %+v", s)
	}
	body := map[string]any{"ratingLabels": []string{"Not met", "Partly met", "Met", "Exceeded", "Far exceeded"}, "selfReviewEnabled": true,
		"selfReviewDays": 14, "managerReviewDays": 14, "minServiceDays": 400}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/appraisal-settings", hr, body, "If-Match", s.Version), 422, "up to a year")

	ov := open(t, e, hr, "z39a-open")
	type cycleDetail struct {
		Cycle      struct{ MinServiceDays int }
		Counts     counts
		Appraisals []eligibleRow
	}
	read := func() cycleDetail {
		return apitest.JSON[cycleDetail](t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles/"+ov.Cycle.Id, hr, nil), 200)
	}
	rowOf := func(d cycleDetail, emp string) *eligibleRow {
		for i := range d.Appraisals {
			if d.Appraisals[i].Employee.EmployeeId == emp {
				return &d.Appraisals[i]
			}
		}
		return nil
	}
	d := read()
	if d.Cycle.MinServiceDays != 90 || rowOf(d, ashaEmployee) == nil || rowOf(d, omarEmployee) != nil || rowOf(d, ninaEmployee) != nil {
		t.Fatalf("Asha in; Omar (notice) and Nina (21 days) out: %+v", d)
	}
	total := d.Counts.Total

	// (3), (7) HR adds Omar with a reason.
	people := "/api/v1/hr/appraisal-cycles/" + ov.Cycle.Id + "/people"
	apitest.Status(t, e.Do(http.MethodPost, people, hr, map[string]any{"employeeId": omarEmployee, "reason": " "}), 422, "a reason")
	apitest.Status(t, e.Do(http.MethodPost, people, asha, map[string]any{"employeeId": omarEmployee, "reason": "Me"}), 403, "an employee does not add people")
	added := apitest.JSON[eligibleRow](t, e.Do(http.MethodPost, people, hr, map[string]any{"employeeId": omarEmployee, "reason": "Serving notice until March"}), 200)
	if !added.OnNotice || added.AddedReason == nil || *added.AddedReason != "Serving notice until March" || added.Appraiser == nil || added.Appraiser.EmployeeId != mohanEmployee || added.Stage != "self_review" {
		t.Fatalf("Omar added: %+v", added)
	}
	wantCode(t, e.Do(http.MethodPost, people, hr, map[string]any{"employeeId": omarEmployee, "reason": "Twice"}), 409, "already_included", "not twice")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'appraisal.person_added'`); n != 1 {
		t.Fatalf("audited once: %d", n)
	}

	// (7) HR removes Asha with a reason: she and Mohan no longer see it; HR does, with the reason.
	ashaRow := rowOf(read(), ashaEmployee)
	remove := "/api/v1/hr/appraisals/" + ashaRow.Id + "/remove"
	apitest.Status(t, e.Do(http.MethodPost, remove, hr, map[string]any{"reason": ""}), 422, "a reason to remove")
	gone := apitest.JSON[eligibleRow](t, e.Do(http.MethodPost, remove, hr, map[string]any{"reason": "On long leave"}), 200)
	if gone.Removed == nil || gone.Removed.Reason != "On long leave" || gone.CanRemove {
		t.Fatalf("removed: %+v", gone)
	}
	wantCode(t, e.Do(http.MethodPost, remove, hr, map[string]any{"reason": "Again"}), 409, "already_removed", "not twice")
	if l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", asha, nil), 200); find(l, ashaEmployee) != nil {
		t.Fatal("Asha no longer sees it")
	}
	if l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/team/appraisals", mohan, nil), 200); find(l, ashaEmployee) != nil {
		t.Fatal("nor does Mohan")
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/appraisals/"+ashaRow.Id+"/self-review", asha, map[string]any{"selfReview": "Mine"}), 404, "no self-review")
	if d := read(); d.Counts.Total != total || rowOf(d, ashaEmployee).Removed == nil {
		t.Fatalf("counts leave Asha out, the list keeps her: %+v", d.Counts)
	}
	back := apitest.JSON[eligibleRow](t, e.Do(http.MethodPost, people, hr, map[string]any{"employeeId": ashaEmployee, "reason": "Back early"}), 200)
	if back.Removed != nil || back.AddedReason == nil || *back.AddedReason != "Back early" {
		t.Fatalf("added back: %+v", back)
	}

	// (5) Omar's manager becomes Asha from today: the run moves his appraisal to her and tells her when
	// it waits for her rating; the change of appraiser HR made for Nina-like cases is left alone.
	e.Exec(`UPDATE employee_positions SET effective_to = current_date WHERE employee_id = $1 AND effective_to IS NULL`, omarEmployee)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id)
		VALUES ($1, $2, current_date, $3, $4, $5, $6)`, apitest.TenantA, omarEmployee, headOffice, department, designation, ashaEmployee)
	n, err := jobs.AppraisalDaily(t.Context(), e.D.Pool(t, testdb.Worker), time.Now())
	if err != nil || n < 1 {
		t.Fatalf("the run: %d %v", n, err)
	}
	if r := rowOf(read(), omarEmployee); r.Appraiser == nil || r.Appraiser.EmployeeId != ashaEmployee {
		t.Fatalf("Omar's appraisal moved to Asha: %+v", r)
	}
	if n, _ := jobs.AppraisalDaily(t.Context(), e.D.Pool(t, testdb.Worker), time.Now()); n != 0 {
		t.Fatalf("a second run changes nothing: %d", n)
	}
}
