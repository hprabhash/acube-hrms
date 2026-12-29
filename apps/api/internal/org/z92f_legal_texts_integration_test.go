//go:build integration

package org_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type legalTexts struct {
	PrivacyText, AcceptableUseText *string
	Source, Version                string
	EffectiveFrom                  *string
	CanEdit                        bool
}

// Z-92f (owner decision D-48; KL-100): the company's Privacy and Acceptable use texts. Everyone
// signed in reads them: the privacy text starts as the provisional notice supplied with the
// product (D-84, migration 00289), the acceptable use text is null until supplied; an org admin
// for all branches changes them with
// If-Match; blank clears; each change is a version, audited without the text; a lock stops it;
// another company never sees them.
func TestLegalTexts(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	a := e.SignIn("asha@tenant-a.example")
	path := "/api/v1/legal-texts"

	first := apitest.JSON[legalTexts](t, e.Do(http.MethodGet, path, a, nil), 200)
	if first.PrivacyText == nil || !strings.HasPrefix(*first.PrivacyText, "Privacy notice\n\nThis is a provisional notice supplied with ACUBE HRMS.") ||
		first.AcceptableUseText != nil || first.CanEdit || !strings.HasPrefix(first.Source, "Provisional privacy notice supplied with ACUBE HRMS (D-84") || first.EffectiveFrom != nil {
		t.Fatalf("the provisional notice, and no acceptable use text yet: %+v", first)
	}
	provisional := *first.PrivacyText
	apitest.Status(t, e.Do(http.MethodPut, path, a, map[string]any{"privacyText": "Ours", "acceptableUseText": nil}, "If-Match", first.Version), 403, "an employee changes nothing")
	cur := apitest.JSON[legalTexts](t, e.Do(http.MethodGet, path, s, nil), 200)
	if !cur.CanEdit {
		t.Fatal("the org admin may edit")
	}
	apitest.Status(t, e.Do(http.MethodPut, path, s, map[string]any{"privacyText": strings.Repeat("x", 20001), "acceptableUseText": nil}, "If-Match", cur.Version), 422, "too long")
	apitest.Status(t, e.Do(http.MethodPut, path, s, map[string]any{"privacyText": "Ours", "acceptableUseText": nil}), 428, "If-Match is needed")

	saved := apitest.JSON[legalTexts](t, e.Do(http.MethodPut, path, s, map[string]any{"privacyText": "  We keep your records for HR work.\n\nAsk HR.  ", "acceptableUseText": "   "}, "If-Match", cur.Version), 200)
	if saved.PrivacyText == nil || *saved.PrivacyText != "We keep your records for HR work.\n\nAsk HR." || saved.AcceptableUseText != nil || saved.Source != "Company setting" || saved.EffectiveFrom == nil {
		t.Fatalf("saved: %+v", saved)
	}
	apitest.Status(t, e.Do(http.MethodPut, path, s, map[string]any{"privacyText": "Old", "acceptableUseText": nil}, "If-Match", cur.Version), 412, "a stale version")
	if got := apitest.JSON[legalTexts](t, e.Do(http.MethodGet, path, a, nil), 200); got.PrivacyText == nil || !strings.HasPrefix(*got.PrivacyText, "We keep") {
		t.Fatalf("the employee reads it: %+v", got)
	}
	if got := apitest.JSON[legalTexts](t, e.Do(http.MethodGet, path, e.SignIn("bala@tenant-b.example"), nil), 200); got.PrivacyText == nil || *got.PrivacyText != provisional {
		t.Fatalf("another company never sees it: %+v", got)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'organization.legal_texts_updated' AND details::text NOT LIKE '%We keep%' AND details->>'privacy' = 'set' AND details->>'acceptableUse' = 'empty'`); n != 1 {
		t.Fatalf("audited without the text: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'legal' AND tenant_id = $1`, apitest.TenantA); n != 2 {
		t.Fatalf("versions: %d", n)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/legal/lock", s, map[string]any{"reason": "Legal review"}), 200, "lock")
	if b := apitest.Status(t, e.Do(http.MethodPut, path, s, map[string]any{"privacyText": "Changed", "acceptableUseText": nil}, "If-Match", saved.Version), 409, "locked"); !strings.Contains(b, "setting_locked") {
		t.Fatalf("locked: %s", b)
	}
}
