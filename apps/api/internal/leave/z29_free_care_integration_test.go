//go:build integration

package leave_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-29a (KL-141; s.64): the leave policy says whether the company provides free pre-natal and post-natal
// care (then payroll pays no maternity medical bonus): false by default, changed with the policy, and
// kept when an update leaves it out (an older client's PUT).
func TestTheMedicalBonusFreeCareSetting(t *testing.T) {
	e, h, _, _, _ := setup(t)
	type withCare struct {
		Version              string
		MedicalBonusFreeCare *bool
	}
	get := func() (policyBody, withCare) {
		t.Helper()
		return apitest.JSON[policyBody](t, e.Do(http.MethodGet, "/api/v1/leave/policy", h, nil), 200),
			apitest.JSON[withCare](t, e.Do(http.MethodGet, "/api/v1/leave/policy", h, nil), 200)
	}
	p, c := get()
	if c.MedicalBonusFreeCare == nil || *c.MedicalBonusFreeCare {
		t.Fatalf("false by default: %+v", c.MedicalBonusFreeCare)
	}
	body := p.put()
	body["medicalBonusFreeCare"] = true
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, body, "If-Match", p.Version), 200, "free care")
	p, c = get()
	if !*c.MedicalBonusFreeCare {
		t.Fatal("not changed")
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/leave/policy", h, p.put(), "If-Match", p.Version), 200, "left out")
	if _, c = get(); !*c.MedicalBonusFreeCare {
		t.Fatal("an update without it changed it")
	}
}
