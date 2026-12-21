//go:build integration

package org_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-28b (owner decision D-28 (4)): the org admin records PT, LWF and Shops Act registrations per
// branch with the legal details; each number has the format in force; only the company's branches;
// a PUT without them keeps them; a change is a new version, audited by field name. Fictional data.
func TestBranchRegistrations(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	const hq, otherTenant = "00000000-0000-7000-8000-0000000000a2", "00000000-0000-7000-8000-0000000000b2"
	type branchReg struct {
		BranchID, BranchCode, BranchName                      string
		PtRegistration, LwfRegistration, ShopsActRegistration *string
	}
	type withBranches struct {
		DetailsVersion      int
		BranchRegistrations []branchReg
	}
	get := func() (withBranches, string) {
		w := e.Do(http.MethodGet, "/api/v1/organization/legal-details", s, nil)
		return apitest.JSON[withBranches](t, w, 200), w.Header().Get("ETag")
	}
	d, etag := get()
	if len(d.BranchRegistrations) != 1 || d.BranchRegistrations[0].BranchID != hq || d.BranchRegistrations[0].BranchCode != "HQ" ||
		d.BranchRegistrations[0].PtRegistration != nil {
		t.Fatalf("every branch, none recorded: %+v", d.BranchRegistrations)
	}
	put := func(regs []map[string]any, etag string) *httptest.ResponseRecorder {
		b := legalBody(nil)
		if regs != nil {
			b["branchRegistrations"] = regs
		}
		return e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, b, "If-Match", etag)
	}
	reg := func(id string, pt any) map[string]any {
		return map[string]any{"branchId": id, "ptRegistration": pt, "lwfRegistration": nil, "shopsActRegistration": " se 12 "}
	}
	apitest.Status(t, put([]map[string]any{reg(hq, "PT#1")}, etag), 422, "a PT number the format refuses")
	apitest.Status(t, put([]map[string]any{reg(otherTenant, "PTEC/HQ/2")}, etag), 422, "another company's branch")
	apitest.Status(t, put([]map[string]any{reg(hq, "PTEC/HQ/2"), reg(hq, "PTEC/HQ/3")}, etag), 422, "a branch twice")
	w := put([]map[string]any{reg(hq, "ptec/hq/2")}, etag)
	apitest.Status(t, w, 200, "saved")
	d, etag = get()
	if r := d.BranchRegistrations[0]; r.PtRegistration == nil || *r.PtRegistration != "PTEC/HQ/2" || r.ShopsActRegistration == nil || *r.ShopsActRegistration != "SE12" || r.LwfRegistration != nil {
		t.Fatalf("normalised and stored: %+v", r)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'organization.legal_details_updated' AND details->>'fields' LIKE '%branchRegistrations%'`); n != 1 {
		t.Fatalf("the audit names the field: %d", n)
	}
	before := d.DetailsVersion
	apitest.Status(t, put(nil, etag), 200, "left out")
	if d, _ = get(); d.BranchRegistrations[0].PtRegistration == nil || d.DetailsVersion != before {
		t.Fatalf("a PUT without them keeps them, and changes nothing: %+v", d)
	}
	_, etag = get()
	apitest.Status(t, put([]map[string]any{}, etag), 200, "cleared")
	if d, _ = get(); d.BranchRegistrations[0].PtRegistration != nil {
		t.Fatal("cleared")
	}
}
