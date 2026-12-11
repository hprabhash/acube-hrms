//go:build integration

package projects_test

import (
	"encoding/base64"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

const (
	headOffice = "00000000-0000-7000-8000-0000000000a2"
	asha       = "00000000-0000-7000-8000-0000000000a5" // Asha A's employee record, linked to her account
)

type ref struct{ ID, Code, Name string }
type client struct {
	ID, Code, Name, Status, Version string
}
type project struct {
	ID, Code, Name, Status, Version, StartDate string
	Description                                *string
	EstimatedHours                             *string
	EndDate                                    *string
	Billable                                   bool
	Client                                     ref
	Manager                                    *struct{ ID, EmployeeCode, DisplayName string }
}
type assignment struct {
	ID, StartDate, AllocationPercent, Version string
	EndDate, RoleOnProject                    *string
	Billable                                  bool
	Project                                   ref
	Employee                                  struct{ ID, EmployeeCode, DisplayName string }
}
type page[T any] struct {
	Data []T
	Page struct {
		Limit      int
		NextCursor *string
	}
}
type money struct{ Amount, Currency string }
type rate struct {
	ID, EffectiveFrom string
	EffectiveTo       *string
	HourlyRate        money
}

// admin signs in an all-branch holder of every project and billing permission.
func admin(e *apitest.Env) apitest.Session {
	u := e.User(apitest.TenantA, "projects@tenant-a.example", "Projects Admin")
	e.Grant(u, "projects.master.view", "projects.master.manage", "projects.assignments.view", "projects.assignments.manage",
		"projects.billing.view", "projects.billing.manage")
	return e.SignIn("projects@tenant-a.example")
}

func newClient(t *testing.T, e *apitest.Env, s apitest.Session, code string) client {
	t.Helper()
	return apitest.JSON[client](t, e.Do(http.MethodPost, "/api/v1/clients", s, map[string]any{"code": code, "name": "Client " + code}), 201)
}

func newProject(t *testing.T, e *apitest.Env, s apitest.Session, body map[string]any) (project, *http.Response) {
	t.Helper()
	w := e.Do(http.MethodPost, "/api/v1/projects", s, body)
	return apitest.JSON[project](t, w, 201), w.Result()
}

// PRJ-001, PRJ-002: clients and projects, codes unique, audited, versioned; never deleted.
func TestClientsAndProjects(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	c := newClient(t, e, s, "ACME")
	if c.Status != "active" || c.Version == "" {
		t.Fatalf("%+v", c)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/clients", s, map[string]any{"code": "ACME", "name": "Again"}), 409, "duplicate code")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/clients", s, map[string]any{"code": "bad code", "name": "X"}), 422, "code format")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/clients", s, map[string]any{"code": "OK1", "name": "  "}), 422, "blank name")
	c2 := apitest.JSON[client](t, e.Do(http.MethodPatch, "/api/v1/clients/"+c.ID, s, map[string]any{"name": "Acme Corp"}, "If-Match", c.Version), 200)
	if c2.Name != "Acme Corp" || c2.Code != "ACME" {
		t.Fatalf("%+v", c2)
	}
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/clients/"+c.ID, s, map[string]any{"name": "Stale"}, "If-Match", c.Version), 412, "stale")
	l := apitest.JSON[page[client]](t, e.Do(http.MethodGet, "/api/v1/clients", s, nil), 200)
	if len(l.Data) != 1 || l.Data[0].Name != "Acme Corp" {
		t.Fatalf("%+v", l)
	}

	p, res := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "WEB", "name": "Website", "startDate": "2026-05-01"})
	if p.Billable || p.Client.Code != "ACME" || p.Status != "active" || res.Header.Get("ETag") != p.Version || p.Manager != nil {
		t.Fatalf("new projects are not billable unless stated: %+v", p)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/projects", s, map[string]any{"clientId": c.ID, "code": "WEB", "name": "Again", "startDate": "2026-05-01"}), 409, "duplicate project code")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/projects", s, map[string]any{"clientId": c.ID, "code": "P2", "name": "X", "startDate": "2026-05-01", "endDate": "2026-04-01"}), 422, "ends before it starts")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/projects", s, map[string]any{"clientId": c.ID, "code": "P2", "name": "X", "startDate": "2026-05-01", "estimatedHours": "1.234"}), 422, "hours format")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/projects", s, map[string]any{"clientId": "00000000-0000-7000-8000-00000000ffff", "code": "P2", "name": "X", "startDate": "2026-05-01"}), 422, "unknown client")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/projects", s, map[string]any{"clientId": c.ID, "code": "P2", "name": "X", "startDate": "2026-05-01", "managerEmployeeId": "00000000-0000-7000-8000-0000000000b5"}), 422, "another company's employee")

	p2 := apitest.JSON[project](t, e.Do(http.MethodPatch, "/api/v1/projects/"+p.ID, s,
		map[string]any{"status": "on_hold", "billable": true, "managerEmployeeId": asha, "estimatedHours": "120.5", "description": "Rebuild"}, "If-Match", p.Version), 200)
	if p2.Status != "on_hold" || !p2.Billable || p2.Manager == nil || p2.Manager.EmployeeCode != "ATS-000001" || p2.EstimatedHours == nil || *p2.EstimatedHours != "120.50" {
		t.Fatalf("%+v", p2)
	}
	p3 := apitest.JSON[project](t, e.Do(http.MethodPatch, "/api/v1/projects/"+p.ID, s, map[string]any{"description": nil}, "If-Match", p2.Version), 200)
	if p3.Description != nil || p3.Manager == nil {
		t.Fatalf("null clears only the field sent: %+v", p3)
	}
	got := apitest.JSON[project](t, e.Do(http.MethodGet, "/api/v1/projects/"+p.ID, s, nil), 200)
	if got.Version != p3.Version {
		t.Fatal("version")
	}
	newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "APP", "name": "App", "startDate": "2026-06-01", "billable": true})
	lp := apitest.JSON[page[project]](t, e.Do(http.MethodGet, "/api/v1/projects?sort=-code&limit=1", s, nil), 200)
	if len(lp.Data) != 1 || lp.Data[0].Code != "WEB" || lp.Page.NextCursor == nil {
		t.Fatalf("%+v", lp)
	}
	lp = apitest.JSON[page[project]](t, e.Do(http.MethodGet, "/api/v1/projects?sort=-code&limit=1&cursor="+*lp.Page.NextCursor, s, nil), 200)
	if len(lp.Data) != 1 || lp.Data[0].Code != "APP" {
		t.Fatalf("%+v", lp)
	}
	// A cursor that decodes but names no record id, or no date for a date sort, is a 422.
	for _, c := range []string{`{"s":"code","k":"A","i":"x"}`, `{"s":"startDate","k":"soon","i":"00000000-0000-7000-8000-000000000001"}`} {
		q := "sort=code"
		if strings.Contains(c, "startDate") {
			q = "sort=startDate"
		}
		apitest.Status(t, e.Do(http.MethodGet, "/api/v1/projects?"+q+"&cursor="+base64.RawURLEncoding.EncodeToString([]byte(c)), s, nil), 422, "bad cursor "+c)
	}
	lp = apitest.JSON[page[project]](t, e.Do(http.MethodGet, "/api/v1/projects?status=on_hold", s, nil), 200)
	if len(lp.Data) != 1 || lp.Data[0].Code != "WEB" {
		t.Fatalf("%+v", lp)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('client.created','client.updated','project.created','project.updated')`); n != 6 {
		t.Fatalf("audit %d", n)
	}

	// Without the permission: 403. Another company's project: 404.
	asha := e.SignIn("asha@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/projects", asha, nil), 403, "no permission")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/projects/00000000-0000-7000-8000-0000000000b8", s, nil), 404, "other company")
}

// Project scope (IMP-064): a branch-limited grant covers the projects the caller manages;
// clients need all scope.
func TestProjectScope(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	c := newClient(t, e, s, "ACME")
	mine, _ := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "MINE", "name": "Mine", "startDate": "2026-05-01", "managerEmployeeId": asha})
	other, _ := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "OTHER", "name": "Other", "startDate": "2026-05-01"})

	e.GrantIn("00000000-0000-7000-8000-0000000000a1", []string{headOffice}, "projects.master.view", "projects.master.manage", "projects.assignments.view", "projects.assignments.manage")
	pm := e.SignIn("asha@tenant-a.example")
	l := apitest.JSON[page[project]](t, e.Do(http.MethodGet, "/api/v1/projects", pm, nil), 200)
	if len(l.Data) != 1 || l.Data[0].Code != "MINE" {
		t.Fatalf("project scope lists the projects it manages: %+v", l)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/projects/"+other.ID, pm, nil), 404, "another project")
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/projects/"+other.ID, pm, map[string]any{"name": "X"}, "If-Match", other.Version), 404, "change another project")
	apitest.JSON[project](t, e.Do(http.MethodPatch, "/api/v1/projects/"+mine.ID, pm, map[string]any{"name": "Mine 2"}, "If-Match", mine.Version), 200)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/clients", pm, map[string]any{"code": "NEW", "name": "New"}), 403, "clients need all scope")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/projects", pm, map[string]any{"clientId": c.ID, "code": "N1", "name": "N", "startDate": "2026-05-01"}), 403, "a project it would not manage")
	apitest.JSON[project](t, e.Do(http.MethodPost, "/api/v1/projects", pm, map[string]any{"clientId": c.ID, "code": "N2", "name": "N", "startDate": "2026-05-01", "managerEmployeeId": asha}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/projects/"+other.ID+"/assignments", pm, map[string]any{"employeeId": asha, "startDate": "2026-05-01", "allocationPercent": "50", "billable": false}), 404, "assign on another project")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/projects/"+mine.ID+"/assignments", pm, map[string]any{"employeeId": asha, "startDate": "2026-05-01", "allocationPercent": "50", "billable": false}), 201, "assign on its project")
	cl := apitest.JSON[page[client]](t, e.Do(http.MethodGet, "/api/v1/clients", pm, nil), 200)
	if len(cl.Data) != 1 {
		t.Fatal("project scope still lists clients, to choose one for a project")
	}
}

// PRJ-003, PRJ-004: assignments, billable stated, no overlaps, my projects.
func TestAssignments(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	c := newClient(t, e, s, "ACME")
	p, _ := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "WEB", "name": "Website", "startDate": "2026-05-01", "billable": true})
	path := "/api/v1/projects/" + p.ID + "/assignments"
	apitest.Status(t, e.Do(http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2026-05-01", "allocationPercent": "50"}), 422, "billable required")
	apitest.Status(t, e.Do(http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2026-05-01", "allocationPercent": "120", "billable": true}), 422, "over 100")
	apitest.Status(t, e.Do(http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2026-05-01", "allocationPercent": "0", "billable": true}), 422, "zero")
	apitest.Status(t, e.Do(http.MethodPost, path, s, map[string]any{"employeeId": "00000000-0000-7000-8000-0000000000b5", "startDate": "2026-05-01", "allocationPercent": "50", "billable": true}), 422, "another company's employee")
	w := e.Do(http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2026-05-01", "endDate": "2026-08-31", "allocationPercent": "50", "billable": true, "roleOnProject": "Developer"})
	a := apitest.JSON[assignment](t, w, 201)
	if a.AllocationPercent != "50.00" || a.Employee.EmployeeCode != "ATS-000001" || a.Project.Code != "WEB" || w.Header().Get("Location") == "" {
		t.Fatalf("%+v", a)
	}
	apitest.Status(t, e.Do(http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2026-08-01", "allocationPercent": "25", "billable": true}), 409, "overlap")
	a2 := apitest.JSON[assignment](t, e.Do(http.MethodPatch, path+"/"+a.ID, s, map[string]any{"endDate": nil, "allocationPercent": "75.5", "roleOnProject": nil}, "If-Match", a.Version), 200)
	if a2.EndDate != nil || a2.AllocationPercent != "75.50" || a2.RoleOnProject != nil {
		t.Fatalf("%+v", a2)
	}
	apitest.Status(t, e.Do(http.MethodPatch, path+"/"+a.ID, s, map[string]any{"endDate": "2026-04-01"}, "If-Match", a2.Version), 422, "ends before it starts")
	on := apitest.JSON[page[assignment]](t, e.Do(http.MethodGet, path+"?onDate=2026-04-30", s, nil), 200)
	if len(on.Data) != 0 {
		t.Fatal("onDate")
	}
	all := apitest.JSON[page[assignment]](t, e.Do(http.MethodGet, path, s, nil), 200)
	if len(all.Data) != 1 || all.Data[0].Version != a2.Version {
		t.Fatalf("%+v", all)
	}
	if strings.Contains(e.Do(http.MethodGet, path, s, nil).Body.String(), "rate") {
		t.Fatal("assignments never carry rates")
	}

	// My projects: Asha sees her own assignment with no permission at all.
	me := e.SignIn("asha@tenant-a.example")
	mine := apitest.JSON[page[assignment]](t, e.Do(http.MethodGet, "/api/v1/me/assignments", me, nil), 200)
	if len(mine.Data) != 1 || mine.Data[0].Project.Code != "WEB" {
		t.Fatalf("%+v", mine)
	}
	apitest.Status(t, e.Do(http.MethodGet, path, me, nil), 403, "no assignments permission")
	if l := apitest.JSON[page[assignment]](t, e.Do(http.MethodGet, "/api/v1/me/assignments", s, nil), 200); len(l.Data) != 0 {
		t.Fatal("no employee record, no assignments")
	}
}

// BR-PRJ-001: rates only for all-scope billing holders, effective-dated, never on
// non-billable work; missing rates listed.
func TestBillingRates(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	c := newClient(t, e, s, "ACME")
	p, _ := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "WEB", "name": "Website", "startDate": "2026-05-01", "billable": true})
	path := "/api/v1/projects/" + p.ID + "/assignments"
	a := apitest.JSON[assignment](t, e.Do(http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2026-05-01", "allocationPercent": "50", "billable": true}), 201)
	rates := path + "/" + a.ID + "/billing/rates"

	missing := apitest.JSON[struct {
		Data []struct{ AssignmentID string }
	}](t, e.Do(http.MethodGet, "/api/v1/billing/assignments-without-rate?onDate=2026-06-01", s, nil), 200)
	if len(missing.Data) != 1 || missing.Data[0].AssignmentID != a.ID {
		t.Fatalf("%+v", missing)
	}
	apitest.Status(t, e.Do(http.MethodPost, rates, s, map[string]any{"effectiveFrom": "2026-05-01", "hourlyRate": map[string]any{"amount": "0", "currency": "INR"}}), 422, "zero rate")
	apitest.Status(t, e.Do(http.MethodPost, rates, s, map[string]any{"effectiveFrom": "2026-05-01", "hourlyRate": map[string]any{"amount": "10", "currency": "inr"}}), 422, "currency")
	r1 := apitest.JSON[rate](t, e.Do(http.MethodPost, rates, s, map[string]any{"effectiveFrom": "2026-05-01", "hourlyRate": map[string]any{"amount": "1500", "currency": "INR"}}), 201)
	if r1.HourlyRate.Amount != "1500.00" || r1.EffectiveTo != nil {
		t.Fatalf("%+v", r1)
	}
	apitest.JSON[rate](t, e.Do(http.MethodPost, rates, s, map[string]any{"effectiveFrom": "2026-10-01", "hourlyRate": map[string]any{"amount": "1800.00", "currency": "INR"}}), 201)
	apitest.Status(t, e.Do(http.MethodPost, rates, s, map[string]any{"effectiveFrom": "2026-08-01", "hourlyRate": map[string]any{"amount": "1600", "currency": "INR"}}), 409, "before the open rate")
	h := apitest.JSON[struct{ Data []rate }](t, e.Do(http.MethodGet, rates, s, nil), 200)
	if len(h.Data) != 2 || h.Data[0].EffectiveFrom != "2026-10-01" || h.Data[1].EffectiveTo == nil || *h.Data[1].EffectiveTo != "2026-10-01" {
		t.Fatalf("newest first, the old one ended: %+v", h)
	}
	on := apitest.JSON[struct {
		OnDate string
		Data   []struct {
			AssignmentID string
			HourlyRate   *money
		}
	}](t, e.Do(http.MethodGet, "/api/v1/projects/"+p.ID+"/billing/rates?onDate=2026-06-01", s, nil), 200)
	if len(on.Data) != 1 || on.Data[0].HourlyRate == nil || on.Data[0].HourlyRate.Amount != "1500.00" {
		t.Fatalf("%+v", on)
	}
	if m := apitest.JSON[struct{ Data []any }](t, e.Do(http.MethodGet, "/api/v1/billing/assignments-without-rate?onDate=2026-06-01", s, nil), 200); len(m.Data) != 0 {
		t.Fatal("rate now set")
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'project.billing_rate_set'`); n != 2 {
		t.Fatalf("audit %d", n)
	}

	// Non-billable work never gets a rate.
	p2, _ := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "APP", "name": "App", "startDate": "2026-05-01", "billable": true})
	path2 := "/api/v1/projects/" + p2.ID + "/assignments"
	nb := apitest.JSON[assignment](t, e.Do(http.MethodPost, path2, s, map[string]any{"employeeId": asha, "startDate": "2026-05-01", "allocationPercent": "50", "billable": false}), 201)
	apitest.Status(t, e.Do(http.MethodPost, path2+"/"+nb.ID+"/billing/rates", s, map[string]any{"effectiveFrom": "2026-05-01", "hourlyRate": map[string]any{"amount": "10", "currency": "INR"}}), 409, "not billable")

	// A branch-limited billing grant, or none: 403.
	u := e.User(apitest.TenantA, "fin@tenant-a.example", "Finance")
	e.GrantIn(u, []string{headOffice}, "projects.billing.view", "projects.billing.manage")
	f := e.SignIn("fin@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, rates, f, nil), 403, "branch-limited billing view")
	apitest.Status(t, e.Do(http.MethodPost, rates, f, map[string]any{"effectiveFrom": "2027-01-01", "hourlyRate": map[string]any{"amount": "10", "currency": "INR"}}), 403, "branch-limited billing manage")
	apitest.Status(t, e.Do(http.MethodGet, rates, e.SignIn("asha@tenant-a.example"), nil), 403, "no billing permission")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/projects/"+p.ID+"/assignments/00000000-0000-7000-8000-0000000000b9/billing/rates", s, nil), 404, "another company's assignment")
}
