//go:build integration

package org_test

// UX-B-026 (owner decisions D-79, D-80 (5)): job openings under recruitment.manage, kept to the
// branches the grant covers, closed and reopened but never deleted, each change audited; the branch
// card's open positions; the company's one head office. Fictional data.

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

const (
	west = "00000000-0000-7000-8000-0000000080b1"
	eng  = "00000000-0000-7000-8000-0000000000a3"
	desg = "00000000-0000-7000-8000-0000000000a4"
)

type opening struct {
	ID          string
	Title       string
	Positions   int
	Status      string
	TargetDate  *string
	ClosedAt    *string
	Version     string
	Branch      struct{ ID, Name string }
	Designation *struct{ ID, Name string }
}

type cardOpen struct {
	ID         string
	Version    string
	HeadOffice bool `json:"headOffice"`
	Summary    *struct {
		OpenPositions int `json:"openPositions"`
	} `json:"summary"`
}

func cards(t *testing.T, e *apitest.Env, s apitest.Session) map[string]cardOpen {
	t.Helper()
	out := map[string]cardOpen{}
	for _, c := range apitest.JSON[struct{ Data []cardOpen }](t, e.Do(http.MethodGet, "/api/v1/branches", s, nil), 200).Data {
		out[c.ID] = c
	}
	return out
}

func TestJobOpenings(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ($1, $2, 'W80', 'West 80')`, west, apitest.TenantA)
	hr := e.User(apitest.TenantA, "hr80@tenant-a.example", "HR 80")
	e.Grant(hr, "recruitment.manage")
	hs := e.SignIn("hr80@tenant-a.example")
	local := e.User(apitest.TenantA, "west80@tenant-a.example", "West HR 80")
	e.GrantIn(local, []string{west}, "recruitment.manage")
	ls := e.SignIn("west80@tenant-a.example")

	// Only holders: an org admin without recruitment.manage is refused.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/job-openings", s, nil), 403, "no recruitment.manage")
	body := map[string]any{"title": " Senior Engineer ", "departmentId": eng, "branchId": hq, "designationId": desg, "positions": 2, "targetDate": "2027-02-01"}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/job-openings", ls, body), 422, "the head office is outside a West grant")
	bad := map[string]any{"title": "   ", "departmentId": eng, "branchId": hq, "positions": 1}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/job-openings", hs, bad), 422, "an empty title")

	o := apitest.JSON[opening](t, e.Do(http.MethodPost, "/api/v1/job-openings", hs, body), 201)
	if o.Title != "Senior Engineer" || o.Positions != 2 || o.Status != "open" || o.TargetDate == nil || *o.TargetDate != "2027-02-01" || o.Designation == nil || o.Branch.ID != hq {
		t.Fatalf("created: %+v", o)
	}
	westOne := apitest.JSON[opening](t, e.Do(http.MethodPost, "/api/v1/job-openings", ls, map[string]any{"title": "Analyst", "departmentId": eng, "branchId": west, "positions": 1}), 201)

	// Each holder lists the openings of the branches their grant covers.
	if l := apitest.JSON[struct{ Data []opening }](t, e.Do(http.MethodGet, "/api/v1/job-openings", hs, nil), 200).Data; len(l) != 2 || l[0].ID != westOne.ID {
		t.Fatalf("all-branch list: %+v", l)
	}
	if l := apitest.JSON[struct{ Data []opening }](t, e.Do(http.MethodGet, "/api/v1/job-openings", ls, nil), 200).Data; len(l) != 1 || l[0].ID != westOne.ID {
		t.Fatalf("West list: %+v", l)
	}
	path := "/api/v1/job-openings/" + o.ID
	full := func(status string, positions int) map[string]any {
		return map[string]any{"title": "Senior Engineer", "departmentId": eng, "branchId": hq, "designationId": nil, "positions": positions, "targetDate": nil, "status": status}
	}
	apitest.Status(t, e.Do(http.MethodPut, path, ls, full("open", 3), "If-Match", o.Version), 404, "outside the West grant")

	// The branch card counts open positions, for those who read the cards.
	if c := cards(t, e, s); c[hq].Summary == nil || c[hq].Summary.OpenPositions != 2 || c[west].Summary.OpenPositions != 1 {
		t.Fatalf("cards: %+v", c)
	}
	changed := apitest.JSON[opening](t, e.Do(http.MethodPut, path, hs, full("open", 3), "If-Match", o.Version), 200)
	if changed.Positions != 3 || changed.Designation != nil || changed.TargetDate != nil || changed.Version == o.Version {
		t.Fatalf("changed: %+v", changed)
	}
	apitest.Status(t, e.Do(http.MethodPut, path, hs, full("closed", 3), "If-Match", o.Version), 412, "stale version")
	closed := apitest.JSON[opening](t, e.Do(http.MethodPut, path, hs, full("closed", 3), "If-Match", changed.Version), 200)
	if closed.Status != "closed" || closed.ClosedAt == nil {
		t.Fatalf("closed: %+v", closed)
	}
	if c := cards(t, e, s); c[hq].Summary.OpenPositions != 0 {
		t.Fatalf("a closed opening is not counted: %+v", c[hq])
	}
	if l := apitest.JSON[struct{ Data []opening }](t, e.Do(http.MethodGet, "/api/v1/job-openings?status=closed", hs, nil), 200).Data; len(l) != 1 || l[0].ID != o.ID {
		t.Fatalf("closed list: %+v", l)
	}
	reopened := apitest.JSON[opening](t, e.Do(http.MethodPut, path, hs, full("open", 3), "If-Match", closed.Version), 200)
	if reopened.Status != "open" || reopened.ClosedAt != nil {
		t.Fatalf("reopened: %+v", reopened)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'job_opening.created'`); n != 2 {
		t.Fatalf("created audits = %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'job_opening.updated' AND entity_id = $1`, o.ID); n != 3 {
		t.Fatalf("updated audits = %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'job_opening.updated' AND details ->> 'fields' = 'designation,positions,target_date'`); n != 1 {
		t.Fatal("the change names its fields")
	}
}

func TestHeadOffice(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	e.Exec(`INSERT INTO branches (id, tenant_id, code, name) VALUES ($1, $2, 'W80', 'West 80')`, west, apitest.TenantA)
	c := cards(t, e, s)
	if c[hq].HeadOffice || c[west].HeadOffice {
		t.Fatalf("no branch is marked by the migration: %+v", c)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+hq+"/head-office", s, nil), 428, "no If-Match")
	got := apitest.JSON[cardOpen](t, e.Do(http.MethodPut, "/api/v1/branches/"+hq+"/head-office", s, nil, "If-Match", c[hq].Version), 200)
	if !got.HeadOffice {
		t.Fatalf("head office: %+v", got)
	}
	moved := apitest.JSON[cardOpen](t, e.Do(http.MethodPut, "/api/v1/branches/"+west+"/head-office", s, nil, "If-Match", c[west].Version), 200)
	if c := cards(t, e, s); !moved.HeadOffice || !c[west].HeadOffice || c[hq].HeadOffice {
		t.Fatalf("one head office: %+v", c)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'branch.updated' AND details = '{"fields": ["head_office"]}'::jsonb`); n != 3 {
		t.Fatalf("audits = %d (set, then moved: the old and the new)", n)
	}
	viewer := e.User(apitest.TenantA, "viewer80@tenant-a.example", "Viewer 80")
	e.Grant(viewer, "organization.structure.view")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+hq+"/head-office", e.SignIn("viewer80@tenant-a.example"), nil, "If-Match", c[hq].Version), 403, "a viewer cannot")
	e.Exec(`UPDATE branches SET status = 'inactive' WHERE id = $1`, hq)
	c = cards(t, e, s)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/"+hq+"/head-office", s, nil, "If-Match", c[hq].Version), 409, "an inactive branch")
}
