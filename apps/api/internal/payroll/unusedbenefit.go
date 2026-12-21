package payroll

// Unused benefits paid out (Z-26g; owner decision D-18 (8), KL-106). A benefit claim type with a
// yearly limit may be set to pay out what is left of it (claim_types.pay_unused, off by default until
// the adviser configures the tax-free benefit types). The tax year's last monthly run (March) pays
// each person in it the limit for the months of the tax year they were employed, from their joining
// month, less what they claimed of the type in the tax year (every claim but rejected, withdrawn and
// sent-back ones), as taxable one-time pay that is not wages (package payrun). Nothing is paid while
// the company's benefit types are off. Engineering defaults, for the adviser to confirm (IMP-283): a
// leaver's settlement pays none; the share is rounded to the paisa.

import (
	"context"
	"fmt"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// monthsEmployed is the months of the tax year from April to March that a person joined on joined
// was employed in, counted from the joining month.
func monthsEmployed(joined, yearStart time.Time) int64 {
	if !joined.After(yearStart) {
		return 12
	}
	m := int64(joined.Year()-yearStart.Year())*12 + int64(joined.Month()-yearStart.Month())
	return max(0, 12-m)
}

// unusedShare is a yearly limit for months of twelve, to the paisa, less what was claimed; never below nil.
func unusedShare(limit statutory.Paise, months int64, claimed statutory.Paise) statutory.Paise {
	share := statutory.Paise((int64(limit)*months + 6) / 12)
	return max(0, share-claimed)
}

// loadUnusedBenefits fills each person's UnusedBenefits in March's monthly run.
func loadUnusedBenefits(ctx context.Context, tx db.Tx, period time.Time, people map[string]*payrun.Employee, order []string) error {
	if period.Month() != time.March {
		return nil
	}
	var on bool
	if err := tx.QueryRow(ctx, `SELECT coalesce((SELECT benefit_types_enabled FROM claim_settings), false)`).Scan(&on); err != nil || !on {
		return err
	}
	yearStart := time.Date(period.Year()-1, time.April, 1, 0, 0, 0, 0, time.UTC)
	rows, err := tx.Query(ctx, `SELECT t.id, t.code, t.name, t.limit_amount::text FROM claim_types t
		WHERE t.pay_unused AND t.active AND t.claim_group = 'benefit' AND t.limit_period = 'year' ORDER BY t.sort_order, t.code`)
	if err != nil {
		return err
	}
	type kind struct {
		id          openapi_types.UUID
		code, name  string
		limit       statutory.Paise
		claimedByID map[string]statutory.Paise
	}
	var kinds []kind
	for rows.Next() {
		var k kind
		var limit string
		if err := rows.Scan(&k.id, &k.code, &k.name, &limit); err != nil {
			rows.Close()
			return err
		}
		if k.limit, err = paise(limit); err != nil {
			rows.Close()
			return err
		}
		kinds = append(kinds, k)
	}
	rows.Close()
	if err := rows.Err(); err != nil || len(kinds) == 0 {
		return err
	}
	label := fmt.Sprintf("tax year %d-%02d", yearStart.Year(), (yearStart.Year()+1)%100)
	for i := range kinds {
		k := &kinds[i]
		k.claimedByID = map[string]statutory.Paise{}
		cr, err := tx.Query(ctx, `SELECT employee_id, sum(amount)::text FROM reimbursement_claims
			WHERE claim_type_id = $1 AND expense_date >= $2 AND expense_date < $2::date + interval '1 year'
			  AND status NOT IN ('rejected', 'withdrawn', 'sent_back') GROUP BY employee_id`, k.id, yearStart)
		if err != nil {
			return err
		}
		for cr.Next() {
			var emp openapi_types.UUID
			var sum string
			if err := cr.Scan(&emp, &sum); err != nil {
				cr.Close()
				return err
			}
			v, err := paise(sum)
			if err != nil {
				cr.Close()
				return err
			}
			k.claimedByID[emp.String()] = v
		}
		cr.Close()
		if err := cr.Err(); err != nil {
			return err
		}
	}
	for _, id := range order {
		e := people[id]
		if e == nil {
			continue
		}
		months := monthsEmployed(e.Joined, yearStart)
		for _, k := range kinds {
			if v := unusedShare(k.limit, months, k.claimedByID[id]); v > 0 {
				e.UnusedBenefits = append(e.UnusedBenefits, payrun.UnusedBenefit{Code: k.code, Name: fmt.Sprintf("Unused %s, %s", k.name, label), Amount: v})
			}
		}
	}
	return nil
}
