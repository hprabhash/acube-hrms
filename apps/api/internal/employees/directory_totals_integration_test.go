//go:build integration

package employees_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type statusCounts struct {
	Onboarding, Probation, Active, Exited int
	OnNotice                              int `json:"on_notice"`
}

type totalsPage struct {
	Data []struct {
		ID, FirstName string
		JoiningDate   *string
	}
	Page         struct{ NextCursor *string }
	Total        *int
	StatusCounts *statusCounts
}

func totals(t *testing.T, e *apitest.Env, s apitest.Session, query string) totalsPage {
	t.Helper()
	pg := apitest.JSON[totalsPage](t, e.Do(http.MethodGet, "/api/v1/employees"+query, s, nil), 200)
	if pg.Total == nil || pg.StatusCounts == nil {
		t.Fatalf("%q: no total or statusCounts: %+v", query, pg)
	}
	return pg
}

// HR-004: the directory says how many people match its filters (whatever the page), and how
// many there are of each status under the same filters without the status filter. Both count
// the rows the list itself can return: the caller's company, never another.
func TestDirectoryTotals(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	p := pune(e)
	for i, n := range []string{"Zara", "Yusuf", "Xavier"} {
		b := headOffice
		if i == 2 {
			b = p
		}
		create(t, e, s, body(n, "Last", b, nil))
	}
	e.Exec(`UPDATE employees SET status = 'on_notice' WHERE tenant_id = $1 AND first_name = 'Yusuf'`, apitest.TenantA)
	var ashaStatus string
	if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT status FROM employees WHERE id = $1`, asha).Scan(&ashaStatus); err != nil {
		t.Fatal(err)
	}
	if ashaStatus != "active" {
		t.Fatalf("fixture: Asha is %s", ashaStatus)
	}
	want := statusCounts{Probation: 2, Active: 1, OnNotice: 1}

	all := totals(t, e, s, "")
	if *all.Total != 4 || *all.StatusCounts != want {
		t.Fatalf("all: total %d, counts %+v", *all.Total, *all.StatusCounts)
	}
	// The page and the cursor do not change either figure.
	first := totals(t, e, s, "?limit=2")
	if len(first.Data) != 2 || first.Page.NextCursor == nil || *first.Total != 4 || *first.StatusCounts != want {
		t.Fatalf("first page: %d rows, total %d, counts %+v", len(first.Data), *first.Total, *first.StatusCounts)
	}
	second := totals(t, e, s, "?limit=2&cursor="+*first.Page.NextCursor)
	if len(second.Data) != 2 || *second.Total != 4 || *second.StatusCounts != want {
		t.Fatalf("second page: %d rows, total %d, counts %+v", len(second.Data), *second.Total, *second.StatusCounts)
	}
	// The status filter narrows the total, not the counts by status.
	if got := totals(t, e, s, "?status=probation"); *got.Total != 2 || len(got.Data) != 2 || *got.StatusCounts != want {
		t.Fatalf("status filter: total %d, counts %+v", *got.Total, *got.StatusCounts)
	}
	if got := totals(t, e, s, "?status=exited"); *got.Total != 0 || *got.StatusCounts != want {
		t.Fatalf("status with nobody: total %d, counts %+v", *got.Total, *got.StatusCounts)
	}
	// Every other filter narrows both.
	if got := totals(t, e, s, "?branchId="+p); *got.Total != 1 || *got.StatusCounts != (statusCounts{Probation: 1}) {
		t.Fatalf("branch filter: total %d, counts %+v", *got.Total, *got.StatusCounts)
	}
	if got := totals(t, e, s, "?departmentId="+dept+"&status=on_notice"); *got.Total != 1 || *got.StatusCounts != (statusCounts{Probation: 2, OnNotice: 1}) {
		t.Fatalf("department and status: total %d, counts %+v", *got.Total, *got.StatusCounts)
	}
	if got := totals(t, e, s, "?q=yus"); *got.Total != 1 || *got.StatusCounts != (statusCounts{OnNotice: 1}) {
		t.Fatalf("search: total %d, counts %+v", *got.Total, *got.StatusCounts)
	}

	// Another company's people are never counted, in either direction.
	e.Exec(`INSERT INTO employees (tenant_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, 'TBX-000777', 'Yusuf', 'Other', '2026-01-05', 'probation')`, apitest.TenantB)
	if got := totals(t, e, s, ""); *got.Total != 4 || *got.StatusCounts != want {
		t.Fatalf("after another company's joiner: total %d, counts %+v", *got.Total, *got.StatusCounts)
	}
	if got := totals(t, e, s, "?q=yus"); *got.Total != 1 {
		t.Fatalf("search counted another company: %d", *got.Total)
	}
	bUser := e.User(apitest.TenantB, "dir@tenant-b.example", "Dir B")
	e.Grant(bUser, "employees.directory.view")
	inB := e.Count(`SELECT count(*) FROM employees WHERE tenant_id = $1`, apitest.TenantB)
	if got := totals(t, e, e.SignIn("dir@tenant-b.example"), ""); *got.Total != inB || len(got.Data) != inB {
		t.Fatalf("company B: total %d, listed %d, has %d", *got.Total, len(got.Data), inB)
	}
}

// HR-001, HR-004: the directory carries a person's joining date only for a caller who can
// read it on that person's record (employees.records.view covering their branch today):
// everyone for an all-branch grant, the branch's people for a branch grant, nobody without it.
func TestDirectoryJoiningDate(t *testing.T) {
	e := apitest.New(t)
	s := hr(e)
	p := pune(e)
	here, _ := create(t, e, s, body("Here", "One", headOffice, nil))
	there, _ := create(t, e, s, body("There", "Two", p, nil))
	joining := func(pg totalsPage) map[string]string {
		m := map[string]string{}
		for _, x := range pg.Data {
			if x.JoiningDate != nil {
				m[x.ID] = *x.JoiningDate
			}
		}
		return m
	}
	// All branches: every row, Asha (no position today) included, as on her record.
	if got := joining(totals(t, e, s, "")); len(got) != 3 || got[here.ID] != "2026-03-02" || got[there.ID] != "2026-03-02" || got[asha] == "" {
		t.Fatalf("all-branch reader: %v", got)
	}
	// One branch: that branch's people only. The record read agrees row by row.
	viewer := e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer")
	e.GrantIn(viewer, []string{headOffice}, "employees.records.view")
	e.Grant(viewer, "employees.directory.view")
	v := e.SignIn("viewer@tenant-a.example")
	pg := totals(t, e, v, "")
	if got := joining(pg); len(got) != 1 || got[here.ID] != "2026-03-02" {
		t.Fatalf("branch reader: %v", got)
	}
	if *pg.Total != 3 || len(pg.Data) != 3 {
		t.Fatalf("branch reader's directory: total %d, listed %d", *pg.Total, len(pg.Data))
	}
	for _, x := range pg.Data {
		code := 404
		if x.JoiningDate != nil {
			code = 200
		}
		apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees/"+x.ID, v, nil), code, "record read of "+x.FirstName)
	}
	// The directory permission alone: no joining dates.
	plain := e.User(apitest.TenantA, "plain@tenant-a.example", "Plain")
	e.Grant(plain, "employees.directory.view")
	if got := joining(totals(t, e, e.SignIn("plain@tenant-a.example"), "")); len(got) != 0 {
		t.Fatalf("directory-only reader: %v", got)
	}
}
