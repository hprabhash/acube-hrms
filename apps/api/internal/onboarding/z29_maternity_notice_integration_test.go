//go:build integration

package onboarding_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-29b (KL-123; owner decision 2026-12-16 F3): the suggested checklist has the joiner read the
// maternity benefits notice (with the nursing breaks), a joiner's own item, among the documents.
func TestTheChecklistHasTheMaternityBenefitsNotice(t *testing.T) {
	e := apitest.New(t)
	hrUser := e.User(apitest.TenantA, "ob-hr@tenant-a.example", "Priya HR")
	e.Grant(hrUser, "onboarding.manage")
	h := e.SignIn("ob-hr@tenant-a.example")
	s := apitest.JSON[settingsOut](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding/settings", h, nil), 200)
	for _, it := range s.Template {
		if it["key"] == "maternity" {
			if it["group"] != "documents" || it["owner"] != "joiner" || it["title"] != "Read the maternity benefits notice" || it["needsVerification"] != false {
				t.Fatalf("the item: %v", it)
			}
			return
		}
	}
	t.Fatalf("no maternity benefits notice in %v", s.Template)
}
