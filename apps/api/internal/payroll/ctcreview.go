package payroll

// CTC salaries under a statutory change (Z-24; owner decision D-16b, 2026-12-20; KL-143, KL-140;
// IMP-257). A CTC that holds the employer's costs stays fixed when a ceiling or rate changes, so the
// gross it leaves changes. Payroll reviews every salary in force on the change date whose structure
// holds the employer's costs and whose gross the rules from that date would change, with the gross
// and take-home before and after, and revises those it confirms in one step from that date, at the
// same CTC and structure. Nothing changes without that confirmation; a person left out keeps their
// gross (their CTC in effect rises: the review shows by how much). Provisional statutory defaults
// (D-10); no compliance is claimed.

import (
	"context"
	"errors"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/structure"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// esiDisabled are the employees, of those given, who are persons with a disability for the ESI
// ceiling (00138): only that, not their professional-tax class.
func esiDisabled(ctx context.Context, tx db.Tx, ids []openapi_types.UUID) (map[openapi_types.UUID]bool, error) {
	rows, err := tx.Query(ctx, `SELECT x FROM app.payroll_esi_disabled($1::uuid[]) x`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[openapi_types.UUID]bool{}
	for rows.Next() {
		var id openapi_types.UUID
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}

// componentClasses are the wage classes of salary lines, in their order.
func componentClasses(ctx context.Context, tx db.Tx, lines []api.SalaryLine) ([]string, error) {
	ids := make([]string, len(lines))
	for i, l := range lines {
		ids[i] = l.ComponentId.String()
	}
	rows, err := tx.Query(ctx, `SELECT id::text, wage_class FROM salary_components WHERE id = ANY ($1::uuid[])`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	class := map[string]string{}
	for rows.Next() {
		var id, c string
		if err := rows.Scan(&id, &c); err != nil {
			return nil, err
		}
		class[id] = c
	}
	out := make([]string, len(ids))
	for i, id := range ids {
		out[i] = class[id]
	}
	return out, rows.Err()
}

// amountsOf are salary lines as the structure engine takes them.
func amountsOf(lines []api.SalaryLine) ([]structure.Amount, error) {
	out := make([]structure.Amount, len(lines))
	for i, l := range lines {
		v, err := ParseDecimal(l.Monthly)
		if err != nil {
			return nil, err
		}
		out[i] = structure.Amount{Code: l.Code, Monthly: statutory.Paise(v)}
	}
	return out, nil
}

// takeHome is a month's gross less the employee's PF and ESI by the rules for the month of on,
// before professional tax and income tax (a DEFAULT for the adviser: the review compares, it does
// not compute pay).
func takeHome(rules *statutory.Rules, s api.PayrollSettings, classes []string, amounts []structure.Amount, gross statutory.Paise, on time.Time, disabled bool) (statutory.Paise, error) {
	end := time.Date(on.Year(), on.Month()+1, 0, 0, 0, 0, 0, time.UTC)
	out := gross
	if s.PfEnabled {
		var wages, excluded statutory.Paise
		for i, a := range amounts {
			switch classes[i] {
			case payrun.ClassWages:
				wages += a.Monthly
			case payrun.ClassExcluded:
				excluded += a.Monthly
			}
		}
		p, err := rules.PF(statutory.CodeWages(wages, excluded, payrun.ExcludedShare), end)
		if err != nil {
			return 0, err
		}
		out -= p.Employee
	}
	if s.EsiEnabled {
		from, _ := statutory.ESIPeriod(end)
		covered, err := rules.ESICovered(gross, disabled, from)
		if err != nil {
			return 0, err
		}
		if covered {
			x, err := rules.ESI(gross, true, end)
			if err != nil {
				return 0, err
			}
			out -= x.Employee
		}
	}
	return out, nil
}

// reviewItem is one salary the change would revise, with its new split.
type reviewItem struct {
	row       api.CtcReviewRow
	structure openapi_types.UUID
	split     splitCTC
}

// ctcReview lists the CTC salaries the rules from on would revise.
func ctcReview(ctx context.Context, tx db.Tx, on time.Time) ([]reviewItem, error) {
	rows, err := tx.Query(ctx, `SELECT s.id, s.employee_id, e.employee_code, `+personName+`, s.effective_from, s.annual_ctc::text, s.structure_id,
		s.monthly_gross::text, app.bound_user_is_employee(e.id)
		FROM employees e
		JOIN LATERAL (SELECT x.* FROM employee_salaries x WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id AND x.effective_from <= $1
		    ORDER BY x.effective_from DESC LIMIT 1) s ON true
		WHERE s.ctc_basis = 'with_employer_costs' AND s.effective_from < $1 AND e.status <> 'exited' AND NOT app.joiner_never_joined(e.id)
		ORDER BY lower(`+personName+`), e.employee_code`, on)
	if err != nil {
		return nil, err
	}
	var items []reviewItem
	var ids []openapi_types.UUID
	for rows.Next() {
		var it reviewItem
		var from time.Time
		if err := rows.Scan(&it.row.SalaryId, &it.row.Employee.Id, &it.row.Employee.EmployeeCode, &it.row.Employee.DisplayName, &from,
			&it.row.AnnualCtc, &it.structure, &it.row.CurrentGross, &it.row.Own); err != nil {
			rows.Close()
			return nil, err
		}
		it.row.EffectiveFrom = openapi_types.Date{Time: from}
		items = append(items, it)
		ids = append(ids, it.row.Employee.Id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, nil
	}
	disabled, err := esiDisabled(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	settings, err := readSettings(ctx, tx)
	if err != nil {
		return nil, err
	}
	rules, err := payrollRules(ctx, tx)
	if err != nil {
		return nil, err
	}
	out := items[:0]
	for _, it := range items {
		dis := disabled[it.row.Employee.Id]
		x, err := split(ctx, tx, it.structure, it.row.AnnualCtc, false, on, dis)
		if err != nil {
			return nil, err
		}
		current, err := ParseDecimal(it.row.CurrentGross)
		if err != nil {
			return nil, err
		}
		if x.gross == statutory.Paise(current) {
			continue
		}
		it.split = x
		it.row.NewGross = x.gross.String()
		// The current lines, by the new rules: their take-home, and what they cost if left out.
		saved, err := readSalaries(ctx, tx, it.row.Employee.Id, &it.row.SalaryId)
		if err != nil {
			return nil, err
		}
		oldClasses, err := componentClasses(ctx, tx, saved[0].Lines)
		if err != nil {
			return nil, err
		}
		oldAmounts, err := amountsOf(saved[0].Lines)
		if err != nil {
			return nil, err
		}
		newClasses, err := componentClasses(ctx, tx, x.lines)
		if err != nil {
			return nil, err
		}
		newAmounts, err := amountsOf(x.lines)
		if err != nil {
			return nil, err
		}
		was, err := takeHome(rules, settings, oldClasses, oldAmounts, statutory.Paise(current), on, dis)
		if err != nil {
			return nil, err
		}
		now, err := takeHome(rules, settings, newClasses, newAmounts, x.gross, on, dis)
		if err != nil {
			return nil, err
		}
		r, err := ctcReserve(rules, settings, oldClasses, on, dis)
		if err != nil {
			return nil, err
		}
		pf, esi, gratuity, err := r.CostsOn(oldAmounts, statutory.Paise(current))
		if err != nil {
			return nil, err
		}
		it.row.CurrentTakeHome, it.row.NewTakeHome = was.String(), now.String()
		it.row.CtcIfUnchanged = (12 * (statutory.Paise(current) + pf + esi + gratuity)).String()
		out = append(out, it)
	}
	return out, nil
}

func (h *Handlers) GetCtcReview(ctx context.Context, req api.GetCtcReviewRequestObject) (api.GetCtcReviewResponseObject, error) {
	out := api.CtcReview{EffectiveFrom: req.Params.EffectiveFrom, Data: []api.CtcReviewRow{}}
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		items, err := ctcReview(ctx, tx, req.Params.EffectiveFrom.Time)
		if err != nil {
			return err
		}
		for _, it := range items {
			out.Data = append(out.Data, it.row)
		}
		// D-80 (4): everyone's CTC, a sensitive view of others.
		return db.RecordSensitiveRead(ctx, tx, b, "employee_salary.ctc_review_viewed", "payroll_settings", b.TenantID, httpx.RequestIDFrom(ctx), "salary", "", nil)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetCtcReview200JSONResponse{Body: out}, nil
}

func (h *Handlers) ConfirmCtcReview(ctx context.Context, req api.ConfirmCtcReviewRequestObject) (api.ConfirmCtcReviewResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.CtcReviewResult
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		reason := strings.TrimSpace(in.Reason)
		if len(reason) < 3 {
			return module.Invalid("/reason", "required", "Say why the salaries change.")
		}
		if len(in.Employees) == 0 {
			return module.Invalid("/employees", "required", "Choose at least one person to revise.")
		}
		items, err := ctcReview(ctx, tx, in.EffectiveFrom.Time)
		if err != nil {
			return err
		}
		listed := map[openapi_types.UUID]reviewItem{}
		for _, it := range items {
			listed[it.row.Employee.Id] = it
		}
		for _, id := range in.Employees {
			it, ok := listed[id]
			if !ok {
				return module.Conflict("review_changed", "The salaries to revise have changed since the review. Review them again.")
			}
			if it.row.Own {
				return module.Refuse(httpx.Forbidden())
			}
		}
		for _, id := range in.Employees {
			it := listed[id]
			if _, err := insertSalary(ctx, tx, b, id, in.EffectiveFrom.Time, it.structure, reason, it.split); err != nil {
				return err
			}
			if err := audit(ctx, tx, b, "employee_salary.ctc_revised", "employee", id.String()); err != nil {
				return err
			}
		}
		out.Revised = len(in.Employees)
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ConfirmCtcReview201JSONResponse{Body: out}, nil
}
