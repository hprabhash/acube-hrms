package leave

import (
	"context"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// GetMaternityBenefits answers the maternity benefits notice (Z-29b; KL-123; F3): the leave policy's
// maternity values for every signed-in person of the company (row security keeps it to the caller's
// company). Values only, no personal data.
func (h *Handlers) GetMaternityBenefits(ctx context.Context, _ api.GetMaternityBenefitsRequestObject) (api.GetMaternityBenefitsResponseObject, error) {
	var out api.MaternityBenefits
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		p, _, err := h.policyOut(ctx, tx)
		if err != nil {
			return err
		}
		out = api.MaternityBenefits{
			MaternityWeeks: p.MaternityWeeks, MaternityWeeksTwoOrMoreChildren: p.MaternityWeeksTwoOrMoreChildren,
			MaternityWeeksAdoption: p.MaternityWeeksAdoption, MaternityEligibilityDays: p.MaternityEligibilityDays,
			MiscarriageWeeks: p.MiscarriageWeeks, TubectomyWeeks: p.TubectomyWeeks, PregnancyIllnessMonths: p.PregnancyIllnessMonths,
			MedicalBonus: p.MedicalBonus, MedicalBonusPaid: !p.MedicalBonusFreeCare, Source: p.Source,
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMaternityBenefits200JSONResponse{Body: out}, nil
}
