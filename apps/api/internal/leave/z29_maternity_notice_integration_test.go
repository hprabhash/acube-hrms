//go:build integration

package leave_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-29b (KL-123; F3): every signed-in employee reads the company's maternity benefits for the notice,
// with whether the medical bonus is paid (not when the company provides free care); another company's
// policy is never read.
func TestTheMaternityBenefitsNotice(t *testing.T) {
	e, h, _, a, _ := setup(t)
	type notice struct {
		MaternityWeeks, MaternityWeeksAdoption, MaternityEligibilityDays int
		MedicalBonus, Source                                             string
		MedicalBonusPaid                                                 bool
	}
	n := apitest.JSON[notice](t, e.Do(http.MethodGet, "/api/v1/me/maternity-benefits", a, nil), 200)
	if n.MaternityWeeks != 26 || n.MaternityWeeksAdoption != 12 || n.MaternityEligibilityDays != 80 || n.MedicalBonus != "3500.00" || !n.MedicalBonusPaid || n.Source == "" {
		t.Fatalf("the defaults: %+v", n)
	}
	e.Exec(`UPDATE leave_policy_settings SET medical_bonus_free_care = true, maternity_weeks = 30 WHERE tenant_id = $1`, apitest.TenantA)
	e.Exec(`UPDATE leave_policy_settings SET maternity_weeks = 40 WHERE tenant_id = $1`, apitest.TenantB)
	n = apitest.JSON[notice](t, e.Do(http.MethodGet, "/api/v1/me/maternity-benefits", h, nil), 200)
	if n.MedicalBonusPaid || n.MaternityWeeks != 30 {
		t.Fatalf("free care, this company's weeks: %+v", n)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/maternity-benefits", apitest.Session{}, nil), 401, "signed out")
}
