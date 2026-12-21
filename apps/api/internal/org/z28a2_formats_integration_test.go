//go:build integration

package org_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-28a2 (owner decision D-28 (3); KL-149): the registration number formats are the statutory rule
// family id_formats. The legal details show the formats in force and check against them, so a
// format the adviser sets takes effect without a release. Fictional data.
func TestLegalDetailsTakeTheRegistrationFormatsInForce(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	type withFormats struct {
		Formats map[string]string `json:"formats"`
	}
	w := e.Do(http.MethodGet, "/api/v1/organization/legal-details", s, nil)
	got := apitest.JSON[withFormats](t, w, 200)
	if got.Formats["epf"] != `^[A-Z]{5}[0-9]{10}$` || got.Formats["esi"] != `^[0-9]{17}$` || got.Formats["shops"] != `^[A-Z0-9][A-Z0-9/-]{2,29}$` {
		t.Fatalf("the default formats: %v", got.Formats)
	}
	short := legalBody(map[string]any{"epfEstablishmentCode": "KN/BNG/0012345"})
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, short, "If-Match", w.Header().Get("ETag")), 422, "the default's EPF shape")

	// The adviser sets a shorter EPF code format from 2026-01-01.
	adv := e.User(apitest.TenantA, "ids-adviser@tenant-a.example", "Ida Adviser")
	e.Grant(adv, "payroll.settings.manage", "payroll.statutory.confirm")
	a := e.SignIn("ids-adviser@tenant-a.example")
	formats := map[string]any{"epf": `^[A-Z]{5}[0-9]{7,10}$`, "esi": `^[0-9]{17}$`, "pt": `^[A-Z0-9][A-Z0-9/-]{2,29}$`,
		"lwf": `^[A-Z0-9][A-Z0-9/-]{2,29}$`, "shops": `^[A-Z0-9][A-Z0-9/-]{2,29}$`}
	version := func(rule map[string]any) map[string]any {
		return map[string]any{"effectiveFrom": "2026-01-01", "rule": rule,
			"source": map[string]any{"ref": "Adviser (fictional)", "tag": "K", "alternative": nil}, "reason": "A test of the formats"}
	}
	bad := map[string]any{}
	for k, v := range formats {
		bad[k] = v
	}
	bad["esi"] = `[0-9]{17}`
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/statutory-rules/id_formats/versions", a, version(bad)), 422, "a pattern not from ^ to $")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/statutory-rules/id_formats/versions", a, version(formats)), 201, "the adviser's formats")

	w = e.Do(http.MethodGet, "/api/v1/organization/legal-details", s, nil)
	if got := apitest.JSON[withFormats](t, w, 200); got.Formats["epf"] != `^[A-Z]{5}[0-9]{7,10}$` {
		t.Fatalf("the formats in force: %v", got.Formats)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, short, "If-Match", w.Header().Get("ETag")), 200, "the adviser's EPF shape")
	if n := e.Count(`SELECT count(*) FROM organization_legal_details WHERE tenant_id = $1 AND epf_establishment_code = 'KNBNG0012345'`, apitest.TenantA); n != 1 {
		t.Fatalf("stored: %d", n)
	}
	w = e.Do(http.MethodGet, "/api/v1/organization/legal-details", s, nil)
	long := legalBody(map[string]any{"epfEstablishmentCode": "KNBNG001"})
	r := e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, long, "If-Match", w.Header().Get("ETag"))
	apitest.Status(t, r, 422, "outside the adviser's format")
	if body := r.Body.String(); !strings.Contains(body, "in the format the payroll adviser set") {
		t.Fatalf("the message names the format: %s", body)
	}
}
