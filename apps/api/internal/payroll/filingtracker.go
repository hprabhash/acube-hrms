package payroll

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/filings"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// The filing tracker (Z-28e; KL-157, KL-156 F3; Statutory.dc.html): the filings a tax year's approved
// payroll runs bring, due as the statutory rule family filing_due says (D-10, provisional until the
// payroll adviser confirms it), with payroll's record of each filed.

var quarterWords = [4]string{"Q1 (April to June)", "Q2 (July to September)", "Q3 (October to December)", "Q4 (January to March)"}

// monthTotals are a wage month's deductions across its approved or paid runs.
type monthTotals struct {
	period                time.Time
	tds, pf, esi, pt, lwf statutory.Paise
}

// trackedFiling is one filing before its record is joined.
type trackedFiling struct {
	api.StatutoryFiling
	due time.Time
}

// taxYearFilings derives the tax year's filings (taxYear by its first calendar year).
// The second result names the company's PT state when it has no due date (UX-D-038), else is empty.
func taxYearFilings(ctx context.Context, tx db.Tx, taxYear int, rules *statutory.Rules) ([]trackedFiling, string, error) {
	var unset string
	ptUnset := &unset
	from := time.Date(taxYear, time.April, 1, 0, 0, 0, 0, time.UTC)
	rows, err := tx.Query(ctx, `SELECT r.period, coalesce(sum(l.tds), 0)::text,
		coalesce(sum(l.pf_employee + l.pf_employer_epf + l.pf_eps + l.pf_edli + l.pf_admin), 0)::text,
		coalesce(sum(l.esi_employee + l.esi_employer), 0)::text, coalesce(sum(l.pt), 0)::text,
		coalesce(sum(l.lwf_employee + l.lwf_employer), 0)::text
		FROM payroll_runs r JOIN payroll_run_lines l ON l.tenant_id = r.tenant_id AND l.run_id = r.id
		WHERE r.status IN ('approved', 'disbursed') AND r.period >= $1 AND r.period < $2
		GROUP BY r.period ORDER BY r.period`, from, from.AddDate(1, 0, 0))
	if err != nil {
		return nil, "", err
	}
	var months []monthTotals
	for rows.Next() {
		var m monthTotals
		var a [5]string
		if err := rows.Scan(&m.period, &a[0], &a[1], &a[2], &a[3], &a[4]); err != nil {
			rows.Close()
			return nil, "", err
		}
		var errs [5]error
		for i, p := range []*statutory.Paise{&m.tds, &m.pf, &m.esi, &m.pt, &m.lwf} {
			*p, errs[i] = paise(a[i])
		}
		if err := errors.Join(errs[:]...); err != nil {
			rows.Close()
			return nil, "", err
		}
		months = append(months, m)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, "", err
	}
	// The company's PT and LWF states (payroll settings) and the PT statement's period (output settings).
	var ptCode, lwfState *string
	if err := tx.QueryRow(ctx, `SELECT pt_code, lwf_state FROM payroll_settings WHERE tenant_id = app.current_tenant_id()`).Scan(&ptCode, &lwfState); err != nil &&
		!errors.Is(err, pgx.ErrNoRows) {
		return nil, "", err
	}
	var frequency, threshold string
	if err := tx.QueryRow(ctx, `SELECT pt_statement_frequency, pt_quarterly_threshold::text FROM statutory_output_settings
		WHERE tenant_id = app.current_tenant_id()`).Scan(&frequency, &threshold); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, "", err
	}
	if frequency == "" {
		frequency, threshold = defaultPTFrequency, defaultPTThreshold
	}
	atOrBelow, err := paise(threshold)
	if err != nil {
		return nil, "", err
	}

	var out []trackedFiling
	add := func(kind api.StatutoryFilingKind, period, name, label, authority string, due time.Time, amount *statutory.Paise) {
		f := api.StatutoryFiling{Kind: kind, Period: period, Name: name, PeriodLabel: label, Authority: authority,
			DueDate: openapi_types.Date{Time: due}}
		if amount != nil {
			f.Deducted = module.Ptr(api.Rupees(amount.String()))
		}
		out = append(out, trackedFiling{StatutoryFiling: f, due: due})
	}
	quarters := map[int]bool{}
	pt := map[string]int{} // a PT statement period's index in out
	for _, m := range months {
		rule, err := rules.FilingDue(m.period)
		if err != nil {
			return nil, "", err
		}
		key, label := m.period.Format("2006-01"), monthLabel(m.period)
		if m.tds > 0 {
			add(api.TdsDeposit, key, "TDS deposit (salary)", label, "Income Tax", rule.MonthlyDue(statutory.FilingTDSDeposit, m.period), &m.tds)
		}
		if m.pf > 0 {
			add(api.Pf, key, "PF (ECR and payment)", label, "EPFO", rule.MonthlyDue(statutory.FilingPF, m.period), &m.pf)
		}
		if m.esi > 0 {
			add(api.Esi, key, "ESI contribution", label, "ESIC", rule.MonthlyDue(statutory.FilingESI, m.period), &m.esi)
		}
		quarters[quarterOf(m.period)] = true
		// The professional tax statement: monthly, or the quarter's (IMP-191), due as the PT register says.
		if m.pt > 0 && ptCode != nil {
			quarterly := frequency == filings.PTQuarterly || (frequency == filings.PTByAmount && m.pt <= atOrBelow)
			due, _ := filings.PTDue(m.period, quarterly)
			end := m.period
			if quarterly {
				end = time.Date(due.Year(), due.Month()-1, 1, 0, 0, 0, 0, time.UTC)
			}
			// UX-D-038 (D-80 (10)): the state's own days when payroll set them; else Karnataka's s.6A
			// rule for KA, and for any other state no due date, so its statements wait until one is set.
			set := true
			if d, ok := rule.PTDue(*ptCode, end); ok {
				due = d
			} else if *ptCode != "KA" {
				*ptUnset, set = stateName(*ptCode), false
			}
			if set {
				k := end.Format("2006-01")
				ptLabel := label
				if quarterly {
					ptLabel = "Quarter to " + monthLabel(end)
				}
				if i, ok := pt[k]; ok { // the quarter's statement so far
					sum, err := paise(string(*out[i].Deducted))
					if err != nil {
						return nil, "", err
					}
					out[i].Deducted = module.Ptr(api.Rupees((sum + m.pt).String()))
					out[i].PeriodLabel = ptLabel
				} else {
					amount := m.pt
					add(api.Pt, k, "Professional tax statement", ptLabel, stateName(*ptCode), due, &amount)
					pt[k] = len(out) - 1
				}
			}
		}
		if m.lwf > 0 && lwfState != nil {
			if due, ok := rule.LWFDue(*lwfState, m.period); ok {
				amount := m.lwf
				add(api.Lwf, key, "Labour Welfare Fund", label, stateName(*lwfState), due, &amount)
			}
		}
	}
	for q := 1; q <= 4; q++ {
		if !quarters[q] {
			continue
		}
		start := time.Date(taxYear, time.Month(3*q+1), 1, 0, 0, 0, 0, time.UTC) // April, July, October, January
		rule, err := rules.FilingDue(start)
		if err != nil {
			return nil, "", err
		}
		add(api.TdsStatement, fmt.Sprintf("%d-%02d-Q%d", taxYear, (taxYear+1)%100, q), "TDS statement, Form 138", quarterWords[q-1], "Income Tax",
			rule.StatementDue(taxYear, q), nil)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if !out[i].due.Equal(out[j].due) {
			return out[i].due.Before(out[j].due)
		}
		return out[i].Kind < out[j].Kind
	})
	return out, unset, nil
}

// quarterOf is a month's quarter of the tax year (April to June is 1).
func quarterOf(m time.Time) int { return (int(m.Month())+8)%12/3 + 1 }

func monthLabel(m time.Time) string { return m.Format("January 2006") }

// stateName is a PT code's or LWF state's name (Karnataka), else the code.
func stateName(code string) string {
	if n, ok := filings.StateName(code); ok {
		return n
	}
	if state, _, cut := strings.Cut(code, "-"); cut {
		if n, ok := filings.StateName(state); ok {
			return n
		}
	}
	return code
}

// filingRecords are the company's records of the tax year's filings, by kind and period.
func filingRecords(ctx context.Context, tx db.Tx) (map[string]*api.StatutoryFilingRecord, error) {
	rows, err := tx.Query(ctx, `SELECT f.kind, f.period, f.filed_on, f.reference, f.bsr_code, f.amount::text, f.note,
		coalesce(u.display_name, ''), f.updated_at
		FROM statutory_filing_records f LEFT JOIN users u ON u.tenant_id = f.tenant_id AND u.id = f.recorded_by`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]*api.StatutoryFilingRecord{}
	for rows.Next() {
		var kind, period string
		var r api.StatutoryFilingRecord
		var filed time.Time
		var amount *string
		if err := rows.Scan(&kind, &period, &filed, &r.Reference, &r.BsrCode, &amount, &r.Note, &r.RecordedBy, &r.RecordedAt); err != nil {
			return nil, err
		}
		r.FiledOn = openapi_types.Date{Time: filed}
		if amount != nil {
			r.Paid = module.Ptr(api.Rupees(*amount))
		}
		out[kind+"/"+period] = &r
	}
	return out, rows.Err()
}

// filingDueSource is the source of the filing_due version in force today and whether the adviser
// confirmed it (D-10).
func filingDueSource(stored []storedRule, today time.Time) (string, bool) {
	source, confirmed := "", false
	for _, s := range stored {
		if s.Family == "filing_due" && !s.EffectiveFrom.After(today) {
			source, confirmed = s.Source.Ref, s.ConfirmedAt != nil
		}
	}
	return source, confirmed
}

func (h *Handlers) ListStatutoryFilings(ctx context.Context, req api.ListStatutoryFilingsRequestObject) (api.ListStatutoryFilingsResponseObject, error) {
	var out api.StatutoryFilingList
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, codeRunsManage, codeFilingsExport); err != nil {
			return err
		}
		stored, err := readStoredRules(ctx, tx)
		if err != nil {
			return err
		}
		list := make([]statutory.FamilyVersion, 0, len(stored))
		for _, s := range stored {
			list = append(list, s.FamilyVersion)
		}
		rules, err := statutory.FromVersions(list)
		if err != nil {
			return err
		}
		filingsDue, ptUnset, err := taxYearFilings(ctx, tx, req.Params.TaxYear, rules)
		if err != nil {
			return err
		}
		records, err := filingRecords(ctx, tx)
		if err != nil {
			return err
		}
		var today time.Time
		if err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = app.current_tenant_id()`).Scan(&today); err != nil {
			return err
		}
		source, confirmed := filingDueSource(stored, today)
		out = api.StatutoryFilingList{TaxYear: fmt.Sprintf("%d-%02d", req.Params.TaxYear, (req.Params.TaxYear+1)%100), Provisional: !confirmed,
			Source: source, Filings: make([]api.StatutoryFiling, 0, len(filingsDue))}
		if ptUnset != "" {
			out.PtDueUnset = &ptUnset
		}
		for _, f := range filingsDue {
			f.Record = records[string(f.Kind)+"/"+f.Period]
			out.Filings = append(out.Filings, f.StatutoryFiling)
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListStatutoryFilings200JSONResponse{Body: out}, nil
}

// taxYearOfFiling is the tax year (by its first calendar year) a filing's period belongs to.
func taxYearOfFiling(kind api.StatutoryFilingKind, period string) (int, bool) {
	if kind == api.TdsStatement {
		var y, y2, q int
		if _, err := fmt.Sscanf(period, "%4d-%2d-Q%1d", &y, &y2, &q); err != nil || (y+1)%100 != y2 {
			return 0, false
		}
		return y, true
	}
	m, err := time.Parse("2006-01", period)
	if err != nil {
		return 0, false
	}
	if m.Month() < time.April {
		return m.Year() - 1, true
	}
	return m.Year(), true
}

func (h *Handlers) RecordStatutoryFiling(ctx context.Context, req api.RecordStatutoryFilingRequestObject) (api.RecordStatutoryFilingResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.StatutoryFilingRecord
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsManage, codeFilingsExport); err != nil {
			return err
		}
		filing, err := knownFiling(ctx, tx, req.Kind, req.Period)
		if err != nil {
			return err
		}
		var today time.Time
		if err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = app.current_tenant_id()`).Scan(&today); err != nil {
			return err
		}
		if in.FiledOn.Time.After(today) {
			return module.Invalid("/filedOn", "future", "Enter a day on or before today.")
		}
		if in.BsrCode != nil && req.Kind != api.TdsDeposit {
			return module.Invalid("/bsrCode", "not_allowed", "A BSR code is for a TDS deposit only.")
		}
		var amount *string
		if in.Paid != nil {
			p, err := paise(string(*in.Paid))
			if err != nil || p < 0 {
				return module.Invalid("/paid", "range", "Enter an amount in rupees.")
			}
			amount = module.Ptr(p.String())
		}
		if in.Note != nil {
			if n := strings.TrimSpace(*in.Note); n == "" {
				in.Note = nil
			} else {
				in.Note = &n
			}
		}
		var id string
		if err := tx.QueryRow(ctx, `INSERT INTO statutory_filing_records (tenant_id, kind, period, authority, filed_on, reference, bsr_code, amount, note, recorded_by)
			VALUES (app.current_tenant_id(), $1, $2, $3, $4, $5, $6, $7::numeric, $8, $9)
			ON CONFLICT (tenant_id, kind, period) DO UPDATE SET authority = EXCLUDED.authority, filed_on = EXCLUDED.filed_on,
			  reference = EXCLUDED.reference, bsr_code = EXCLUDED.bsr_code, amount = EXCLUDED.amount, note = EXCLUDED.note,
			  recorded_by = EXCLUDED.recorded_by, updated_at = now()
			RETURNING id::text, updated_at`, string(req.Kind), req.Period, filing.Authority, in.FiledOn.Time, in.Reference, in.BsrCode, amount, in.Note, b.UserID).
			Scan(&id, &out.RecordedAt); err != nil {
			return err
		}
		out.FiledOn, out.Reference, out.BsrCode, out.Note = in.FiledOn, in.Reference, in.BsrCode, in.Note
		if amount != nil {
			out.Paid = module.Ptr(api.Rupees(*amount))
		}
		if err := tx.QueryRow(ctx, `SELECT coalesce(display_name, '') FROM users WHERE id = $1`, b.UserID).Scan(&out.RecordedBy); err != nil {
			return err
		}
		details := map[string]string{"kind": string(req.Kind), "period": req.Period, "filedOn": in.FiledOn.Format(time.DateOnly), "reference": in.Reference}
		if in.BsrCode != nil {
			details["bsrCode"] = *in.BsrCode
		}
		if amount != nil {
			details["paid"] = *amount
		}
		return db.RecordAuditDetails(ctx, tx, b, "statutory_filing.recorded", "statutory_filing", id, httpx.RequestIDFrom(ctx), details)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RecordStatutoryFiling200JSONResponse{Body: out}, nil
}

// knownFiling is the filing of that kind and period the tax year's approved runs bring, else 404.
func knownFiling(ctx context.Context, tx db.Tx, kind api.StatutoryFilingKind, period string) (api.StatutoryFiling, error) {
	year, ok := taxYearOfFiling(kind, period)
	if !ok {
		return api.StatutoryFiling{}, module.NotFound()
	}
	rules, err := companyRules(ctx, tx)
	if err != nil {
		return api.StatutoryFiling{}, err
	}
	list, _, err := taxYearFilings(ctx, tx, year, rules)
	if err != nil {
		return api.StatutoryFiling{}, err
	}
	for _, f := range list {
		if f.Kind == kind && f.Period == period {
			return f.StatutoryFiling, nil
		}
	}
	return api.StatutoryFiling{}, module.NotFound()
}

func (h *Handlers) RemoveStatutoryFilingRecord(ctx context.Context, req api.RemoveStatutoryFilingRecordRequestObject) (api.RemoveStatutoryFilingRecordResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsManage, codeFilingsExport); err != nil {
			return err
		}
		var id string
		err := tx.QueryRow(ctx, `DELETE FROM statutory_filing_records WHERE tenant_id = app.current_tenant_id() AND kind = $1 AND period = $2
			RETURNING id::text`, string(req.Kind), req.Period).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		return db.RecordAuditDetails(ctx, tx, b, "statutory_filing.removed", "statutory_filing", id, httpx.RequestIDFrom(ctx),
			map[string]string{"kind": string(req.Kind), "period": req.Period})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveStatutoryFilingRecord204Response{}, nil
}

// trackedTDS are the tax year's TDS deposits and Form 138 receipt numbers payroll recorded in the filing
// tracker, for Form 130's Part B (Z-28e3; KL-156 F3).
func trackedTDS(ctx context.Context, tx db.Tx, taxYear int) ([]filings.TDSDeposit, [4]string, error) {
	var receipts [4]string
	rows, err := tx.Query(ctx, `SELECT kind, period, filed_on, reference, coalesce(bsr_code, '') FROM statutory_filing_records
		WHERE kind IN ('tds_deposit', 'tds_statement') ORDER BY period`)
	if err != nil {
		return nil, receipts, err
	}
	defer rows.Close()
	var deposits []filings.TDSDeposit
	for rows.Next() {
		var kind, period, reference, bsr string
		var filed time.Time
		if err := rows.Scan(&kind, &period, &filed, &reference, &bsr); err != nil {
			return nil, receipts, err
		}
		year, ok := taxYearOfFiling(api.StatutoryFilingKind(kind), period)
		if !ok || year != taxYear {
			continue
		}
		if kind == string(api.TdsStatement) {
			receipts[period[len(period)-1]-'1'] = reference
			continue
		}
		deposits = append(deposits, filings.TDSDeposit{Period: period, FiledOn: filed, Challan: reference, BSRCode: bsr})
	}
	return deposits, receipts, rows.Err()
}
