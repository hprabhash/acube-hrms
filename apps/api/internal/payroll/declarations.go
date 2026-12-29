package payroll

// Tax declarations (IMP-105, TAX-001, TAX-003): an employee declares, for a tax year, their
// regime and what the engine deducts under the old one, within the company's window; payroll
// reads everyone's, corrects them with a reason (never their own) and sets the window. The
// database enforces all of it (migration 00046); runs read the latest submission
// (declarations_run.go). Amounts are never logged. Limits are provisional (BR-TAX-001, BR-TAX-002).

import (
	"context"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/employees"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// declColumns are the declared values, in the order valueArgs and scanValues use.
const declColumns = `regime, c80_fixed_deposit, c80_tuition, c80_nsc, c80_nss, c80_post_office, c80_infra_bonds, c80_nsc_interest,
	c80_life_insurance, c80_elss, c80_nhb, c80_home_principal, c80_ppf, c80_pension_80ccc, d80dd, d80ddb, d80e, d80g,
	rent_monthly, rent_metro, landlord_name, home_loan_interest, lender, income_savings, income_deposits, income_rental,
	income_other, previous_employer, previous_income, previous_pf, previous_pt, previous_tds,
	d80d_self, d80d_parents, d80d_parents_senior, d80dd_severe, d80ddb_senior, d80ccd_nps,
	landlord_address, landlord_relation, lender_address`

// declText is declColumns with the amounts as text.
const declText = `regime, c80_fixed_deposit::text, c80_tuition::text, c80_nsc::text, c80_nss::text, c80_post_office::text,
	c80_infra_bonds::text, c80_nsc_interest::text, c80_life_insurance::text, c80_elss::text, c80_nhb::text,
	c80_home_principal::text, c80_ppf::text, c80_pension_80ccc::text, d80dd::text, d80ddb::text, d80e::text, d80g::text,
	rent_monthly::text, rent_metro, landlord_name, home_loan_interest::text, lender, income_savings::text,
	income_deposits::text, income_rental::text, income_other::text, previous_employer, previous_income::text,
	previous_pf::text, previous_pt::text, previous_tds::text,
	d80d_self::text, d80d_parents::text, d80d_parents_senior, d80dd_severe, d80ddb_senior, d80ccd_nps::text,
	landlord_address, landlord_relation, lender_address`

func valueTargets(v *api.TaxDeclarationValues, regime *string) []any {
	c, o, r, h, i, p := &v.Section80C, &v.OtherDeductions, &v.Rent, &v.HomeLoan, &v.OtherIncome, &v.PreviousEmployer
	return []any{regime, &c.FixedDeposit, &c.Tuition, &c.Nsc, &c.Nss, &c.PostOffice, &c.InfraBonds, &c.NscInterest,
		&c.LifeInsurance, &c.Elss, &c.Nhb, &c.HomePrincipal, &c.Ppf, &c.Pension80ccc, &o.D80dd, &o.D80ddb, &o.D80e, &o.D80g,
		&r.Monthly, &r.Metro, &r.LandlordName, &h.Interest, &h.Lender, &i.Savings, &i.Deposits, &i.Rental, &i.Other,
		&p.Employed, &p.Salary, &p.Pf, &p.Pt, &p.Tds,
		&o.D80dSelf, &o.D80dParents, &o.D80dParentsSenior, &o.D80ddSevere, &o.D80ddbSenior, &o.Nps,
		&r.LandlordAddress, &r.LandlordRelation, &h.LenderAddress}
}

// PartyPANContext binds a declared landlord's or lender's sealed PAN (Z-21e, D4) to the company, the
// employee, the tax year and the party, so a submission's copy opens and nothing else does.
func PartyPANContext(tenantID, employeeID string, year int, party string) []byte {
	return []byte("acube-tax-party-pan-v1\x00" + tenantID + "\x00" + employeeID + "\x00" + strconv.Itoa(year) + "\x00" + party)
}

// sealFunc seals a value under a context (the API's field cipher).
type sealFunc func(context []byte, plain []byte) ([]byte, error)

// writePartyPANs applies the write's PANs (Z-21e): left out or null keeps the stored one, an empty
// string removes it, a PAN replaces it, sealed.
func writePartyPANs(ctx context.Context, tx db.Tx, b db.Binding, emp openapi_types.UUID, year int, v api.TaxDeclarationValues, seal sealFunc) error {
	for _, x := range []struct {
		party string
		pan   *string
	}{{"landlord", v.Rent.LandlordPan}, {"lender", v.HomeLoan.LenderPan}} {
		if x.pan == nil {
			continue
		}
		var sealed []byte
		var last5 *string
		if pan := strings.ToUpper(strings.TrimSpace(*x.pan)); pan != "" {
			var err error
			if sealed, err = seal(PartyPANContext(b.TenantID, emp.String(), year, x.party), []byte(pan)); err != nil {
				return err
			}
			last5 = module.Ptr(pan[5:])
		}
		if _, err := tx.Exec(ctx, `UPDATE tax_declarations SET `+x.party+`_pan_ciphertext = $3, `+x.party+`_pan_last5 = $4
			WHERE employee_id = $1 AND tax_year = $2`, emp, year, sealed, last5); err != nil {
			return err
		}
	}
	return nil
}

// fillOptional gives the Z-21 deductions a value when a write leaves them out: nil amounts, no flags.
func fillOptional(v *api.TaxDeclarationValues) { fillOptionalOther(&v.OtherDeductions) }

func fillOptionalOther(o *api.TaxDeclarationOtherDeductions) {
	for _, a := range []**string{&o.D80dSelf, &o.D80dParents, &o.Nps} {
		if *a == nil {
			*a = module.Ptr("0.00")
		}
	}
	for _, f := range []**bool{&o.D80dParentsSenior, &o.D80ddSevere, &o.D80ddbSenior} {
		if *f == nil {
			*f = module.Ptr(false)
		}
	}
}

func valueArgs(v api.TaxDeclarationValues) []any {
	var regime string
	fillOptional(&v)
	targets := valueTargets(&v, &regime)
	args := make([]any, len(targets))
	args[0] = string(v.Regime)
	for i, t := range targets[1:] {
		switch x := t.(type) {
		case *string:
			args[i+1] = *x
		case *bool:
			args[i+1] = *x
		case **string:
			args[i+1] = *x
		case **bool:
			args[i+1] = **x
		}
	}
	return args
}

// otherDeductions puts the declared Z-21 deductions into d (KL-104); the engine applies each limit.
func otherDeductions(d *statutory.Deductions, o api.TaxDeclarationOtherDeductions, selfSenior bool, savings, deposits statutory.Paise) error {
	fillOptionalOther(&o)
	var errs [7]error
	d.Section80DD, errs[0] = paise(o.D80dd)
	d.Section80DDB, errs[1] = paise(o.D80ddb)
	d.Section80E, errs[2] = paise(o.D80e)
	d.Section80G, errs[3] = paise(o.D80g)
	d.Section80DSelf, errs[4] = paise(*o.D80dSelf)
	d.Section80DParents, errs[5] = paise(*o.D80dParents)
	d.NPS, errs[6] = paise(*o.Nps)
	d.SelfSenior, d.ParentsSenior, d.Severe80DD, d.Senior80DDB = selfSenior, *o.D80dParentsSenior, *o.D80ddSevere, *o.D80ddbSenior
	d.SavingsInterest, d.DepositInterest = savings, deposits
	return errors.Join(errs[:]...)
}

// zeroDeclaration is what is shown before anything is saved: every amount nil, the new regime
// (the default regime and the column's default).
func zeroDeclaration() api.TaxDeclarationValues {
	var v api.TaxDeclarationValues
	var regime string
	for _, t := range valueTargets(&v, &regime) {
		if s, ok := t.(*string); ok {
			*s = "0.00"
		}
	}
	v.Regime = api.TaxRegimeNew
	fillOptional(&v)
	return v
}

// taxYearOf is the year asked for, or the company's current tax year (the year it starts).
func taxYearOf(ctx context.Context, tx db.Tx, y *int) (int, error) {
	if y != nil {
		return *y, nil
	}
	today, err := leave.BusinessDate(ctx, tx)
	if err != nil {
		return 0, err
	}
	return taxYearStart(today).Year(), nil
}

func readWindow(ctx context.Context, tx db.Tx, year int) (*api.TaxDeclarationWindow, error) {
	var w api.TaxDeclarationWindow
	var opens, closes, proofs time.Time
	err := tx.QueryRow(ctx, `SELECT opens_on, closes_on, proofs_due FROM tax_declaration_windows WHERE tax_year = $1`, year).Scan(&opens, &closes, &proofs)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	w.OpensOn, w.ClosesOn, w.ProofsDue = openapi_types.Date{Time: opens}, openapi_types.Date{Time: closes}, openapi_types.Date{Time: proofs}
	return &w, nil
}

// windowOpen: with no window the year is open.
func windowOpen(ctx context.Context, tx db.Tx, w *api.TaxDeclarationWindow) (bool, error) {
	if w == nil {
		return true, nil
	}
	today, err := leave.BusinessDate(ctx, tx)
	if err != nil {
		return false, err
	}
	return !today.Before(w.OpensOn.Time) && !today.After(w.ClosesOn.Time), nil
}

func errWindowClosed() error {
	return module.Conflict("window_closed", "Declarations for this tax year are closed. Ask payroll to change yours.")
}

// readDeclaration is the employee's working copy for the year, as the employee sees it.
func readDeclaration(ctx context.Context, tx db.Tx, emp openapi_types.UUID, year int) (api.TaxDeclaration, error) {
	out := api.TaxDeclaration{TaxYear: year, Status: "not_started", Values: zeroDeclaration()}
	err := tx.QueryRow(ctx, `SELECT e.id, e.employee_code, `+personName+` FROM employees e WHERE e.id = $1`, emp).
		Scan(&out.Employee.Id, &out.Employee.Code, &out.Employee.Name)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, module.NotFound()
	}
	if err != nil {
		return out, err
	}
	var regime, status string
	var landlord5, lender5 *string
	targets := append(valueTargets(&out.Values, &regime), &status, &out.UpdatedAt, &out.SubmittedAt, &landlord5, &lender5)
	err = tx.QueryRow(ctx, `SELECT `+declText+`, status, updated_at, submitted_at, landlord_pan_last5, lender_pan_last5
		FROM tax_declarations WHERE employee_id = $1 AND tax_year = $2`, emp, year).Scan(targets...)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
	case err != nil:
		return out, err
	default:
		out.Values.Regime, out.Status = api.TaxRegime(regime), api.TaxDeclarationStatus(status)
		out.Values.Rent.LandlordPanMasked, out.Values.HomeLoan.LenderPanMasked = maskedPAN(landlord5), maskedPAN(lender5)
	}
	// Z-21e: the yearly rent above which Form No. 124 asks for the landlord's PAN, from the year's tax rule.
	rules, err := companyRules(ctx, tx)
	if err != nil {
		return out, err
	}
	if rule, err := rules.TaxRuleOn(time.Date(year, time.April, 1, 0, 0, 0, 0, time.UTC)); err == nil && rule.LandlordPANAbove > 0 {
		out.LandlordPanAbove = module.Ptr(rule.LandlordPANAbove.String())
	}
	if out.Window, err = readWindow(ctx, tx, year); err != nil {
		return out, err
	}
	out.Editable, err = windowOpen(ctx, tx, out.Window)
	return out, err
}

// checkValues refuses previous-employer amounts without the flag, and tidies the names.
func checkValues(v *api.TaxDeclarationValues) error {
	p := v.PreviousEmployer
	if !p.Employed {
		for _, s := range []string{p.Salary, p.Pf, p.Pt, p.Tds} {
			if n, err := ParseDecimal(s); err != nil || n != 0 {
				return module.Invalid("/previousEmployer", "previous_employer", "Tick that you had another employer this year to enter their figures.")
			}
		}
	}
	tidy := func(s *string) *string {
		if s == nil || strings.TrimSpace(*s) == "" {
			return nil
		}
		return module.Ptr(strings.TrimSpace(*s))
	}
	v.Rent.LandlordName, v.HomeLoan.Lender = tidy(v.Rent.LandlordName), tidy(v.HomeLoan.Lender)
	v.Rent.LandlordAddress, v.Rent.LandlordRelation = tidy(v.Rent.LandlordAddress), tidy(v.Rent.LandlordRelation)
	v.HomeLoan.LenderAddress = tidy(v.HomeLoan.LenderAddress)
	for _, x := range []struct {
		pan  *string
		path string
	}{{v.Rent.LandlordPan, "/rent/landlordPan"}, {v.HomeLoan.LenderPan, "/homeLoan/lenderPan"}} {
		if x.pan != nil && *x.pan != "" && !anyPAN.MatchString(strings.ToUpper(strings.TrimSpace(*x.pan))) {
			return module.Invalid(x.path, "format", "Enter a PAN such as ABCPK1234F.")
		}
	}
	return nil
}

// anyPAN is a PAN of any holder (a person, a firm, a company): five letters, four digits, a letter.
var anyPAN = regexp.MustCompile(`^[A-Z]{5}[0-9]{4}[A-Z]$`)

// maskedPAN shows a stored PAN's last five characters behind five bullets; nil when none is stored.
func maskedPAN(last5 *string) *string {
	if last5 == nil {
		return nil
	}
	return module.Ptr(employees.MaskPAN(*last5))
}

// writeDeclaration saves the working copy with the status; submitting copies it for runs (00046).
func writeDeclaration(ctx context.Context, tx db.Tx, b db.Binding, emp openapi_types.UUID, year int, v api.TaxDeclarationValues, status string, seal sealFunc) error {
	cols := strings.Fields(strings.ReplaceAll(declColumns, ",", " "))
	set := make([]string, len(cols))
	marks := make([]string, len(cols))
	for i, c := range cols {
		set[i] = c + " = EXCLUDED." + c
		marks[i] = "$" + strconv.Itoa(i+5)
	}
	args := append([]any{b.TenantID, emp, year, status}, valueArgs(v)...)
	_, err := tx.Exec(ctx, `INSERT INTO tax_declarations (tenant_id, employee_id, tax_year, status, `+declColumns+`)
		VALUES ($1, $2, $3, $4, `+strings.Join(marks, ", ")+`)
		ON CONFLICT (tenant_id, employee_id, tax_year) DO UPDATE SET status = EXCLUDED.status, `+strings.Join(set, ", "), args...)
	if err != nil {
		return err
	}
	return writePartyPANs(ctx, tx, b, emp, year, v, seal)
}

// declAnswer is answer, with the database's window refusal (55000) as 409.
func declAnswer(ctx context.Context, err error) (problem, bool, error) {
	if db.SQLState(err) == "55000" {
		err = errWindowClosed()
	}
	return answer(ctx, err)
}

// ---- The employee ----

func (h *Handlers) GetMyTaxDeclaration(ctx context.Context, req api.GetMyTaxDeclarationRequestObject) (api.GetMyTaxDeclarationResponseObject, error) {
	var out api.TaxDeclaration
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		year, err := taxYearOf(ctx, tx, req.Params.TaxYear)
		if err != nil {
			return err
		}
		if out, err = readDeclaration(ctx, tx, me, year); err != nil {
			return err
		}
		// Z-27f: a former employee reads their declaration; saving it is closed to them.
		out.Editable = out.Editable && !b.Former
		return nil
	})
	if pr, ok, err := declAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMyTaxDeclaration200JSONResponse{Body: out}, nil
}

func (h *Handlers) SaveMyTaxDeclaration(ctx context.Context, req api.SaveMyTaxDeclarationRequestObject) (api.SaveMyTaxDeclarationResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.TaxDeclaration
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		year, err := taxYearOf(ctx, tx, req.Params.TaxYear)
		if err != nil {
			return err
		}
		if err := checkValues(&in); err != nil {
			return err
		}
		if err := ownWindow(ctx, tx, year); err != nil {
			return err
		}
		if err := writeDeclaration(ctx, tx, b, me, year, in, "draft", h.Auth.Fields.Seal); err != nil {
			return err
		}
		if out, err = readDeclaration(ctx, tx, me, year); err != nil {
			return err
		}
		return audit(ctx, tx, b, "tax_declaration.saved", "employee", me.String())
	})
	if pr, ok, err := declAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.SaveMyTaxDeclaration200JSONResponse{Body: out}, nil
}

func ownWindow(ctx context.Context, tx db.Tx, year int) error {
	w, err := readWindow(ctx, tx, year)
	if err != nil {
		return err
	}
	open, err := windowOpen(ctx, tx, w)
	if err != nil {
		return err
	}
	if !open {
		return errWindowClosed()
	}
	return nil
}

func (h *Handlers) SubmitMyTaxDeclaration(ctx context.Context, req api.SubmitMyTaxDeclarationRequestObject) (api.SubmitMyTaxDeclarationResponseObject, error) {
	var out api.TaxDeclaration
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		year, err := taxYearOf(ctx, tx, req.Params.TaxYear)
		if err != nil {
			return err
		}
		var one int
		err = tx.QueryRow(ctx, `SELECT 1 FROM tax_declarations WHERE employee_id = $1 AND tax_year = $2 FOR UPDATE`, me, year).Scan(&one)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.Conflict("not_saved", "Save your declaration before submitting it.")
		}
		if err != nil {
			return err
		}
		if err := ownWindow(ctx, tx, year); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE tax_declarations SET status = 'submitted' WHERE employee_id = $1 AND tax_year = $2`, me, year); err != nil {
			return err
		}
		if out, err = readDeclaration(ctx, tx, me, year); err != nil {
			return err
		}
		return audit(ctx, tx, b, "tax_declaration.submitted", "employee", me.String())
	})
	if pr, ok, err := declAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.SubmitMyTaxDeclaration200JSONResponse{Body: out}, nil
}

// ---- Payroll ----

func needDeclarationRead(ctx context.Context, tx db.Tx) error {
	return needAll(ctx, tx, codeSalaryView, codeSalaryManage, codeRunsManage)
}

// employedIn: joined by the tax year's end and not left before its start, and HR has confirmed the
// joining (IMP-121, BR-ONB-001: no one still onboarding and no withdrawn joiner).
const employedIn = `e.joining_date <= make_date($1 + 1, 3, 31) AND (e.exit_date IS NULL OR e.exit_date >= make_date($1, 4, 1))` +
	` AND NOT app.joiner_never_joined(e.id)`

func (h *Handlers) ListTaxDeclarations(ctx context.Context, req api.ListTaxDeclarationsRequestObject) (api.ListTaxDeclarationsResponseObject, error) {
	var out api.TaxDeclarationList
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		if out, err = taxDeclarationList(ctx, tx, req.Params.TaxYear); err != nil {
			return err
		}
		return audit(ctx, tx, b, "tax_declaration.viewed", "tax_declaration", "")
	})
	if pr, ok, err := declAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListTaxDeclarations200JSONResponse{Body: out}, nil
}

// taxDeclarationList is the tax year's declarations as ListTaxDeclarations returns them, its read
// check included; the declarations export reads it too (D-75).
func taxDeclarationList(ctx context.Context, tx db.Tx, taxYear *int) (api.TaxDeclarationList, error) {
	out := api.TaxDeclarationList{Data: []api.TaxDeclarationListItem{}}
	if err := needDeclarationRead(ctx, tx); err != nil {
		return out, err
	}
	year, err := taxYearOf(ctx, tx, taxYear)
	if err != nil {
		return out, err
	}
	out.TaxYear = year
	if out.Window, err = readWindow(ctx, tx, year); err != nil {
		return out, err
	}
	// The year's declarations are read once (MATERIALIZED), not once per employee: each read runs
	// their row security again (performance follow-up 3).
	rows, err := tx.Query(ctx, `WITH d AS MATERIALIZED (SELECT tenant_id, employee_id, status, regime, updated_at,
		  c80_fixed_deposit, c80_tuition, c80_nsc, c80_nss, c80_post_office, c80_infra_bonds, c80_nsc_interest, c80_life_insurance,
		  c80_elss, c80_nhb, c80_home_principal, c80_ppf, c80_pension_80ccc, d80dd, d80ddb, d80e, d80g, home_loan_interest
		  FROM tax_declarations WHERE tax_year = $1)
		SELECT e.id, e.employee_code, `+personName+`, coalesce(d.status, 'not_started'), d.regime,
		coalesce(`+c80Sum+` + d80dd + d80ddb + d80e + d80g + home_loan_interest, 0)::text, d.updated_at
		FROM employees e LEFT JOIN d ON d.tenant_id = e.tenant_id AND d.employee_id = e.id
		WHERE `+employedIn+` ORDER BY e.employee_code`, year)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var r api.TaxDeclarationListItem
		var status string
		var regime *string
		if err := rows.Scan(&r.Employee.Id, &r.Employee.Code, &r.Employee.Name, &status, &regime, &r.Declared, &r.UpdatedAt); err != nil {
			return out, err
		}
		r.Status = api.TaxDeclarationListItemStatus(status)
		if regime != nil {
			r.Regime = module.Ptr(api.TaxRegime(*regime))
		}
		c := &out.Counts
		switch status {
		case "submitted":
			c.Submitted++
		case "draft":
			c.Draft++
		default:
			c.NotStarted++
		}
		switch {
		case regime == nil:
		case *regime == "old":
			c.OldRegime++
		default:
			c.NewRegime++
		}
		out.Data = append(out.Data, r)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.Counts.Employees = len(out.Data)
	return out, nil
}

func (h *Handlers) GetTaxDeclaration(ctx context.Context, req api.GetTaxDeclarationRequestObject) (api.GetTaxDeclarationResponseObject, error) {
	var out api.TaxDeclaration
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needDeclarationRead(ctx, tx); err != nil {
			return err
		}
		year, err := taxYearOf(ctx, tx, req.Params.TaxYear)
		if err != nil {
			return err
		}
		if out, err = readDeclaration(ctx, tx, req.EmployeeId, year); err != nil {
			return err
		}
		return audit(ctx, tx, b, "tax_declaration.viewed", "employee", req.EmployeeId.String())
	})
	if pr, ok, err := declAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetTaxDeclaration200JSONResponse{Body: out}, nil
}

func (h *Handlers) ChangeTaxDeclaration(ctx context.Context, req api.ChangeTaxDeclarationRequestObject) (api.ChangeTaxDeclarationResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.TaxDeclaration
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		_, self, err := employee(ctx, tx, req.EmployeeId)
		if err != nil {
			return err
		}
		if self {
			return module.Refuse(httpx.Forbidden())
		}
		year, err := taxYearOf(ctx, tx, req.Params.TaxYear)
		if err != nil {
			return err
		}
		reason := strings.TrimSpace(in.Reason)
		if len(reason) < 3 {
			return module.Invalid("/reason", "required", "Say why the declaration changes.")
		}
		if err := checkValues(&in.Values); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO tax_declaration_changes (tenant_id, employee_id, tax_year, reason) VALUES ($1, $2, $3, $4)`,
			b.TenantID, req.EmployeeId, year, reason); err != nil {
			return err
		}
		status := "draft"
		if in.Submit {
			status = "submitted"
		}
		if err := writeDeclaration(ctx, tx, b, req.EmployeeId, year, in.Values, status, h.Auth.Fields.Seal); err != nil {
			return err
		}
		if out, err = readDeclaration(ctx, tx, req.EmployeeId, year); err != nil {
			return err
		}
		return audit(ctx, tx, b, "tax_declaration.changed_by_payroll", "employee", req.EmployeeId.String())
	})
	if pr, ok, err := declAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ChangeTaxDeclaration200JSONResponse{Body: out}, nil
}

func (h *Handlers) SetTaxDeclarationWindow(ctx context.Context, req api.SetTaxDeclarationWindowRequestObject) (api.SetTaxDeclarationWindowResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		opens, closes, proofs := in.OpensOn.Time, in.ClosesOn.Time, in.ProofsDue.Time
		if closes.Before(opens) || proofs.Before(closes) {
			return module.Invalid("/closesOn", "order", "Opening comes first, then closing, then the proofs' date.")
		}
		year := req.TaxYear
		if opens.Before(time.Date(year, 4, 1, 0, 0, 0, 0, time.UTC)) || proofs.After(time.Date(year+1, 3, 31, 0, 0, 0, 0, time.UTC)) {
			return module.Invalid("/proofsDue", "tax_year", "Choose days within the tax year, 1 April to 31 March.")
		}
		var first bool
		if err := tx.QueryRow(ctx, `INSERT INTO tax_declaration_windows (tenant_id, tax_year, opens_on, closes_on, proofs_due) VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (tenant_id, tax_year) DO UPDATE SET opens_on = EXCLUDED.opens_on, closes_on = EXCLUDED.closes_on, proofs_due = EXCLUDED.proofs_due
			RETURNING xmax = 0`,
			b.TenantID, year, opens, closes, proofs).Scan(&first); err != nil {
			return err
		}
		// The first time a year's window is set, everyone working today is told (IMP-135); a
		// later change of dates is not announced again.
		if first {
			everyone, err := module.Audience(ctx, tx, module.AudienceEmployees, nil)
			if err != nil {
				return err
			}
			if err := module.Notify(ctx, tx, module.Notice{Type: "tax.declarations_open", Users: module.Without(everyone, b.UserID),
				Params: map[string]string{"year": strconv.Itoa(year)}, Email: true}); err != nil {
				return err
			}
		}
		return audit(ctx, tx, b, "tax_declaration_window.set", "tax_declaration_window", "")
	})
	if pr, ok, err := declAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.SetTaxDeclarationWindow200JSONResponse{Body: in}, nil
}

// ---- The estimate ----

func (h *Handlers) GetMyTaxEstimate(ctx context.Context, req api.GetMyTaxEstimateRequestObject) (api.GetMyTaxEstimateResponseObject, error) {
	var out api.TaxEstimate
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		year, err := taxYearOf(ctx, tx, req.Params.TaxYear)
		if err != nil {
			return err
		}
		ti, err := myTaxInputs(ctx, tx, me, year)
		if err != nil {
			return err
		}
		in, rules, rule, v := ti.in, ti.rules, ti.rule, ti.decl.Values
		annual, declared, pf, prevPF, basic, hraMonthly, rent, exempt := ti.annual, ti.declared, ti.pf, ti.prevPF, ti.basic, ti.hraMonthly, ti.rent, ti.exempt
		results := map[statutory.Regime]*api.TaxRegimeEstimate{statutory.RegimeOld: &out.Old, statutory.RegimeNew: &out.New}
		totals := map[statutory.Regime]statutory.Paise{}
		for regime, dst := range results {
			in.Regime = regime
			r, err := rules.AnnualTax(in)
			if err != nil {
				return err
			}
			dst.Taxable, dst.Tax, totals[regime] = max(r.Taxable, 0).String(), r.Total.String(), r.Total
		}
		switch {
		case totals[statutory.RegimeOld] < totals[statutory.RegimeNew]:
			out.Lower = api.TaxEstimateLowerOld
		case totals[statutory.RegimeNew] < totals[statutory.RegimeOld]:
			out.Lower = api.TaxEstimateLowerNew
		default:
			out.Lower = api.TaxEstimateLowerSame
		}
		out.TaxYear, out.AnnualSalary = year, annual.String()
		out.Section80C.Declared, out.Section80C.ProvidentFund = declared.String(), pf.String()
		out.Section80C.Used, out.Section80C.Limit = min(declared+pf+prevPF, rule.Cap80C).String(), rule.Cap80C.String()
		share := basic * 12 * 40 / 100
		if v.Rent.Metro {
			share = basic * 12 / 2
		}
		out.Hra.Received, out.Hra.RentLessTenthOfBasic = (hraMonthly * 12).String(), max(rent*12-basic*12/10, 0).String()
		out.Hra.ShareOfBasic, out.Hra.Exempt = share.String(), exempt.String()
		return nil
	})
	if pr, ok, err := declAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMyTaxEstimate200JSONResponse{Body: out}, nil
}

// sum80C adds the declared 80C items.
// taxInputs is what the estimate and the statement compute from: the year's tax input on the
// salary in force at the year's end (twelve months of it) and the saved declaration (PAY-012).
type taxInputs struct {
	in                                                            statutory.TaxInput
	rules                                                         *statutory.Rules
	rule                                                          statutory.TaxRule
	decl                                                          api.TaxDeclaration
	annual, declared, pf, prevPF, basic, hraMonthly, rent, exempt statutory.Paise
	prevSalary                                                    statutory.Paise
}

func myTaxInputs(ctx context.Context, tx db.Tx, me openapi_types.UUID, year int) (taxInputs, error) {
	var ti taxInputs
	err := func() error {
		start := time.Date(year, 4, 1, 0, 0, 0, 0, time.UTC)
		// The salary in force at the year's end, or the latest before it.
		var taxable, wages, hra string
		err := tx.QueryRow(ctx, `SELECT coalesce(sum(l.monthly_amount) FILTER (WHERE c.taxable), 0)::text,
			       coalesce(sum(l.monthly_amount) FILTER (WHERE c.wage_class = 'wages'), 0)::text,
			       coalesce(sum(l.monthly_amount) FILTER (WHERE c.code = $3), 0)::text
			FROM (SELECT s.id FROM employee_salaries s WHERE s.employee_id = $1 AND s.effective_from <= make_date($2 + 1, 3, 31)
			      ORDER BY s.effective_from DESC, s.created_at DESC LIMIT 1) s
			JOIN employee_salary_lines l ON l.salary_id = s.id
			JOIN salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id AND c.kind = 'earning'
			HAVING count(*) > 0`, me, year, payrun.HRACode).Scan(&taxable, &wages, &hra)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.Conflict("no_salary", "No salary is recorded for you yet.")
		}
		if err != nil {
			return err
		}
		var born *time.Time
		if err := tx.QueryRow(ctx, `SELECT birth_date FROM employees WHERE id = $1`, me).Scan(&born); err != nil {
			return err
		}
		pf, err := ownProvidentFund(ctx, tx, me, start)
		if err != nil {
			return err
		}
		d, err := readDeclaration(ctx, tx, me, year)
		if err != nil {
			return err
		}
		v := d.Values
		var amounts [11]statutory.Paise
		for i, s := range []string{taxable, wages, hra, v.Rent.Monthly, v.HomeLoan.Interest, v.PreviousEmployer.Salary, v.PreviousEmployer.Pf,
			v.OtherIncome.Savings, v.OtherIncome.Deposits, v.OtherIncome.Rental, v.OtherIncome.Other} {
			if amounts[i], err = paise(s); err != nil {
				return err
			}
		}
		monthlyTaxable, basic, hraMonthly, rent, loan, prevSalary, prevPF := amounts[0], amounts[1], amounts[2], amounts[3], amounts[4], amounts[5], amounts[6]
		other := amounts[7] + amounts[8] + amounts[9] + amounts[10]
		declared, err := sum80C(v)
		if err != nil {
			return err
		}
		rules, err := companyRules(ctx, tx)
		if err != nil {
			return err
		}
		rule, err := rules.TaxRuleOn(start)
		if err != nil {
			return err
		}
		annual := monthlyTaxable * 12
		exempt := statutory.HRAExemption(hraMonthly*12, rent*12, basic*12, v.Rent.Metro)
		in := statutory.TaxInput{GrossSalary: annual + prevSalary, OtherIncome: other, TaxYearStart: start,
			Deductions: statutory.Deductions{Section80C: declared + pf + prevPF, HomeLoanInterest: loan, HRAExempt: exempt}}
		if born != nil {
			in.Age = statutory.AgeOn(*born, time.Date(year+1, 3, 31, 0, 0, 0, 0, time.UTC))
		}
		if err := otherDeductions(&in.Deductions, v.OtherDeductions, in.Age >= 60, amounts[7], amounts[8]); err != nil {
			return err
		}
		ti = taxInputs{in: in, rules: rules, rule: rule, decl: d, annual: annual, declared: declared, pf: pf, prevPF: prevPF, basic: basic,
			hraMonthly: hraMonthly, rent: rent, exempt: exempt, prevSalary: prevSalary}
		return nil
	}()
	return ti, err
}

func sum80C(v api.TaxDeclarationValues) (statutory.Paise, error) {
	c := v.Section80C
	var total statutory.Paise
	for _, s := range []string{c.FixedDeposit, c.Tuition, c.Nsc, c.Nss, c.PostOffice, c.InfraBonds, c.NscInterest, c.LifeInsurance,
		c.Elss, c.Nhb, c.HomePrincipal, c.Ppf, c.Pension80ccc} {
		p, err := paise(s)
		if err != nil {
			return 0, err
		}
		total += p
	}
	return total, nil
}

// ownProvidentFund is the caller's Provident Fund for the tax year from their paid payslips, the
// last regular month's carried to March (the employee cannot read the payroll settings).
func ownProvidentFund(ctx context.Context, tx db.Tx, me openapi_types.UUID, start time.Time) (statutory.Paise, error) {
	var paid, last string
	var lastPeriod *time.Time
	err := tx.QueryRow(ctx, `SELECT coalesce(sum(l.pf_employee + l.pf_voluntary), 0)::text,
		       coalesce((array_agg(l.pf_employee + l.pf_voluntary ORDER BY r.period DESC) FILTER (WHERE r.kind = 'regular'))[1], 0)::text,
		       max(r.period) FILTER (WHERE r.kind = 'regular')
		FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
		WHERE l.employee_id = $1 AND r.status = 'disbursed' AND r.period >= $2 AND r.period < $3`,
		me, start, start.AddDate(1, 0, 0)).Scan(&paid, &last, &lastPeriod)
	if err != nil {
		return 0, err
	}
	total, err := paise(paid)
	if err != nil {
		return 0, err
	}
	monthly, err := paise(last)
	if err != nil || lastPeriod == nil {
		return total, err
	}
	return total + monthly*statutory.Paise(monthsAfter(*lastPeriod, start)), nil
}

// monthsAfter counts the months after period to the tax year's March.
func monthsAfter(period, start time.Time) int64 {
	end := start.AddDate(1, -1, 0)
	var n int64
	for m := period.AddDate(0, 1, 0); !m.After(end); m = m.AddDate(0, 1, 0) {
		n++
	}
	return n
}
