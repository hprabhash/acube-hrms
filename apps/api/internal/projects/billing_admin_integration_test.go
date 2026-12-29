//go:build integration

package projects_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// BR-PRJ-001: setting a rate needs the billing permission only, as the standard organization admin
// has it: not also the permission to change assignments.
func TestBillingRateWithoutAssignmentPermission(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	c := newClient(t, e, s, "NBNK")
	p, _ := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": "PORTAL", "name": "Portal", "startDate": "2026-05-01", "billable": true})
	path := "/api/v1/projects/" + p.ID + "/assignments"
	a := apitest.JSON[assignment](t, e.Do(http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2026-05-01", "allocationPercent": "50", "billable": true}), 201)
	e.Grant(e.User(apitest.TenantA, "orgadmin@tenant-a.example", "Organization admin"), "projects.billing.view", "projects.billing.manage")
	o := e.SignIn("orgadmin@tenant-a.example")
	rates := path + "/" + a.ID + "/billing/rates"
	for _, from := range []string{"2026-05-01", "2026-06-01"} { // the first, then one that ends it
		apitest.Status(t, e.Do(http.MethodPost, rates, o, map[string]any{"effectiveFrom": from, "hourlyRate": map[string]any{"amount": "1500", "currency": "INR"}}), 201, "a rate from "+from)
	}
	if l := apitest.JSON[page[rate]](t, e.Do(http.MethodGet, rates, o, nil), 200); len(l.Data) != 2 || l.Data[1].EffectiveTo == nil {
		t.Fatalf("rates: %+v", l.Data)
	}
}

// A rate set while the assignment is being made non-billable waits for that change, then is refused:
// no open rate stays on it (00191, 00293).
func TestBillingRateWhileMadeUnbillable(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	c := newClient(t, e, s, "NBNK")
	for table, code := range map[string]string{"project_assignments": "ONE", "projects": "TWO"} {
		p, _ := newProject(t, e, s, map[string]any{"clientId": c.ID, "code": code, "name": code, "startDate": "2026-05-01", "billable": true})
		path := "/api/v1/projects/" + p.ID + "/assignments"
		a := apitest.JSON[assignment](t, e.Do(http.MethodPost, path, s, map[string]any{"employeeId": asha, "startDate": "2026-05-01", "allocationPercent": "50", "billable": true}), 201)
		id := a.ID
		if table == "projects" {
			id = p.ID
		}
		tx, err := e.D.Owner(t).Begin(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(t.Context()) //nolint:errcheck
		if _, err := tx.Exec(t.Context(), `UPDATE `+table+` SET billable = false WHERE id = $1`, id); err != nil {
			t.Fatal(err)
		}
		answered := make(chan *httptest.ResponseRecorder, 1)
		go func() {
			answered <- e.Do(http.MethodPost, path+"/"+a.ID+"/billing/rates", s, map[string]any{"effectiveFrom": "2026-05-01", "hourlyRate": map[string]any{"amount": "1500", "currency": "INR"}})
		}()
		early := false
		select {
		case w := <-answered:
			early = true
			t.Errorf("%s: the rate did not wait: %d", table, w.Code)
		case <-time.After(700 * time.Millisecond):
		}
		if err := tx.Commit(t.Context()); err != nil {
			t.Fatal(err)
		}
		if !early {
			if w := <-answered; w.Code != http.StatusConflict {
				t.Errorf("%s: answered %d, want 409", table, w.Code)
			}
		}
		if n := e.Count(`SELECT count(*) FROM project_assignment_rates WHERE project_assignment_id = $1 AND effective_to IS NULL`, a.ID); n != 0 {
			t.Errorf("%s: %d open rates", table, n)
		}
	}
}
