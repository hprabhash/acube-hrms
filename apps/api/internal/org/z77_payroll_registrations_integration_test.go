//go:build integration

package org_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// D-77 (UX-D-028; PayrollSettings.dc.html statutory registrations): a payroll settings manager reads
// the company's legal details, the registrations payslips and filings print, without being able to
// change them; anyone else without an organisation settings permission is still refused.
func TestLegalDetailsForPayrollSettings(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	w := e.Do(http.MethodGet, "/api/v1/organization/legal-details", s, nil)
	apitest.JSON[legalDetails](t, w, 200)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, legalBody(nil), "If-Match", w.Header().Get("ETag")), 200, "the admin enters them")

	pm := e.User(apitest.TenantA, "ld-payroll@tenant-a.example", "Pavan Payroll")
	e.Grant(pm, "payroll.settings.manage")
	p := e.SignIn("ld-payroll@tenant-a.example")
	r := e.Do(http.MethodGet, "/api/v1/organization/legal-details", p, nil)
	got := apitest.JSON[legalDetails](t, r, 200)
	if got.CanChange || got.EpfEstablishmentCode == nil || *got.EpfEstablishmentCode != "KNBNG0012345000" || got.Pan == nil || *got.Pan != "AAACF1234E" || got.LwfRegistration != nil {
		t.Fatalf("a payroll settings manager reads the registrations, read-only: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", p, legalBody(map[string]any{"ptRegistration": "PTEC/BLR/000999"}), "If-Match", r.Header().Get("ETag")), 403, "and changes nothing")

	clerk := e.User(apitest.TenantA, "ld-clerk@tenant-a.example", "Cheran Clerk")
	e.Grant(clerk, "payroll.runs.view")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/organization/legal-details", e.SignIn("ld-clerk@tenant-a.example"), nil), 403, "another payroll permission reads nothing")
}
