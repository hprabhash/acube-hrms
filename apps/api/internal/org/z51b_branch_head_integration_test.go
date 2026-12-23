//go:build integration

package org_test

// Z-51b (IMP-347; KL-72; Organisation.dc.html): the branch card's figures on the branch list, and
// the branch head set at the branch's version by an organization administrator. Fictional data.

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type branchCard struct {
	ID      string
	Version string
	Head    *struct{ ID, EmployeeCode, DisplayName string } `json:"head"`
	Summary *struct {
		ActivePeople     int  `json:"activePeople"`
		HolidaysThisYear *int `json:"holidaysThisYear"`
		GeofenceRadiusM  *int `json:"geofenceRadiusM"`
		PtRegistered     bool `json:"ptRegistered"`
	} `json:"summary"`
}

const (
	hq   = "00000000-0000-7000-8000-0000000000a2"
	asha = "00000000-0000-7000-8000-0000000000a5"
	bala = "00000000-0000-7000-8000-0000000000b5"
)

func hqCard(t *testing.T, e *apitest.Env, s apitest.Session) branchCard {
	t.Helper()
	list := apitest.JSON[struct{ Data []branchCard }](t, e.Do(http.MethodGet, "/api/v1/branches", s, nil), 200)
	for _, b := range list.Data {
		if b.ID == hq {
			return b
		}
	}
	t.Fatalf("head office not listed: %+v", list.Data)
	return branchCard{}
}

func TestZ51bBranchCardAndHead(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
	  VALUES ($1, $2, '2026-01-05', $3, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA, asha, hq)
	e.Exec(`INSERT INTO branch_geofences (tenant_id, branch_id, enabled, latitude, longitude, radius_metres) VALUES ($1, $2, true, 13.08, 80.27, 200)`, apitest.TenantA, hq)

	card := hqCard(t, e, s)
	if card.Summary == nil || card.Summary.ActivePeople != 1 || card.Summary.HolidaysThisYear != nil ||
		card.Summary.GeofenceRadiusM == nil || *card.Summary.GeofenceRadiusM != 200 || card.Summary.PtRegistered || card.Head != nil {
		t.Fatalf("card before a head: %+v", card)
	}

	path := "/api/v1/branches/" + hq + "/head"
	apitest.Status(t, e.Do(http.MethodPut, path, s, map[string]any{"employeeId": asha}), 428, "no If-Match")
	apitest.Status(t, e.Do(http.MethodPut, path, s, map[string]any{"employeeId": bala}, "If-Match", card.Version), 422, "another company's employee")
	viewer := e.User(apitest.TenantA, "viewer@tenant-a.example", "Viewer")
	e.Grant(viewer, "organization.structure.view")
	vs := e.SignIn("viewer@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPut, path, vs, map[string]any{"employeeId": asha}, "If-Match", card.Version), 403, "a viewer cannot set it")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/branches/00000000-0000-7000-8000-0000000000b2/head", s, map[string]any{"employeeId": asha}, "If-Match", card.Version), 404, "another company's branch")

	w := e.Do(http.MethodPut, path, s, map[string]any{"employeeId": asha}, "If-Match", card.Version)
	got := apitest.JSON[branchCard](t, w, 200)
	if got.Head == nil || got.Head.ID != asha || got.Head.DisplayName == "" || got.Version == card.Version {
		t.Fatalf("head set: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPut, path, s, map[string]any{"employeeId": nil}, "If-Match", card.Version), 412, "stale version")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'branch.updated' AND entity_id = $1 AND details = '{"fields": ["head"]}'::jsonb`, hq); n != 1 {
		t.Fatalf("audit rows = %d", n)
	}
	// A structure viewer sees the head and figures without reading the directory.
	if v := hqCard(t, e, vs); v.Head == nil || v.Head.ID != asha || v.Summary == nil || v.Summary.ActivePeople != 1 {
		t.Fatalf("viewer's card: %+v", v)
	}
	cleared := apitest.JSON[branchCard](t, e.Do(http.MethodPut, path, s, map[string]any{"employeeId": nil}, "If-Match", got.Version), 200)
	if cleared.Head != nil {
		t.Fatalf("head not cleared: %+v", cleared)
	}
}
