// Package reimbursements serves reimbursement claims (CLM-001; IMP-111): the company's claim
// types, an employee's claims within the provisional rules of package claimplan, the manager step
// through the approvals inbox (request type reimbursement.claim), and payroll's verification.
// Types, limits, the approval chain and tax treatment are provisional defaults (BR-CLM-001 and
// BR-APR-001 open). Payment with salary is IMP-112. The company's claim settings (IMP-166, settings.go;
// owner decision 2026-12-16 item 13): a bill upload above a threshold, every claim to the manager
// first, tax-free benefit types off until switched on.
package reimbursements

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/files"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/claimplan"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// RequestType is the approval request type of a claim's manager step.
const RequestType = "reimbursement.claim"

const (
	codeSettings     = "payroll.settings.manage"
	codeSalaryView   = "payroll.salary.view"
	codeSalaryManage = "payroll.salary.manage"
	codeRunsManage   = "payroll.runs.manage"
)

// codeFormat is a claim type's code: at most 17 characters, so a payslip item (RB_ and the code)
// fits (IMP-112).
var codeFormat = regexp.MustCompile(`^[A-Z][A-Z0-9_]{1,16}$`)

// Handlers serves the reimbursement operations.
type Handlers struct {
	module.Base
	// Store keeps the claims export (owner decisions D-75, D-08).
	Store storage.Storage
}

func (x problem) VisitExportPayrollReimbursementsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

type problem struct{ module.Problem }

func (x problem) VisitGetMyReimbursementsResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitSubmitMyReimbursementResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitWithdrawMyReimbursementResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRemoveMyReimbursementBillResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListTeamReimbursementsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListPayrollReimbursementsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitVerifyPayrollReimbursementResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitRejectPayrollReimbursementResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitSendBackPayrollReimbursementResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitListClaimTypesResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitCreateClaimTypeResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitUpdateClaimTypeResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitAddSuggestedClaimTypesResponse(w http.ResponseWriter) error { return x.Write(w) }

// answer maps a guard's 55000 (the claim moved on) to 409 not_pending, and the settings guard's
// ACB13 (benefit types switched off since the rules were read, migration 00079) to 422 benefit_off.
func answer(ctx context.Context, err error) (problem, bool, error) {
	switch db.SQLState(err) {
	case "55000":
		err = module.Conflict("not_pending", "This claim has been decided or withdrawn since.")
	case "ACB13":
		err = errBenefitOff()
	}
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, entity, id string) error {
	return db.RecordAudit(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx))
}

// needAll refuses with 403 unless the caller holds one of codes for all branches.
func needAll(ctx context.Context, tx db.Tx, codes ...string) error {
	for _, c := range codes {
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, c).Scan(&ok); err != nil {
			return err
		}
		if ok {
			return nil
		}
	}
	return module.Refuse(httpx.Forbidden())
}

func paise(s string) (statutory.Paise, error) {
	v, err := payroll.ParseDecimal(s)
	return statutory.Paise(v), err
}

// empty makes a slice of an unnamed generated type empty rather than nil, so it is [] in JSON.
func empty[S ~[]E, E any](s *S) { *s = make(S, 0) }

// add appends a zero element to a slice of an unnamed generated type and returns it to fill.
func add[S ~[]E, E any](s *S) *E {
	var e E
	*s = append(*s, e)
	return &(*s)[len(*s)-1]
}

// ---- Claim types ----

const typeCols = `t.id, t.code, t.name, t.claim_group, t.limit_amount::text, t.limit_period, t.limit_note, t.proof,
	t.bill_required, t.manager_step, t.tax_treatment, t.active, t.sort_order, t.source, t.updated_at, t.rate_unit, t.rate_amount::text, t.bill_threshold::text,
	t.block_journeys, t.block_years, t.block_start, t.pay_unused`

func scanType(row pgx.Row) (api.ClaimType, error) {
	var t api.ClaimType
	var v time.Time
	var group, period, tax string
	var unit, amount *string
	var journeys *int
	var years, first int
	err := row.Scan(&t.Id, &t.Code, &t.Name, &group, &t.Limit, &period, &t.LimitNote, &t.Proof, &t.BillRequired, &t.ManagerStep,
		&tax, &t.Active, &t.SortOrder, &t.Source, &v, &unit, &amount, &t.BillThreshold, &journeys, &years, &first, &t.PayUnused)
	if journeys != nil {
		t.JourneyBlock = &api.JourneyBlock{Journeys: *journeys, Years: years, FirstYear: first}
	}
	t.Group, t.Period, t.TaxTreatment, t.Version = api.ClaimGroup(group), api.ClaimPeriod(period), api.TaxTreatment(tax), module.ETag(v)
	if unit != nil && amount != nil {
		t.BusinessLimit = &api.BusinessLimit{Unit: api.ClaimRateUnit(*unit), PerUnit: *amount}
	}
	return t, err
}

func readTypes(ctx context.Context, tx db.Tx, activeOnly bool) ([]api.ClaimType, error) {
	q := `SELECT ` + typeCols + ` FROM claim_types t`
	if activeOnly {
		q += ` WHERE t.active`
	}
	rows, err := tx.Query(ctx, q+` ORDER BY t.sort_order, t.name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.ClaimType{}
	for rows.Next() {
		t, err := scanType(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// planType is a stored type as claimplan checks it.
func planType(t api.ClaimType) (claimplan.Type, error) {
	out := claimplan.Type{Code: t.Code, Name: t.Name, Group: claimplan.Group(t.Group), Period: claimplan.Period(t.Period),
		BillRequired: t.BillRequired, ManagerStep: t.ManagerStep, Tax: claimplan.Treatment(t.TaxTreatment)}
	if t.Limit != nil {
		l, err := paise(*t.Limit)
		if err != nil {
			return out, err
		}
		out.Limit = l
	}
	if t.BusinessLimit != nil {
		a, err := paise(t.BusinessLimit.PerUnit)
		if err != nil {
			return out, err
		}
		out.Rate = &claimplan.Rate{Unit: claimplan.Unit(t.BusinessLimit.Unit), Amount: a}
	}
	if t.BillThreshold != nil {
		v, err := paise(*t.BillThreshold)
		if err != nil {
			return out, err
		}
		out.BillThreshold = &v
	}
	if b := t.JourneyBlock; b != nil {
		out.Block = &claimplan.Block{Journeys: b.Journeys, Years: b.Years, First: b.FirstYear}
	}
	return out, nil
}

// blockFields checks a type's journey block and its unused payout (Z-26g; D-18 (8)) and returns the
// block's columns for the database: journeys nil without a block (years and first year keep their
// defaults then).
func blockFields(b *api.JourneyBlock, payUnused *bool, group api.ClaimGroup, period api.ClaimPeriod) (journeys *int, years, first int, pay bool, err error) {
	years, first = 4, 2026
	if b != nil {
		if b.Journeys < 1 || b.Journeys > 10 || b.Years < 1 || b.Years > 10 || b.FirstYear < 1986 || b.FirstYear > 2100 {
			return nil, 0, 0, false, module.Invalid("/journeyBlock", "range", "Allow 1 to 10 journeys in a block of 1 to 10 years.")
		}
		journeys, years, first = &b.Journeys, b.Years, b.FirstYear
	}
	if payUnused != nil && *payUnused {
		if group != api.Benefit || period != api.ClaimPeriodYear {
			return nil, 0, 0, false, module.Invalid("/payUnused", "not_yearly_benefit", "Only a benefit with a yearly limit can pay out what is left unused.")
		}
		pay = true
	}
	return journeys, years, first, pay, nil
}

// thresholdField checks a type's own bill threshold (Z-26c; D-18 (3)): nil keeps the company's.
func thresholdField(s *string) (*string, error) {
	if s == nil {
		return nil, nil
	}
	v, err := paise(*s)
	if err != nil || v < 0 || v > claimplan.MaxAmount {
		return nil, module.Invalid("/billThreshold", "range", "Enter a bill threshold from zero to ₹10,00,000, or leave it empty for the company's.")
	}
	out := v.String()
	return &out, nil
}

// rateFields checks a type's business limit (Z-26a; D-18 (1)) and returns its unit and amount for
// the database, both nil without one.
func rateFields(r *api.BusinessLimit) (*string, *string, error) {
	if r == nil {
		return nil, nil, nil
	}
	if !r.Unit.Valid() {
		return nil, nil, module.Invalid("/businessLimit/unit", "unknown", "Count the limit per km, night or day.")
	}
	v, err := paise(r.PerUnit)
	if err != nil || v <= 0 || v > claimplan.MaxAmount {
		return nil, nil, module.Invalid("/businessLimit/perUnit", "positive", "Enter a rate more than zero.")
	}
	unit, amount := string(r.Unit), v.String()
	return &unit, &amount, nil
}

// quantity reads a claim's quantity in hundredths, nil when left out.
func quantity(s *string) (*claimplan.Quantity, error) {
	if s == nil {
		return nil, nil
	}
	v, err := payroll.ParseDecimal(*s)
	if err != nil {
		return nil, module.Invalid("/quantity", "format", "Enter how many, like 12.5.")
	}
	q := claimplan.Quantity(v)
	return &q, nil
}

func typesAnswer(ctx context.Context, tx db.Tx) (api.ClaimTypes, error) {
	var out api.ClaimTypes
	today, err := leave.BusinessDate(ctx, tx)
	if err != nil {
		return out, err
	}
	s, err := claimplan.SuggestedOn(today)
	if err != nil {
		return out, err
	}
	if out.Data, err = readTypes(ctx, tx, false); err != nil {
		return out, err
	}
	have := map[string]bool{}
	for _, t := range out.Data {
		have[t.Code] = true
	}
	for _, t := range s.Types {
		if !have[t.Code] {
			out.Suggested.Missing++
		}
	}
	out.Suggested.EffectiveFrom = openapi_types.Date{Time: s.EffectiveFrom}
	out.Suggested.Source = s.Source.Ref
	return out, nil
}

func (h *Handlers) ListClaimTypes(ctx context.Context, _ api.ListClaimTypesRequestObject) (api.ListClaimTypesResponseObject, error) {
	var out api.ClaimTypes
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, codeSettings, codeSalaryView, codeSalaryManage); err != nil {
			return err
		}
		var err error
		out, err = typesAnswer(ctx, tx)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListClaimTypes200JSONResponse{Body: out}, nil
}

// typeFields checks a type's fields and returns its limit for the database.
func typeFields(name string, period api.ClaimPeriod, limit *string, note, proof string) (string, *string, error) {
	name = strings.TrimSpace(name)
	if n := len([]rune(name)); n < 2 || n > 80 {
		return name, nil, module.Invalid("/name", "length", "Name the type in 2 to 80 characters.")
	}
	if len([]rune(note)) > 120 || len([]rune(proof)) > 120 {
		return name, nil, module.Invalid("/limitNote", "length", "Keep the notes to 120 characters.")
	}
	if (period == api.ClaimPeriodNone) != (limit == nil) {
		return name, nil, module.Invalid("/limit", "period", "A monthly or yearly limit needs an amount; actuals have none.")
	}
	if limit != nil {
		v, err := paise(*limit)
		if err != nil || v <= 0 {
			return name, nil, module.Invalid("/limit", "positive", "Enter a limit more than zero.")
		}
		s := v.String()
		return name, &s, nil
	}
	return name, nil, nil
}

func (h *Handlers) CreateClaimType(ctx context.Context, req api.CreateClaimTypeRequestObject) (api.CreateClaimTypeResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("reimbursements: no body")
	}
	in := *req.Body
	var out api.ClaimType
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		if !codeFormat.MatchString(in.Code) {
			return module.Invalid("/code", "format", "Use 2 to 17 capital letters, digits or underscores, starting with a letter.")
		}
		name, limit, err := typeFields(in.Name, in.Period, in.Limit, in.LimitNote, in.Proof)
		if err != nil {
			return err
		}
		unit, rate, err := rateFields(in.BusinessLimit)
		if err != nil {
			return err
		}
		threshold, err := thresholdField(in.BillThreshold)
		if err != nil {
			return err
		}
		journeys, years, first, payUnused, err := blockFields(in.JourneyBlock, in.PayUnused, in.Group, in.Period)
		if err != nil {
			return err
		}
		var taken bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM claim_types WHERE code = $1)`, in.Code).Scan(&taken); err != nil {
			return err
		}
		if taken {
			return module.Conflict("code_taken", "Another claim type has this code.")
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO claim_types (tenant_id, code, name, claim_group, limit_amount, limit_period, limit_note, proof,
			bill_required, manager_step, tax_treatment, active, sort_order, source, rate_unit, rate_amount, bill_threshold,
			block_journeys, block_years, block_start, pay_unused)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, '', $14, $15, $16, $17, $18, $19, $20) RETURNING id`,
			b.TenantID, in.Code, name, string(in.Group), limit, string(in.Period), in.LimitNote, in.Proof, in.BillRequired, in.ManagerStep,
			string(in.TaxTreatment), in.Active, in.SortOrder, unit, rate, threshold, journeys, years, first, payUnused).Scan(&id); err != nil {
			return err
		}
		if out, err = scanType(tx.QueryRow(ctx, `SELECT `+typeCols+` FROM claim_types t WHERE t.id = $1`, id)); err != nil {
			return err
		}
		return audit(ctx, tx, b, "claim_type.created", "claim_type", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateClaimType201JSONResponse{Body: out, Headers: api.CreateClaimType201ResponseHeaders{
		ETag: module.Ptr(out.Version), Location: module.Location("/payroll/claim-types/%s", out.Id)}}, nil
}

func (h *Handlers) UpdateClaimType(ctx context.Context, req api.UpdateClaimTypeRequestObject) (api.UpdateClaimTypeResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("reimbursements: no body")
	}
	in := *req.Body
	var out api.ClaimType
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		var cur time.Time
		err = tx.QueryRow(ctx, `SELECT updated_at FROM claim_types WHERE id = $1 FOR NO KEY UPDATE`, req.ClaimTypeId).Scan(&cur)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !cur.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		name, limit, err := typeFields(in.Name, in.Period, in.Limit, in.LimitNote, in.Proof)
		if err != nil {
			return err
		}
		unit, rate, err := rateFields(in.BusinessLimit)
		if err != nil {
			return err
		}
		threshold, err := thresholdField(in.BillThreshold)
		if err != nil {
			return err
		}
		journeys, years, first, payUnused, err := blockFields(in.JourneyBlock, in.PayUnused, in.Group, in.Period)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE claim_types SET name = $2, claim_group = $3, limit_amount = $4, limit_period = $5, limit_note = $6,
			proof = $7, bill_required = $8, manager_step = $9, tax_treatment = $10, active = $11, sort_order = $12, rate_unit = $13, rate_amount = $14,
			bill_threshold = $15, block_journeys = $16, block_years = $17, block_start = $18, pay_unused = $19 WHERE id = $1`,
			req.ClaimTypeId, name, string(in.Group), limit, string(in.Period), in.LimitNote, in.Proof, in.BillRequired, in.ManagerStep,
			string(in.TaxTreatment), in.Active, in.SortOrder, unit, rate, threshold, journeys, years, first, payUnused); err != nil {
			return err
		}
		if out, err = scanType(tx.QueryRow(ctx, `SELECT `+typeCols+` FROM claim_types t WHERE t.id = $1`, req.ClaimTypeId)); err != nil {
			return err
		}
		return audit(ctx, tx, b, "claim_type.updated", "claim_type", req.ClaimTypeId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.UpdateClaimType200JSONResponse{Body: out, Headers: api.UpdateClaimType200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

func (h *Handlers) AddSuggestedClaimTypes(ctx context.Context, _ api.AddSuggestedClaimTypesRequestObject) (api.AddSuggestedClaimTypesResponseObject, error) {
	var out api.ClaimTypes
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		s, err := claimplan.SuggestedOn(today)
		if err != nil {
			return err
		}
		have, err := readTypes(ctx, tx, false)
		if err != nil {
			return err
		}
		taken := map[string]bool{}
		for _, t := range have {
			taken[t.Code] = true
		}
		added := 0
		for i, t := range s.Types {
			if taken[t.Code] {
				continue
			}
			var limit *string
			if t.Period != claimplan.NoLimit {
				limit = module.Ptr(t.Limit.String())
			}
			if _, err := tx.Exec(ctx, `INSERT INTO claim_types (tenant_id, code, name, claim_group, limit_amount, limit_period, limit_note, proof,
				bill_required, manager_step, tax_treatment, active, sort_order, source) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true, $12, $13)`,
				b.TenantID, t.Code, t.Name, string(t.Group), limit, string(t.Period), t.LimitNote, t.Proof, t.BillRequired, t.ManagerStep,
				string(t.Tax), i+1, s.Source.Ref); err != nil {
				return err
			}
			added++
		}
		if out, err = typesAnswer(ctx, tx); err != nil {
			return err
		}
		if added == 0 {
			return nil
		}
		return audit(ctx, tx, b, "claim_type.suggested_added", "claim_types", "")
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AddSuggestedClaimTypes200JSONResponse{Body: out}, nil
}

// ---- Claims ----

const claimSelect = `SELECT c.id, c.number, t.id, t.code, t.name, c.claim_group, c.expense_date, c.amount::text, c.purpose,
	p.id, p.name, c.bill_kept, c.status, u.display_name, c.submitted_at, c.manager_decided_at, c.verified_at, c.rejected_at,
	c.reject_reason, c.withdrawn_at, e.id, e.employee_code, ` + personName + `, c.approval_request_id,
	to_char(app.reimbursement_paid_period(c.id), 'YYYY-MM'), c.rate_unit, c.rate_amount::text, c.quantity::text,
	round(c.rate_amount * c.quantity, 2)::text, c.rate_excess::text, c.manager_excess_reason, c.payroll_excess_reason,
	c.sent_back_note, c.sent_back_at,
	(SELECT n.number FROM reimbursement_claims n WHERE n.tenant_id = c.tenant_id AND n.resubmits_claim_id = c.id),
	(SELECT o.number FROM reimbursement_claims o WHERE o.tenant_id = c.tenant_id AND o.id = c.resubmits_claim_id)
	FROM reimbursement_claims c
	JOIN claim_types t ON t.tenant_id = c.tenant_id AND t.id = c.claim_type_id
	JOIN employees e ON e.tenant_id = c.tenant_id AND e.id = c.employee_id
	LEFT JOIN projects p ON p.tenant_id = c.tenant_id AND p.id = c.project_id
	LEFT JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.approver_user_id `

const personName = `concat_ws(' ', coalesce(nullif(e.preferred_name, ''), e.first_name), e.last_name)`

type claimRow struct {
	claim    api.Claim
	employee api.RunPeople
	request  *openapi_types.UUID
}

// scanClaims reads claims with their bills (those the caller may read: the claimant, the claim's
// approver and salary readers, by row security).
func scanClaims(ctx context.Context, tx db.Tx, rows pgx.Rows) ([]claimRow, error) {
	list, err := scanClaimRows(rows)
	if err != nil || len(list) == 0 {
		return list, err
	}
	ids := make([]openapi_types.UUID, len(list))
	at := make(map[openapi_types.UUID]int, len(list))
	for i, r := range list {
		ids[i], at[r.claim.Id] = r.claim.Id, i
	}
	// The bills and then their files are each read once (MATERIALIZED), the files by their ids (an
	// index condition): a join the planner ran as a loop read every file of the company, under its
	// row security, once per bill (performance follow-up 3).
	frows, err := tx.Query(ctx, `WITH x AS MATERIALIZED (SELECT tenant_id, claim_id, file_id, created_at FROM reimbursement_claim_files
		    WHERE claim_id = ANY($1) AND removed_at IS NULL),
		f AS MATERIALIZED (SELECT f.tenant_id, `+files.InfoColumns+` FROM files f WHERE f.id = ANY (ARRAY(SELECT file_id FROM x)))
		SELECT x.claim_id, `+files.InfoColumns+` FROM x JOIN f ON f.tenant_id = x.tenant_id AND f.id = x.file_id
		ORDER BY x.created_at, f.id`, ids)
	if err != nil {
		return nil, err
	}
	defer frows.Close()
	for frows.Next() {
		var claim openapi_types.UUID
		f, err := files.ScanInfo(frows, &claim)
		if err != nil {
			return nil, err
		}
		if i, ok := at[claim]; ok {
			list[i].claim.Bills = append(list[i].claim.Bills, f)
		}
	}
	return list, frows.Err()
}

func scanClaimRows(rows pgx.Rows) ([]claimRow, error) {
	defer rows.Close()
	out := []claimRow{}
	for rows.Next() {
		var r claimRow
		c := &r.claim
		c.Bills = []api.FileInfo{}
		var group, status string
		var projectID *openapi_types.UUID
		var projectName *string
		var unit, rate, qty, allowed *string
		var excess string
		var mgrReason, payReason, backNote, againNumber *string
		var backAt *time.Time
		if err := rows.Scan(&c.Id, &c.Number, &c.Type.Id, &c.Type.Code, &c.Type.Name, &group, &c.ExpenseDate.Time, &c.Value, &c.Purpose,
			&projectID, &projectName, &c.BillKept, &status, &c.Approver, &c.SubmittedAt, &c.ManagerDecidedAt, &c.VerifiedAt, &c.RejectedAt,
			&c.RejectReason, &c.WithdrawnAt, &r.employee.Id, &r.employee.Code, &r.employee.Name, &r.request, &c.PaidPeriod,
			&unit, &rate, &qty, &allowed, &excess, &mgrReason, &payReason, &backNote, &backAt, &againNumber, &c.Replaces); err != nil {
			return nil, err
		}
		// Sent back to the employee with a note (Z-26b; D-18 (2)), and the claim made again.
		if backNote != nil && backAt != nil {
			c.SentBack = &struct {
				At           time.Time `json:"at"`
				ClaimedAgain *string   `json:"claimedAgain"`
				Note         string    `json:"note"`
			}{At: *backAt, ClaimedAgain: againNumber, Note: *backNote}
		}
		if unit != nil && rate != nil && qty != nil && allowed != nil {
			c.BusinessLimit = &struct {
				Allowed       api.Rupees        `json:"allowed"`
				Excess        api.Rupees        `json:"excess"`
				ManagerReason *string           `json:"managerReason"`
				PayrollReason *string           `json:"payrollReason"`
				PerUnit       api.Rupees        `json:"perUnit"`
				Quantity      api.Quantity      `json:"quantity"`
				Unit          api.ClaimRateUnit `json:"unit"`
			}{Allowed: *allowed, PerUnit: *rate, Excess: excess, ManagerReason: mgrReason, PayrollReason: payReason, Quantity: *qty, Unit: api.ClaimRateUnit(*unit)}
		}
		c.Type.Group, c.Status = api.ClaimGroup(group), api.ClaimStatus(status)
		if projectID != nil && projectName != nil {
			c.Project = &struct {
				Id   openapi_types.UUID `json:"id"`
				Name string             `json:"name"`
			}{Id: *projectID, Name: *projectName}
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func readClaim(ctx context.Context, tx db.Tx, id openapi_types.UUID) (claimRow, error) {
	rows, err := tx.Query(ctx, claimSelect+`WHERE c.id = $1`, id)
	if err != nil {
		return claimRow{}, err
	}
	list, err := scanClaims(ctx, tx, rows)
	if err != nil {
		return claimRow{}, err
	}
	if len(list) == 0 {
		return claimRow{}, module.NotFound()
	}
	return list[0], nil
}

// used is what the employee has claimed of a type in the tax year starting on from (not
// rejected, withdrawn or sent back).
func used(ctx context.Context, tx db.Tx, employee, typeID openapi_types.UUID, from time.Time) (statutory.Paise, error) {
	var s string
	if err := tx.QueryRow(ctx, `SELECT coalesce(sum(amount), 0)::text FROM reimbursement_claims
		WHERE employee_id = $1 AND claim_type_id = $2 AND expense_date >= $3 AND expense_date < $3::date + interval '1 year'
		  AND status NOT IN ('rejected', 'withdrawn', 'sent_back')`, employee, typeID, from).Scan(&s); err != nil {
		return 0, err
	}
	return paise(s)
}

func (h *Handlers) GetMyReimbursements(ctx context.Context, _ api.GetMyReimbursementsRequestObject) (api.GetMyReimbursementsResponseObject, error) {
	out := api.MyReimbursements{Claims: []api.Claim{}}
	empty(&out.Types)
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		start := claimplan.TaxYearStart(today)
		out.TaxYear.Start, out.TaxYear.End = openapi_types.Date{Time: start}, openapi_types.Date{Time: start.AddDate(1, 0, -1)}
		if err := tx.QueryRow(ctx, `SELECT u.display_name FROM users u WHERE u.id = app.leave_approver($1)`, me).Scan(&out.Approver); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		rules, err := claimRules(ctx, tx)
		if err != nil {
			return err
		}
		out.Rules = rulesAnswer(rules)
		types, err := readTypes(ctx, tx, true)
		if err != nil {
			return err
		}
		for _, t := range types {
			pt, err := planType(t)
			if err != nil {
				return err
			}
			// A tax-free benefit type is not offered while the company has them off (IMP-166).
			if !rules.Offers(pt) {
				continue
			}
			u, err := used(ctx, tx, me, t.Id, start)
			if err != nil {
				return err
			}
			item := add(&out.Types)
			item.Type, item.Used = t, u.String()
			if y := pt.YearLimit(); y != nil {
				item.YearLimit, item.Left = module.Ptr(y.String()), module.Ptr(max(0, *y-u).String())
			}
		}
		rows, err := tx.Query(ctx, claimSelect+`WHERE c.employee_id = $1 ORDER BY c.submitted_at DESC, c.number DESC`, me)
		if err != nil {
			return err
		}
		list, err := scanClaims(ctx, tx, rows)
		if err != nil {
			return err
		}
		var claimed, waiting, verified statutory.Paise
		for _, r := range list {
			out.Claims = append(out.Claims, r.claim)
			if r.claim.ExpenseDate.Time.Before(start) {
				continue
			}
			v, err := paise(r.claim.Value)
			if err != nil {
				return err
			}
			switch r.claim.Status {
			case api.ClaimStatusSubmitted, api.ClaimStatusApproved:
				waiting += v
				out.Totals.WaitingClaims++
			case api.ClaimStatusVerified:
				verified += v
				out.Totals.VerifiedClaims++
			default:
				continue
			}
			claimed += v
			out.Totals.Claims++
		}
		out.Totals.Claimed, out.Totals.Waiting, out.Totals.Verified = claimed.String(), waiting.String(), verified.String()
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMyReimbursements200JSONResponse{Body: out}, nil
}

func (h *Handlers) SubmitMyReimbursement(ctx context.Context, req api.SubmitMyReimbursementRequestObject) (api.SubmitMyReimbursementResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("reimbursements: no body")
	}
	in := *req.Body
	var out api.Claim
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		// One claim at a time per person, so the limit check holds.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('reimbursement-claim:' || $1::text, 0))`, me); err != nil {
			return err
		}
		t, err := scanType(tx.QueryRow(ctx, `SELECT `+typeCols+` FROM claim_types t WHERE t.id = $1 AND t.active`, in.TypeId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.Invalid("/typeId", "unknown", "Choose an active claim type.")
		}
		if err != nil {
			return err
		}
		pt, err := planType(t)
		if err != nil {
			return err
		}
		day := in.ExpenseDate.Time
		if day.After(today) || day.Before(claimplan.TaxYearStart(today).AddDate(-1, 0, 0)) {
			return module.Invalid("/expenseDate", "range", "The expense date cannot be in the future or before last tax year.")
		}
		purpose := strings.TrimSpace(in.Purpose)
		if n := len([]rune(purpose)); n < 3 || n > 300 {
			return module.Invalid("/purpose", "length", "Say what it was for, in 3 to 300 characters.")
		}
		value, err := paise(in.Value)
		if err != nil {
			return module.Invalid("/value", "format", "Enter an amount in rupees.")
		}
		qty, err := quantity(in.Quantity)
		if err != nil {
			return err
		}
		if _, _, err := claimplan.RateExcess(pt, value, qty); errors.Is(err, claimplan.ErrQuantity) {
			if pt.Rate == nil {
				return module.Invalid("/quantity", "not_rated", t.Name+" has no limit per km, night or day: leave the quantity out.")
			}
			return module.Invalid("/quantity", "required", fmt.Sprintf("Say how many %ss, more than zero.", pt.Rate.Unit))
		}
		u, err := used(ctx, tx, me, t.Id, claimplan.TaxYearStart(day))
		if err != nil {
			return err
		}
		// Z-26g (D-18 (8)): the type's journey block, under the same lock as the limit.
		if bl := pt.Block; bl != nil {
			from, to := bl.Span(day)
			var n int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM reimbursement_claims WHERE employee_id = $1 AND claim_type_id = $2
				AND expense_date >= make_date($3, 1, 1) AND expense_date <= make_date($4, 12, 31)
				AND status NOT IN ('rejected', 'withdrawn', 'sent_back')`, me, t.Id, from, to).Scan(&n); err != nil {
				return err
			}
			if bl.Check(n) != nil {
				return module.Invalid("/expenseDate", "block_used", fmt.Sprintf("%s allows %d journey(s) in the %d to %d block, and they are claimed.", t.Name, bl.Journeys, from, to))
			}
		}
		// The company's claim settings in force today (IMP-166); the database checks the claim
		// against the same version.
		rules, err := claimRules(ctx, tx)
		if err != nil {
			return err
		}
		var bills []openapi_types.UUID
		if in.BillFileIds != nil {
			bills = *in.BillFileIds
		}
		var over *claimplan.OverLimit
		switch err := claimplan.CheckClaim(rules, pt, value, u, in.BillKept, len(bills)); {
		case errors.Is(err, claimplan.ErrBenefitOff):
			return errBenefitOff()
		case errors.Is(err, claimplan.ErrTooManyBills):
			return module.Invalid("/billFileIds", "too_many", fmt.Sprintf("Attach at most %d bills to a claim.", claimplan.MaxBills))
		case errors.Is(err, claimplan.ErrAmount):
			return module.Invalid("/value", "range", "Enter an amount more than zero and at most ₹10,00,000.")
		case errors.Is(err, claimplan.ErrBill):
			return module.Invalid("/billKept", "bill_required", t.Name+" needs a bill.")
		case errors.As(err, &over):
			return module.Invalid("/value", "over_limit", fmt.Sprintf("Only ₹%s of your %s limit is left this year.", over.Left, t.Name))
		case errors.Is(err, claimplan.ErrBillUpload):
			return module.Invalid("/billFileIds", "bill_required", fmt.Sprintf("Upload the bill: a %s claim above ₹%s needs one.", t.Name, rules.ThresholdFor(pt)))
		case err != nil:
			return err
		}
		if err := usableBills(ctx, tx, b, bills); err != nil {
			return err
		}
		// Claiming again a claim payroll sent back (Z-26b; D-18 (2)): the caller's own, once.
		if in.ReplacesClaimId != nil {
			var status string
			var again bool
			err := tx.QueryRow(ctx, `SELECT o.status, EXISTS (SELECT 1 FROM reimbursement_claims n WHERE n.resubmits_claim_id = o.id)
				FROM reimbursement_claims o WHERE o.id = $1 AND o.employee_id = $2`, *in.ReplacesClaimId, me).Scan(&status, &again)
			if errors.Is(err, pgx.ErrNoRows) || (err == nil && status != "sent_back") {
				return module.Invalid("/replacesClaimId", "not_sent_back", "Claim again only a claim of yours that payroll sent back.")
			}
			if err != nil {
				return err
			}
			if again {
				return module.Conflict("claimed_again", "This claim has been claimed again already.")
			}
		}
		if in.ProjectId != nil {
			var member bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM project_assignments a WHERE a.employee_id = $1 AND a.project_id = $2)`,
				me, *in.ProjectId).Scan(&member); err != nil {
				return err
			}
			if !member {
				return module.Invalid("/projectId", "not_assigned", "Choose a project you are assigned to.")
			}
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT uuidv7()`).Scan(&id); err != nil {
			return err
		}
		var request *openapi_types.UUID
		// Every claim goes to the manager first while the company has it so (IMP-166, the default);
		// otherwise the type decides (IMP-111).
		if rules.ManagerStep(pt) {
			var approver *openapi_types.UUID
			if err := tx.QueryRow(ctx, `SELECT app.leave_approver($1)`, me).Scan(&approver); err != nil {
				return err
			}
			// Without an approver the claim goes straight to payroll (IMP-111 default 4).
			if approver != nil && approver.String() != b.UserID {
				var apr openapi_types.UUID
				if err := tx.QueryRow(ctx, `INSERT INTO approval_requests (tenant_id, request_type, subject_id, requested_by_user_id)
					VALUES ($1, $2, $3, $4) RETURNING id`, b.TenantID, RequestType, id, b.UserID).Scan(&apr); err != nil {
					return err
				}
				if _, err := tx.Exec(ctx, `INSERT INTO approval_steps (tenant_id, approval_request_id, step_number, approver_user_id) VALUES ($1, $2, 1, $3)`,
					b.TenantID, apr, *approver); err != nil {
					return err
				}
				request = &apr
			}
		}
		// The bills go in first; their claim reference is checked at commit (migration 00079).
		for _, f := range bills {
			if _, err := tx.Exec(ctx, `INSERT INTO reimbursement_claim_files (tenant_id, claim_id, employee_id, file_id) VALUES ($1, $2, $3, $4)`,
				b.TenantID, id, me, f); err != nil {
				return err
			}
		}
		var qtyText *string
		if qty != nil {
			qtyText = module.Ptr(statutory.Paise(*qty).String())
		}
		if _, err := tx.Exec(ctx, `INSERT INTO reimbursement_claims (id, tenant_id, employee_id, claim_type_id, expense_date, amount, purpose,
			project_id, bill_kept, approval_request_id, quantity, resubmits_claim_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
			id, b.TenantID, me, t.Id, day, value.String(), purpose, in.ProjectId, in.BillKept, request, qtyText, in.ReplacesClaimId); err != nil {
			return err
		}
		if request != nil {
			var approver string
			if err := tx.QueryRow(ctx, `SELECT approver_user_id::text FROM approval_steps WHERE approval_request_id = $1`, *request).Scan(&approver); err != nil {
				return err
			}
			if err := module.Notify(ctx, tx, module.Notice{Type: "claim.approval_requested", Users: []string{approver}, Email: true}); err != nil {
				return err
			}
		} else if err := NotifyPayroll(ctx, tx, b.UserID); err != nil {
			return err
		}
		r, err := readClaim(ctx, tx, id)
		if err != nil {
			return err
		}
		out = r.claim
		return audit(ctx, tx, b, "reimbursement.submitted", "reimbursement_claim", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.SubmitMyReimbursement201JSONResponse{Body: out, Headers: api.SubmitMyReimbursement201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, out.Id)), Location: module.Location("/me/reimbursements")}}, nil
}

func (h *Handlers) WithdrawMyReimbursement(ctx context.Context, req api.WithdrawMyReimbursementRequestObject) (api.WithdrawMyReimbursementResponseObject, error) {
	var out api.Claim
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		// Lock the claim, then its approval rows, in the order a decision takes them.
		var status string
		var request *openapi_types.UUID
		err = tx.QueryRow(ctx, `SELECT status, approval_request_id FROM reimbursement_claims WHERE id = $1 AND employee_id = $2 FOR NO KEY UPDATE`,
			req.ClaimId, me).Scan(&status, &request)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if status != "submitted" && status != "approved" {
			return module.Conflict("not_pending", "Only a claim payroll has not verified can be withdrawn.")
		}
		if _, err := tx.Exec(ctx, `UPDATE reimbursement_claims SET status = 'withdrawn' WHERE id = $1`, req.ClaimId); err != nil {
			return err
		}
		if request != nil {
			if _, err := tx.Exec(ctx, `UPDATE approval_requests SET status = 'cancelled', decided_at = now() WHERE id = $1 AND status = 'pending'`, *request); err != nil {
				return err
			}
		}
		r, err := readClaim(ctx, tx, req.ClaimId)
		if err != nil {
			return err
		}
		out = r.claim
		return audit(ctx, tx, b, "reimbursement.withdrawn", "reimbursement_claim", req.ClaimId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.WithdrawMyReimbursement200JSONResponse{Body: out}, nil
}

// RemoveMyReimbursementBill removes a bill from the caller's claim while no one has acted on it
// (Z-26d; owner decision D-18 (5)): waiting for the approver, or gone straight to payroll and not yet
// verified, sent back or rejected. The claim keeps one bill; the removed one stays on record
// (migration 00156 guards all of it).
func (h *Handlers) RemoveMyReimbursementBill(ctx context.Context, req api.RemoveMyReimbursementBillRequestObject) (api.RemoveMyReimbursementBillResponseObject, error) {
	var out api.Claim
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		// Lock the claim, as a decision does, then look at its bills.
		var status string
		var request *openapi_types.UUID
		err = tx.QueryRow(ctx, `SELECT status, approval_request_id FROM reimbursement_claims WHERE id = $1 AND employee_id = $2 FOR NO KEY UPDATE`,
			req.ClaimId, me).Scan(&status, &request)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		var onClaim, others int
		if err := tx.QueryRow(ctx, `SELECT count(*) FILTER (WHERE file_id = $2), count(*) FILTER (WHERE file_id <> $2)
			FROM reimbursement_claim_files WHERE claim_id = $1 AND removed_at IS NULL`, req.ClaimId, req.FileId).Scan(&onClaim, &others); err != nil {
			return err
		}
		if onClaim == 0 {
			return module.NotFound()
		}
		if !(status == "submitted" || (status == "approved" && request == nil)) {
			return module.Conflict("not_removable", "Someone has acted on this claim, so its bills stay. Withdraw it and claim again.")
		}
		if others == 0 {
			return module.Conflict("last_bill", "A claim keeps at least one bill. To replace it, withdraw the claim and claim again.")
		}
		if _, err := tx.Exec(ctx, `UPDATE reimbursement_claim_files SET removed_at = now() WHERE claim_id = $1 AND file_id = $2`, req.ClaimId, req.FileId); err != nil {
			return err
		}
		r, err := readClaim(ctx, tx, req.ClaimId)
		if err != nil {
			return err
		}
		out = r.claim
		return audit(ctx, tx, b, "reimbursement.bill_removed", "reimbursement_claim", req.ClaimId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RemoveMyReimbursementBill200JSONResponse{Body: out}, nil
}

// ---- The manager step (the approvals inbox decides it) ----

// Lock locks the claim behind an approval request, before the decision takes its approval rows.
func Lock(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT 1 FROM reimbursement_claims WHERE approval_request_id = $1 FOR NO KEY UPDATE`, approvalRequest)
	return err
}

// Settle records the approver's decision on the claim behind an approval request: approved
// (on to payroll) or rejected with the approver's comment. The approvals package calls it
// inside the decision's transaction.
func Settle(ctx context.Context, tx db.Tx, approvalRequest openapi_types.UUID, approved bool, comment *string) error {
	status := "rejected"
	var excessReason *string
	if approved {
		status = "approved"
		// Approving a claim above its business limit needs the reason, as the comment (Z-26a; D-18 (1)).
		var excess bool
		if err := tx.QueryRow(ctx, `SELECT rate_excess > 0 FROM reimbursement_claims WHERE approval_request_id = $1`, approvalRequest).Scan(&excess); err != nil {
			return err
		}
		if excess {
			if comment == nil || len([]rune(*comment)) < 3 || len([]rune(*comment)) > 300 {
				return module.Invalid("/comment", "excess_reason", "This claim is above its limit: say why the excess is approved, in 3 to 300 characters.")
			}
			excessReason = comment
		}
		comment = nil
	}
	tag, err := tx.Exec(ctx, `UPDATE reimbursement_claims SET status = $2, reject_reason = $3, manager_excess_reason = $4 WHERE approval_request_id = $1 AND status = 'submitted'`,
		approvalRequest, status, comment, excessReason)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return fmt.Errorf("settle reimbursement_claims: %d submitted rows for approval request %s", tag.RowsAffected(), approvalRequest)
	}
	return nil
}

func (h *Handlers) ListTeamReimbursements(ctx context.Context, _ api.ListTeamReimbursementsRequestObject) (api.ListTeamReimbursementsResponseObject, error) {
	out := api.TeamReimbursements{}
	empty(&out.Claims)
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// KL-129: the named approver's claims, and those whose step the caller may decide today as
		// the approver's delegate or the HR holder it was escalated to (as the approvals inbox).
		rows, err := tx.Query(ctx, claimSelect+`WHERE (c.approver_user_id = $1 OR EXISTS (SELECT 1 FROM approval_steps s
			WHERE s.approval_request_id = c.approval_request_id AND s.status = 'pending' AND app.approval_step_role(s.id) IN ('escalated', 'delegate')))
			AND c.status <> 'withdrawn' ORDER BY c.submitted_at DESC, c.number DESC`, b.UserID)
		if err != nil {
			return err
		}
		list, err := scanClaims(ctx, tx, rows)
		if err != nil {
			return err
		}
		var waiting statutory.Paise
		for _, r := range list {
			if r.request == nil {
				continue
			}
			item := add(&out.Claims)
			item.Employee, item.Claim = r.employee, r.claim
			item.Approval.RequestId = *r.request
			var step openapi_types.UUID
			var stepStatus string
			if err := tx.QueryRow(ctx, `SELECT id, status FROM approval_steps WHERE approval_request_id = $1
				AND (approver_user_id = $2 OR app.approval_step_role(id) IN ('escalated', 'delegate')) ORDER BY step_number LIMIT 1`,
				*r.request, b.UserID).Scan(&step, &stepStatus); err != nil {
				return err
			}
			item.Approval.StepId, item.Approval.Pending = step, stepStatus == "pending" && r.claim.Status == api.ClaimStatusSubmitted
			if item.Approval.Pending {
				v, err := paise(r.claim.Value)
				if err != nil {
					return err
				}
				waiting += v
				out.Waiting++
			}
		}
		out.WaitingTotal = waiting.String()
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListTeamReimbursements200JSONResponse{Body: out}, nil
}

// ---- Payroll ----

func (h *Handlers) ListPayrollReimbursements(ctx context.Context, req api.ListPayrollReimbursementsRequestObject) (api.ListPayrollReimbursementsResponseObject, error) {
	var out api.PayrollReimbursements
	if s := req.Params.Status; s != nil && !s.Valid() {
		pr, _, err := answer(ctx, module.Invalid("/status", "unknown", "Filter by submitted, approved, verified, rejected or withdrawn."))
		return pr, err
	}
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		if out, err = payrollClaims(ctx, tx, req.Params.Status); err != nil {
			return err
		}
		return audit(ctx, tx, b, "reimbursement.list_viewed", "reimbursement_claims", "")
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListPayrollReimbursements200JSONResponse{Body: out}, nil
}

// payrollClaims are the claims as ListPayrollReimbursements returns them, its read check included;
// the claims export reads them too (D-75).
func payrollClaims(ctx context.Context, tx db.Tx, status *api.ClaimStatus) (api.PayrollReimbursements, error) {
	out := api.PayrollReimbursements{Claims: []api.PayrollClaim{}}
	if err := needAll(ctx, tx, codeSalaryView, codeSalaryManage, codeRunsManage); err != nil {
		return out, err
	}
	rows, err := tx.Query(ctx, claimSelect+`WHERE ($1::text IS NULL OR c.status = $1) ORDER BY c.submitted_at DESC, c.number DESC`, status)
	if err != nil {
		return out, err
	}
	list, err := scanClaims(ctx, tx, rows)
	if err != nil {
		return out, err
	}
	var toVerify, verified statutory.Paise
	for _, r := range list {
		out.Claims = append(out.Claims, api.PayrollClaim{Employee: r.employee, Claim: r.claim})
		v, err := paise(r.claim.Value)
		if err != nil {
			return out, err
		}
		switch r.claim.Status {
		case api.ClaimStatusApproved:
			toVerify += v
			out.ToVerify++
		case api.ClaimStatusVerified:
			verified += v
			out.Verified++
		}
		if !r.claim.BillKept && (r.claim.Status == api.ClaimStatusSubmitted || r.claim.Status == api.ClaimStatusApproved || r.claim.Status == api.ClaimStatusVerified) {
			out.MissingBills++
		}
	}
	out.ToVerifyTotal, out.VerifiedTotal = toVerify.String(), verified.String()
	return out, nil
}

// NotifyPayroll tells payroll (all-branch payroll.salary.manage holders, never the claimant) that
// a claim waits for verification (IMP-135).
func NotifyPayroll(ctx context.Context, tx db.Tx, claimant string) error {
	payroll, err := module.Holders(ctx, tx, codeSalaryManage, nil)
	if err != nil {
		return err
	}
	return module.Notify(ctx, tx, module.Notice{Type: "claim.submitted", Users: module.Without(payroll, claimant), Email: true})
}

// decide is payroll's verification or rejection of an approved claim, never the caller's own.
func (h *Handlers) decide(ctx context.Context, id openapi_types.UUID, status, action string, reason, excessReason *string) (api.PayrollClaim, error) {
	var out api.PayrollClaim
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		var employee openapi_types.UUID
		var cur string
		var excess bool
		err := tx.QueryRow(ctx, `SELECT employee_id, status, rate_excess > 0 FROM reimbursement_claims WHERE id = $1 FOR NO KEY UPDATE`, id).Scan(&employee, &cur, &excess)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		var self bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1)`, employee).Scan(&self); err != nil {
			return err
		}
		if self {
			return module.Refuse(httpx.Forbidden())
		}
		if cur != "approved" {
			return module.Conflict("not_pending", "Only a claim waiting for payroll can be verified, rejected or sent back.")
		}
		// Verifying a claim above its business limit needs the reason (Z-26a; D-18 (1)).
		if status != "verified" || !excess {
			excessReason = nil
		} else if excessReason == nil {
			return module.Invalid("/excessReason", "required", "This claim is above its limit: say why the excess is paid.")
		}
		// reason is the rejection's reason, or the note of a claim sent back (Z-26b).
		var rejectReason, note *string
		if status == "sent_back" {
			note = reason
		} else {
			rejectReason = reason
		}
		if _, err := tx.Exec(ctx, `UPDATE reimbursement_claims SET status = $2, reject_reason = $3, payroll_excess_reason = $4, sent_back_note = $5 WHERE id = $1`,
			id, status, rejectReason, excessReason, note); err != nil {
			return err
		}
		kind := map[string]string{"verified": "claim.approved", "rejected": "claim.rejected", "sent_back": "claim.sent_back"}[status]
		if err := module.Notify(ctx, tx, module.Notice{Type: kind, Employees: []string{employee.String()}, Email: true}); err != nil {
			return err
		}
		r, err := readClaim(ctx, tx, id)
		if err != nil {
			return err
		}
		out = api.PayrollClaim{Employee: r.employee, Claim: r.claim}
		return audit(ctx, tx, b, action, "reimbursement_claim", id.String())
	})
	return out, err
}

func (h *Handlers) VerifyPayrollReimbursement(ctx context.Context, req api.VerifyPayrollReimbursementRequestObject) (api.VerifyPayrollReimbursementResponseObject, error) {
	var excessReason *string
	if req.Body != nil && req.Body.ExcessReason != nil {
		s := strings.TrimSpace(*req.Body.ExcessReason)
		if n := len([]rune(s)); n < 3 || n > 300 {
			pr, _, err := answer(ctx, module.Invalid("/excessReason", "length", "Give the reason in 3 to 300 characters."))
			return pr, err
		}
		excessReason = &s
	}
	out, err := h.decide(ctx, req.ClaimId, "verified", "reimbursement.verified", nil, excessReason)
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.VerifyPayrollReimbursement200JSONResponse{Body: out}, nil
}

func (h *Handlers) RejectPayrollReimbursement(ctx context.Context, req api.RejectPayrollReimbursementRequestObject) (api.RejectPayrollReimbursementResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("reimbursements: no body")
	}
	reason := strings.TrimSpace(req.Body.Reason)
	if n := len([]rune(reason)); n < 3 || n > 300 {
		pr, _, err := answer(ctx, module.Invalid("/reason", "length", "Give a reason, in 3 to 300 characters."))
		return pr, err
	}
	out, err := h.decide(ctx, req.ClaimId, "rejected", "reimbursement.rejected", &reason, nil)
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RejectPayrollReimbursement200JSONResponse{Body: out}, nil
}

// SendBackPayrollReimbursement returns an approved claim to the employee with a note, to claim again
// (Z-26b; owner decision D-18 (2)).
func (h *Handlers) SendBackPayrollReimbursement(ctx context.Context, req api.SendBackPayrollReimbursementRequestObject) (api.SendBackPayrollReimbursementResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("reimbursements: no body")
	}
	note := strings.TrimSpace(req.Body.Note)
	if n := len([]rune(note)); n < 3 || n > 300 {
		pr, _, err := answer(ctx, module.Invalid("/note", "length", "Say what to change, in 3 to 300 characters."))
		return pr, err
	}
	out, err := h.decide(ctx, req.ClaimId, "sent_back", "reimbursement.sent_back", &note, nil)
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.SendBackPayrollReimbursement200JSONResponse{Body: out}, nil
}
