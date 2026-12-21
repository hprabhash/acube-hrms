//go:build integration

package org_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type legalDetails struct {
	LegalName, RegisteredAddress, Pan, Tan, Gstin, EpfEstablishmentCode, EsiEmployerCode *string
	PtRegistration, LwfRegistration, ShopsActRegistration, SignatoryName                 *string
	SignatoryDesignation                                                                 *string
	DetailsVersion                                                                       int
	Source, Version                                                                      string
	EffectiveFrom                                                                        *string
	CanChange                                                                            bool
}

// legalBody is a full replacement: every field, fictional values only.
func legalBody(over map[string]any) map[string]any {
	b := map[string]any{
		"legalName": "Fictional Example Technologies Private Limited", "registeredAddress": " No. 1, Example Road \r\n Bengaluru 560038 ",
		"pan": "aaacf 1234 e", "tan": "BLRF12345E", "gstin": "29AAACF1234E1Z3", "epfEstablishmentCode": "KN/BNG/0012345/000",
		"esiEmployerCode": "53000123450001001", "ptRegistration": "ptec/blr/000123", "lwfRegistration": nil, "shopsActRegistration": "",
		"signatoryName": "Asha A", "signatoryDesignation": "Director",
	}
	for k, v := range over {
		b[k] = v
	}
	return b
}

func pointerOf(t *testing.T, body string) string {
	t.Helper()
	var p struct {
		Errors []struct{ Pointer string }
	}
	if err := json.Unmarshal([]byte(body), &p); err != nil || len(p.Errors) == 0 {
		t.Fatalf("no field error in %s (%v)", body, err)
	}
	return p.Errors[0].Pointer
}

func str(p *string) string {
	if p == nil {
		return "<nil>"
	}
	return *p
}

// IMP-174 (item 28, BR-ORG-002): the org admin enters the legal details; identifiers are normalised
// and only their formats checked (a wrong shape is 422 on its field, never shortened); each change is
// a version, audited by field name; If-Match guards a save; a settings viewer reads, others do not.
func TestLegalDetails(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	viewer := e.User(apitest.TenantA, "ld-viewer@tenant-a.example", "Vani Viewer")
	e.Grant(viewer, "organization.settings.view")
	v := e.SignIn("ld-viewer@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")

	w := e.Do(http.MethodGet, "/api/v1/organization/legal-details", s, nil)
	first := apitest.JSON[legalDetails](t, w, 200)
	if first.LegalName != nil || first.Pan != nil || first.DetailsVersion != 1 || !strings.Contains(first.Source, "item 28") || !first.CanChange || first.EffectiveFrom != nil {
		t.Fatalf("not set yet: %+v", first)
	}
	etag := w.Header().Get("ETag")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/organization/legal-details", a, nil), 403, "an employee reads no settings")
	if got := apitest.JSON[legalDetails](t, e.Do(http.MethodGet, "/api/v1/organization/legal-details", v, nil), 200); got.CanChange {
		t.Fatal("a viewer cannot change them")
	}

	// Formats: each refusal names its field, and nothing is saved.
	for field, bad := range map[string]string{"pan": "AAACF1234", "tan": "BLR123456E", "gstin": "29AAACF1234E1X5", "epfEstablishmentCode": "KNBNG001234500",
		"esiEmployerCode": "5300012345000100", "ptRegistration": "P", "lwfRegistration": "LWF NO. 1", "shopsActRegistration": strings.Repeat("S", 31),
		"legalName": "Fictional\tName", "signatoryName": strings.Repeat("n", 121)} {
		body := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, legalBody(map[string]any{field: bad}), "If-Match", etag), 422, field)
		if p := pointerOf(t, body); p != "/"+field {
			t.Errorf("%s: pointer %q", field, p)
		}
	}
	// Z-28a (D-28 (3)): a GSTIN's check character, a PAN's holder status, and the GSTIN carrying the PAN.
	for name, over := range map[string]map[string]any{
		"check character": {"gstin": "29AAACF1234E1Z5"},
		"holder status":   {"pan": "AAADF1234E", "gstin": nil},
		"another PAN":     {"gstin": "29AAACA1234F1Z6"},
	} {
		body := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, legalBody(over), "If-Match", etag), 422, name)
		want := "/gstin"
		if over["pan"] != nil {
			want = "/pan"
		}
		if p := pointerOf(t, body); p != want {
			t.Errorf("%s: pointer %q, want %s", name, p, want)
		}
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, legalBody(map[string]any{"cin": "U72200KA2026PTC000000"}), "If-Match", etag), 422, "no other field")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, legalBody(nil)), 428, "If-Match is required")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", v, legalBody(nil), "If-Match", etag), 403, "a viewer does not change them")
	if n := e.Count(`SELECT count(*) FROM organization_legal_details WHERE tenant_id = $1 AND pan IS NOT NULL`, apitest.TenantA); n != 0 {
		t.Fatal("a refused save stored something")
	}

	// Saved, normalised: identifiers upper-cased without spaces or separators, the address trimmed per line, blanks cleared.
	w = e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, legalBody(nil), "If-Match", etag)
	got := apitest.JSON[legalDetails](t, w, 200)
	if str(got.Pan) != "AAACF1234E" || str(got.EpfEstablishmentCode) != "KNBNG0012345000" || str(got.PtRegistration) != "PTEC/BLR/000123" ||
		str(got.RegisteredAddress) != "No. 1, Example Road\nBengaluru 560038" || got.LwfRegistration != nil || got.ShopsActRegistration != nil ||
		got.DetailsVersion != 2 || got.Source != "Company setting" || got.EffectiveFrom == nil {
		t.Fatalf("saved: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, legalBody(map[string]any{"tan": "BLRF54321E"}), "If-Match", etag), 412, "stale If-Match")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'organization.legal_details_updated' AND tenant_id = $1
		AND details->>'fields' = 'legalName,registeredAddress,pan,tan,gstin,epfEstablishmentCode,esiEmployerCode,ptRegistration,signatoryName,signatoryDesignation'`, apitest.TenantA); n != 1 {
		t.Fatalf("%d audit rows naming the fields", n)
	}
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE tenant_id = $1 AND area = 'legal_details'`, apitest.TenantA); n != 2 {
		t.Fatalf("%d versions", n)
	}
	// The same values again: no new version and no audit.
	etag = w.Header().Get("ETag")
	w = e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, legalBody(nil), "If-Match", etag)
	if same := apitest.JSON[legalDetails](t, w, 200); same.DetailsVersion != 2 || w.Header().Get("ETag") != etag {
		t.Fatalf("unchanged: %+v", same)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'organization.legal_details_updated'`); n != 1 {
		t.Fatalf("%d audit rows after an unchanged save", n)
	}
	// Cleared again: null prints as Not set.
	cleared := apitest.JSON[legalDetails](t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, legalBody(map[string]any{"gstin": nil}), "If-Match", etag), 200)
	if cleared.Gstin != nil || cleared.DetailsVersion != 3 {
		t.Fatalf("cleared: %+v", cleared)
	}
	// Another company sees none of it.
	e.Grant(e.User(apitest.TenantB, "orgadmin@tenant-b.example", "Org Admin B"), "organization.settings.view", "organization.settings.manage")
	if theirs := apitest.JSON[legalDetails](t, e.Do(http.MethodGet, "/api/v1/organization/legal-details", e.SignIn("orgadmin@tenant-b.example"), nil), 200); theirs.Pan != nil || theirs.LegalName != nil {
		t.Fatalf("Tenant B sees %+v", theirs)
	}
}

// The lock: an org admin locks the area with a reason, and a save is 409 setting_locked until unlocked;
// a branch-scoped settings manager never changes the company's details.
func TestLegalDetailsLock(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	branch := e.User(apitest.TenantA, "ld-branch@tenant-a.example", "Bala Branch")
	e.GrantIn(branch, []string{"00000000-0000-7000-8000-0000000000a2"}, "organization.settings.view", "organization.settings.manage")
	b := e.SignIn("ld-branch@tenant-a.example")
	w := e.Do(http.MethodGet, "/api/v1/organization/legal-details", b, nil)
	if got := apitest.JSON[legalDetails](t, w, 200); got.CanChange {
		t.Fatal("a branch-scoped manager cannot change the company's details")
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", b, legalBody(nil), "If-Match", w.Header().Get("ETag")), 403, "branch scope")

	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/legal_details/lock", s, map[string]any{"reason": "Auditor checking the registrations"}), 200, "locked")
	cur := e.Do(http.MethodGet, "/api/v1/organization/legal-details", s, nil)
	if body := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, legalBody(nil), "If-Match", cur.Header().Get("ETag")), 409, "locked"); !strings.Contains(body, "setting_locked") {
		t.Fatal(body)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/legal_details/unlock", s, map[string]any{"reason": "Audit done"}), 200, "unlocked")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details", s, legalBody(nil), "If-Match", cur.Header().Get("ETag")), 200, "saved once unlocked")
}
