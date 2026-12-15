package payrun

import (
	"fmt"
	"regexp"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Reimbursement claims paid with salary (IMP-112, CLM-001; BR-CLM-001 open). A verified claim is
// an earning in full, never prorated, outside PF, ESI, professional-tax and LWF wages. Its tax
// follows the treatment kept on the claim: exempt, exempt under the old regime only, or taxable;
// a taxed claim counts in this month's taxable income once.

// Claim tax treatments, as kept on the claim (IMP-111).
const (
	ClaimExempt    = "exempt"
	ClaimOldRegime = "old_regime"
	ClaimTaxable   = "taxable"
)

// ClaimCodePrefix starts a reimbursement item's code; the claim type's code follows.
const ClaimCodePrefix = "RB_"

var claimCode = regexp.MustCompile(`^[A-Z][A-Z0-9_]{1,16}$`)

// ClaimDue is a verified claim the run pays.
type ClaimDue struct {
	ID         string
	Code, Name string // the claim type's
	Amount     Paise
	Treatment  string // ClaimExempt, ClaimOldRegime or ClaimTaxable
}

// ClaimPayment is what a line pays for one claim, and whether it was taxed.
type ClaimPayment struct {
	ID     string
	Amount Paise
	Taxed  bool
}

// regime is the employee's for the tax year: their submitted declaration's, else the company's.
func regime(s Settings, e Employee) statutory.Regime {
	if e.Declaration != nil {
		return e.Declaration.Regime
	}
	return s.Regime
}

// payClaims adds the claims to the line as one earning per claim type, in first-seen order, and
// returns what is taxable.
func payClaims(l *Line, s Settings, e Employee) (Paise, error) {
	var taxable Paise
	at := map[string]int{}
	for _, c := range e.Claims {
		if c.Amount <= 0 || !claimCode.MatchString(c.Code) || c.Name == "" {
			return 0, fmt.Errorf("%w: claim %s", ErrInput, c.ID)
		}
		var taxed bool
		switch c.Treatment {
		case ClaimExempt:
		case ClaimOldRegime:
			taxed = regime(s, e) != statutory.RegimeOld
		case ClaimTaxable:
			taxed = true
		default:
			return 0, fmt.Errorf("%w: claim %s treatment %q", ErrInput, c.ID, c.Treatment)
		}
		if taxed {
			taxable += c.Amount
		}
		if i, ok := at[c.Code]; ok {
			l.Items[i].Amount += c.Amount
		} else {
			at[c.Code] = len(l.Items)
			name := []rune("Reimbursement: " + c.Name)
			if len(name) > 80 {
				name = name[:80]
			}
			l.Items = append(l.Items, Item{Code: ClaimCodePrefix + c.Code, Name: string(name), Kind: Earning, Amount: c.Amount})
		}
		l.Claims = append(l.Claims, ClaimPayment{ID: c.ID, Amount: c.Amount, Taxed: taxed})
		l.Reimbursed += c.Amount
	}
	l.Gross += l.Reimbursed
	return taxable, nil
}
