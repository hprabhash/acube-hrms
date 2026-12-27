// Package payroll serves payroll setup (PAY-003, PAY-004, PAY-007; IMP-078) on provisional
// rules under the owner's decision of 2026-12-12: the company's payroll settings, salary
// components, salary structures with a CTC preview, and employees' salary revisions. The
// database enforces who reads and writes what (migration 00029); this package answers in
// words first. Salary amounts are never logged (SEC-005); reading another person's salary
// is audited.
package payroll

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/structure"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// Handlers serves the payroll operations.
// Handlers serve payroll. Store keeps the payroll files people export (owner decision D-08,
// Z-09b2); without it those exports answer 503.
type Handlers struct {
	module.Base
	Store storage.Storage
}

type problem struct{ module.Problem }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, entity, id string) error {
	return db.RecordAudit(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx))
}

const (
	codeSettings     = "payroll.settings.manage"
	codeSalaryView   = "payroll.salary.view"
	codeSalaryManage = "payroll.salary.manage"
)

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

func needRead(ctx context.Context, tx db.Tx) error {
	return needAll(ctx, tx, codeSalaryView, codeSalaryManage, codeSettings)
}

// needSalaryRead is for reads that show people's pay: the salary codes only, not settings.
func needSalaryRead(ctx context.Context, tx db.Tx) error {
	return needAll(ctx, tx, codeSalaryView, codeSalaryManage)
}

// ---- Money ----

// ParseDecimal reads a non-negative decimal string with up to two places, as hundredths:
// rupees to paise, or a percentage to basis points.
func ParseDecimal(s string) (int64, error) {
	whole, frac, _ := strings.Cut(s, ".")
	if whole == "" || len(whole) > 10 || len(frac) > 2 {
		return 0, fmt.Errorf("payroll: %q is not a decimal with up to two places", s)
	}
	for _, r := range whole + frac {
		if r < '0' || r > '9' {
			return 0, fmt.Errorf("payroll: %q is not a decimal", s)
		}
	}
	w, err := strconv.ParseInt(whole, 10, 64)
	if err != nil {
		return 0, err
	}
	f := int64(0)
	if frac != "" {
		f, _ = strconv.ParseInt((frac + "0")[:2], 10, 64)
	}
	return w*100 + f, nil
}

func decimal(v int64) string { return statutory.Paise(v).String() }

// ---- Settings ----

func (h *Handlers) GetPayrollSettings(ctx context.Context, _ api.GetPayrollSettingsRequestObject) (api.GetPayrollSettingsResponseObject, error) {
	var out api.PayrollSettings
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		var err error
		out, err = readSettings(ctx, tx)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPayrollSettings200JSONResponse{Body: out}, nil
}

func readSettings(ctx context.Context, tx db.Tx) (api.PayrollSettings, error) {
	s := defaultSettings()
	var basis, regime, rule, rounding, gRules string
	var pt, lwf *string
	// The most people employed on a day of the last 12 months (Z-22b); null to callers without
	// payroll settings access.
	if err := tx.QueryRow(ctx, `SELECT app.gratuity_peak_headcount(`+companyToday+`)`).Scan(&s.GratuityPeakHeadcount); err != nil {
		return s, err
	}
	err := tx.QueryRow(ctx, `SELECT pay_day, payable_days_basis, pf_enabled, esi_enabled, pt_code, lwf_state, default_regime, updated_at,
		pay_date_rule, input_cutoff_day, rounding, template_basic_percent::text, template_hra_percent::text, template_hra_metro_percent::text,
		hra_metro, ctc_includes_employer_costs, ctc_includes_employer_esi, gratuity_percent::text, maternity_medical_bonus::text,
		gratuity_covered, gratuity_coverage_reason, gratuity_rules, gratuity_fifth_year_rule, gratuity_interest_percent::text FROM payroll_settings`).
		Scan(&s.PayDay, &basis, &s.PfEnabled, &s.EsiEnabled, &pt, &lwf, &regime, &s.UpdatedAt,
			&rule, &s.InputCutoffDay, &rounding, &s.TemplateBasicPercent, &s.TemplateHraPercent, &s.TemplateHraMetroPercent,
			&s.HraMetro, &s.CtcIncludesEmployerCosts, &s.CtcIncludesEmployerEsi, &s.GratuityPercent, &s.MaternityMedicalBonus,
			&s.GratuityCovered, &s.GratuityCoverageReason, &gRules, &s.GratuityFifthYearRule, &s.GratuityInterestPercent)
	if errors.Is(err, pgx.ErrNoRows) {
		return s, nil
	}
	if err != nil {
		return s, err
	}
	s.GratuityRules = api.GratuityRules(gRules)
	s.PayDateRule, s.Rounding = api.PayDateRule(rule), api.Rounding(rounding)
	s.PayableDaysBasis, s.DefaultRegime = api.PayableDaysBasis(basis), api.TaxRegime(regime)
	if pt != nil {
		s.PtCode = module.Ptr(api.PtCode(*pt))
	}
	if lwf != nil {
		s.LwfState = module.Ptr(api.LwfState(*lwf))
	}
	return s, nil
}

func (h *Handlers) ReplacePayrollSettings(ctx context.Context, req api.ReplacePayrollSettingsRequestObject) (api.ReplacePayrollSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.PayrollSettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		if in.PayDay < 1 || in.PayDay > 31 {
			return module.Invalid("/payDay", "range", "Choose a day from 1 to 31.")
		}
		var pt, lwf *string
		if in.PtCode != nil {
			pt = module.Ptr(string(*in.PtCode))
		}
		if in.LwfState != nil {
			lwf = module.Ptr(string(*in.LwfState))
		}
		if _, err := tx.Exec(ctx, `INSERT INTO payroll_settings (tenant_id, pay_day, payable_days_basis, pf_enabled, esi_enabled, pt_code, lwf_state, default_regime)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
			ON CONFLICT (tenant_id) DO UPDATE SET pay_day = EXCLUDED.pay_day, payable_days_basis = EXCLUDED.payable_days_basis,
				pf_enabled = EXCLUDED.pf_enabled, esi_enabled = EXCLUDED.esi_enabled, pt_code = EXCLUDED.pt_code,
				lwf_state = EXCLUDED.lwf_state, default_regime = EXCLUDED.default_regime`,
			b.TenantID, in.PayDay, string(in.PayableDaysBasis), in.PfEnabled, in.EsiEnabled, pt, lwf, string(in.DefaultRegime)); err != nil {
			return err
		}
		// The pay cycle and template (IMP-162): a value not given keeps the one saved.
		cur, err := readSettings(ctx, tx)
		if err != nil {
			return err
		}
		c, err := mergeCycle(cur, in)
		if err != nil {
			return err
		}
		gr, err := mergeGratuity(ctx, cur, in)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE payroll_settings SET pay_date_rule = $1, input_cutoff_day = $2, rounding = $3,
			template_basic_percent = $4::numeric, template_hra_percent = $5::numeric, template_hra_metro_percent = $6::numeric,
			hra_metro = $7, ctc_includes_employer_costs = $8, gratuity_percent = $9::numeric, maternity_medical_bonus = $10::numeric,
			ctc_includes_employer_esi = $11`,
			string(c.PayDateRule), c.InputCutoffDay, string(c.Rounding), c.TemplateBasicPercent, c.TemplateHraPercent, c.TemplateHraMetroPercent,
			c.HraMetro, c.CtcIncludesEmployerCosts, c.GratuityPercent, c.MaternityMedicalBonus, c.CtcIncludesEmployerEsi); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE payroll_settings SET gratuity_covered = $1, gratuity_coverage_reason = $2, gratuity_rules = $3,
			gratuity_fifth_year_rule = $4, gratuity_interest_percent = $5::numeric`,
			gr.GratuityCovered, gr.GratuityCoverageReason, string(gr.GratuityRules), gr.GratuityFifthYearRule, gr.GratuityInterestPercent); err != nil {
			return err
		}
		if out, err = readSettings(ctx, tx); err != nil {
			return err
		}
		// Coverage is never switched off automatically (SS Code s.1(8)): each change is audited.
		if gr.GratuityCovered != cur.GratuityCovered {
			if err := db.RecordAuditDetails(ctx, tx, b, "payroll.gratuity_coverage_changed", "payroll_settings", b.TenantID, httpx.RequestIDFrom(ctx),
				map[string]string{"covered": strconv.FormatBool(gr.GratuityCovered)}); err != nil {
				return err
			}
		}
		return audit(ctx, tx, b, "payroll_settings.updated", "payroll_settings", b.TenantID)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ReplacePayrollSettings200JSONResponse{Body: out}, nil
}

// ---- Components ----

const componentCols = `id, code, name, kind, wage_class, taxable, active`

func scanComponent(row pgx.Row) (api.SalaryComponent, error) {
	var c api.SalaryComponent
	var kind, class string
	err := row.Scan(&c.Id, &c.Code, &c.Name, &kind, &class, &c.Taxable, &c.Active)
	c.Kind, c.WageClass = api.ComponentKind(kind), api.WageClass(class)
	return c, err
}

func (h *Handlers) ListSalaryComponents(ctx context.Context, _ api.ListSalaryComponentsRequestObject) (api.ListSalaryComponentsResponseObject, error) {
	out := api.SalaryComponentList{Data: []api.SalaryComponent{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+componentCols+` FROM salary_components ORDER BY active DESC, code`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			c, err := scanComponent(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, c)
		}
		return rows.Err()
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListSalaryComponents200JSONResponse{Body: out}, nil
}

func (h *Handlers) CreateSalaryComponent(ctx context.Context, req api.CreateSalaryComponentRequestObject) (api.CreateSalaryComponentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.SalaryComponent
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		name := strings.TrimSpace(in.Name)
		if name == "" {
			return module.Invalid("/name", "required", "Give the component a name.")
		}
		if (in.Kind == api.ComponentKindDeduction) != (in.WageClass == api.WageClassNone) {
			return module.Invalid("/wageClass", "kind", "An earning is wages or excluded; a deduction is none.")
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('salary-components:' || $1::text, 0))`, b.TenantID); err != nil {
			return err
		}
		var taken bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM salary_components WHERE code = $1)`, in.Code).Scan(&taken); err != nil {
			return err
		}
		if taken {
			return module.Conflict("code_taken", "Another component has this code.")
		}
		var err error
		out, err = scanComponent(tx.QueryRow(ctx, `INSERT INTO salary_components (tenant_id, code, name, kind, wage_class, taxable)
			VALUES ($1, $2, $3, $4, $5, $6) RETURNING `+componentCols, b.TenantID, in.Code, name, string(in.Kind), string(in.WageClass), in.Taxable))
		if err != nil {
			return err
		}
		return audit(ctx, tx, b, "salary_component.created", "salary_component", out.Id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateSalaryComponent201JSONResponse{Body: out, Headers: api.CreateSalaryComponent201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, out.Id)), Location: module.Location("/payroll/components/%s", out.Id)}}, nil
}

func (h *Handlers) ReplaceSalaryComponent(ctx context.Context, req api.ReplaceSalaryComponentRequestObject) (api.ReplaceSalaryComponentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.SalaryComponent
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		name := strings.TrimSpace(in.Name)
		if name == "" {
			return module.Invalid("/name", "required", "Give the component a name.")
		}
		var err error
		out, err = scanComponent(tx.QueryRow(ctx, `UPDATE salary_components SET name = $2, taxable = $3, active = $4 WHERE id = $1 RETURNING `+componentCols,
			req.ComponentId, name, in.Taxable, in.Active))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		return audit(ctx, tx, b, "salary_component.updated", "salary_component", out.Id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ReplaceSalaryComponent200JSONResponse{Body: out}, nil
}

// ---- Structures ----

func readStructures(ctx context.Context, tx db.Tx, id *openapi_types.UUID) ([]api.SalaryStructure, error) {
	rows, err := tx.Query(ctx, `SELECT s.id, s.name, s.description, s.active, s.ctc_basis FROM salary_structures s
		WHERE $1::uuid IS NULL OR s.id = $1 ORDER BY s.active DESC, s.name`, id)
	if err != nil {
		return nil, err
	}
	var out []api.SalaryStructure
	index := map[openapi_types.UUID]int{}
	for rows.Next() {
		var s api.SalaryStructure
		if err := rows.Scan(&s.Id, &s.Name, &s.Description, &s.Active, &s.CtcBasis); err != nil {
			rows.Close()
			return nil, err
		}
		s.Lines = []api.StructureLine{}
		index[s.Id] = len(out)
		out = append(out, s)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	lines, err := tx.Query(ctx, `SELECT l.structure_id, c.id, c.code, c.name, l.calc, l.value::text FROM salary_structure_lines l
		JOIN salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id
		WHERE $1::uuid IS NULL OR l.structure_id = $1 ORDER BY l.structure_id, l.position`, id)
	if err != nil {
		return nil, err
	}
	defer lines.Close()
	for lines.Next() {
		var sid openapi_types.UUID
		var l api.StructureLine
		var calc string
		if err := lines.Scan(&sid, &l.ComponentId, &l.Code, &l.Name, &calc, &l.Value); err != nil {
			return nil, err
		}
		l.Calc = api.LineCalc(calc)
		if i, ok := index[sid]; ok {
			out[i].Lines = append(out[i].Lines, l)
		}
	}
	return out, lines.Err()
}

func readStructure(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.SalaryStructure, error) {
	list, err := readStructures(ctx, tx, &id)
	if err != nil {
		return api.SalaryStructure{}, err
	}
	if len(list) == 0 {
		return api.SalaryStructure{}, module.NotFound()
	}
	return list[0], nil
}

func (h *Handlers) ListSalaryStructures(ctx context.Context, _ api.ListSalaryStructuresRequestObject) (api.ListSalaryStructuresResponseObject, error) {
	out := api.SalaryStructureList{Data: []api.SalaryStructure{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		list, err := readStructures(ctx, tx, nil)
		if list != nil {
			out.Data = list
		}
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListSalaryStructures200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetSalaryStructure(ctx context.Context, req api.GetSalaryStructureRequestObject) (api.GetSalaryStructureResponseObject, error) {
	var out api.SalaryStructure
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		var err error
		out, err = readStructure(ctx, tx, req.StructureId)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetSalaryStructure200JSONResponse{Body: out}, nil
}

type checkedLine struct {
	component openapi_types.UUID
	calc      string
	value     *string
}

// checkLines applies the structure rules and returns the lines to store. A structure whose CTC holds
// the employer's costs (IMP-189) also needs a BASIC line that is not a percentage of Basic (the
// gratuity provision is on it) and a balance line (the gross is solved for, so the lines must follow it).
func checkLines(ctx context.Context, tx db.Tx, lines []api.StructureLineWrite, basis api.CtcBasis) ([]checkedLine, error) {
	seen := map[openapi_types.UUID]bool{}
	balances := 0
	basic, needsBasic := false, false
	out := make([]checkedLine, 0, len(lines))
	for i, l := range lines {
		at := fmt.Sprintf("/lines/%d", i)
		if seen[l.ComponentId] {
			return nil, module.Invalid(at+"/componentId", "duplicate", "Use each component once.")
		}
		seen[l.ComponentId] = true
		var code, kind string
		var active bool
		err := tx.QueryRow(ctx, `SELECT code, kind, active FROM salary_components WHERE id = $1`, l.ComponentId).Scan(&code, &kind, &active)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, module.Invalid(at+"/componentId", "unknown", "Choose a component from the list.")
		}
		if err != nil {
			return nil, err
		}
		if !active || kind != "earning" {
			return nil, module.Invalid(at+"/componentId", "not_earning", "Choose an active earning.")
		}
		c := checkedLine{component: l.ComponentId, calc: string(l.Calc), value: l.Value}
		switch l.Calc {
		case api.Balance:
			balances++
			if l.Value != nil {
				return nil, module.Invalid(at+"/value", "balance", "A balance line has no value.")
			}
		default:
			if l.Value == nil {
				return nil, module.Invalid(at+"/value", "required", "Give a value.")
			}
			v, err := ParseDecimal(*l.Value)
			if err != nil {
				return nil, module.Invalid(at+"/value", "format", "Give a number with up to two decimal places.")
			}
			if l.Calc != api.Fixed && v > 10000 {
				return nil, module.Invalid(at+"/value", "range", "A percentage is from 0 to 100.")
			}
		}
		if l.Calc == api.PercentBasic {
			needsBasic = true
		} else if code == structure.BasicCode {
			basic = true
		}
		out = append(out, c)
	}
	if balances > 1 {
		return nil, module.Invalid("/lines", "balances", "Use at most one balance line.")
	}
	if needsBasic && !basic {
		return nil, module.Invalid("/lines", "no_basic", "A percentage of basic needs a BASIC line that is not itself a percentage of basic.")
	}
	if basis == api.WithEmployerCosts {
		if !basic {
			return nil, module.Invalid("/lines", "no_basic", "A CTC that holds the employer's costs needs a BASIC line that is not itself a percentage of basic: the gratuity provision is on it.")
		}
		if balances == 0 {
			return nil, module.Invalid("/lines", "needs_balance", "A CTC that holds the employer's costs needs a balance line to take the rest of the gross.")
		}
	}
	return out, nil
}

func writeLines(ctx context.Context, tx db.Tx, b db.Binding, id openapi_types.UUID, lines []checkedLine) error {
	for i, l := range lines {
		if _, err := tx.Exec(ctx, `INSERT INTO salary_structure_lines (tenant_id, structure_id, component_id, calc, value, position)
			VALUES ($1, $2, $3, $4, $5::numeric, $6)`, b.TenantID, id, l.component, l.calc, l.value, i+1); err != nil {
			return err
		}
	}
	return nil
}

func nameTaken(ctx context.Context, tx db.Tx, name string, except *openapi_types.UUID) error {
	var taken bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM salary_structures WHERE lower(name) = lower($1) AND ($2::uuid IS NULL OR id <> $2))`, name, except).Scan(&taken); err != nil {
		return err
	}
	if taken {
		return module.Conflict("name_taken", "Another structure has this name.")
	}
	return nil
}

func (h *Handlers) CreateSalaryStructure(ctx context.Context, req api.CreateSalaryStructureRequestObject) (api.CreateSalaryStructureResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.SalaryStructure
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		name := strings.TrimSpace(in.Name)
		if name == "" {
			return module.Invalid("/name", "required", "Give the structure a name.")
		}
		basis := api.Gross
		if in.CtcBasis != nil {
			basis = *in.CtcBasis
		}
		if basis != api.Gross && basis != api.WithEmployerCosts {
			return module.Invalid("/ctcBasis", "enum", "Choose the gross, or gross with the employer's costs.")
		}
		lines, err := checkLines(ctx, tx, in.Lines, basis)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('salary-structures:' || $1::text, 0))`, b.TenantID); err != nil {
			return err
		}
		if err := nameTaken(ctx, tx, name, nil); err != nil {
			return err
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO salary_structures (tenant_id, name, description, ctc_basis) VALUES ($1, $2, $3, $4) RETURNING id`,
			b.TenantID, name, in.Description, string(basis)).Scan(&id); err != nil {
			return err
		}
		if !in.Active {
			if _, err := tx.Exec(ctx, `UPDATE salary_structures SET active = false WHERE id = $1`, id); err != nil {
				return err
			}
		}
		if err := writeLines(ctx, tx, b, id, lines); err != nil {
			return err
		}
		if out, err = readStructure(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "salary_structure.created", "salary_structure", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateSalaryStructure201JSONResponse{Body: out, Headers: api.CreateSalaryStructure201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, out.Id)), Location: module.Location("/payroll/salary-structures/%s", out.Id)}}, nil
}

func (h *Handlers) ReplaceSalaryStructure(ctx context.Context, req api.ReplaceSalaryStructureRequestObject) (api.ReplaceSalaryStructureResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.SalaryStructure
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		var basis api.CtcBasis
		err := tx.QueryRow(ctx, `SELECT ctc_basis FROM salary_structures WHERE id = $1 FOR UPDATE`, req.StructureId).Scan(&basis)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		name := strings.TrimSpace(in.Name)
		if name == "" {
			return module.Invalid("/name", "required", "Give the structure a name.")
		}
		if in.CtcBasis != nil && *in.CtcBasis != basis {
			return module.Invalid("/ctcBasis", "fixed", "A structure's CTC basis is fixed once it exists. Build a new structure for the other basis.")
		}
		lines, err := checkLines(ctx, tx, in.Lines, basis)
		if err != nil {
			return err
		}
		if err := nameTaken(ctx, tx, name, &req.StructureId); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE salary_structures SET name = $2, description = $3, active = $4 WHERE id = $1`,
			req.StructureId, name, in.Description, in.Active); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM salary_structure_lines WHERE structure_id = $1`, req.StructureId); err != nil {
			return err
		}
		if err := writeLines(ctx, tx, b, req.StructureId, lines); err != nil {
			return err
		}
		if out, err = readStructure(ctx, tx, req.StructureId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "salary_structure.updated", "salary_structure", req.StructureId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ReplaceSalaryStructure200JSONResponse{Body: out}, nil
}

// ---- Splitting a CTC ----

// splitCTC is a CTC split by a stored structure on its basis (IMP-189): on the gross basis the CTC
// is the gross; on the with-employer-costs basis the employer's PF, ESI and gratuity provision are
// reserved first and the gross is what is left.
type splitCTC struct {
	annual                           statutory.Paise
	basis                            api.CtcBasis
	lines                            []api.SalaryLine
	gross, pf, esi, gratuity, rounds statutory.Paise
}

// split works out the monthly lines of a CTC by a stored structure, by the statutory values for the
// month of the effective date when the CTC holds the employer's costs.
func split(ctx context.Context, tx db.Tx, structureID openapi_types.UUID, ctc string, requireActive bool, on time.Time, disabled bool) (splitCTC, error) {
	annual, err := ParseDecimal(ctc)
	if err != nil || annual <= 0 {
		return splitCTC{}, module.Invalid("/annualCtc", "format", "Give the annual CTC in rupees, above zero.")
	}
	s, err := readStructure(ctx, tx, structureID)
	if err != nil {
		if requireActive {
			return splitCTC{}, module.Invalid("/structureId", "unknown", "Choose a structure from the list.")
		}
		return splitCTC{}, err
	}
	if requireActive && !s.Active {
		return splitCTC{}, module.Invalid("/structureId", "inactive", "Choose an active structure.")
	}
	lines := make([]structure.Line, len(s.Lines))
	for i, l := range s.Lines {
		lines[i] = structure.Line{Code: l.Code, Calc: structure.Calc(l.Calc)}
		if l.Value != nil {
			if lines[i].Value, err = ParseDecimal(*l.Value); err != nil {
				return splitCTC{}, err
			}
		}
	}
	out := splitCTC{annual: statutory.Paise(annual), basis: s.CtcBasis}
	var amounts []structure.Amount
	if s.CtcBasis == api.WithEmployerCosts {
		var d structure.Derived
		d, err = deriveGross(ctx, tx, s, lines, statutory.Paise(annual), on, disabled)
		amounts, out.gross, out.pf, out.esi, out.gratuity, out.rounds = d.Amounts, d.Gross, d.EmployerPF, d.EmployerESI, d.Gratuity, d.Rounding
	} else {
		amounts, err = structure.Split(statutory.Paise(annual), lines)
		out.gross = structure.Monthly(statutory.Paise(annual))
	}
	switch {
	case errors.Is(err, structure.ErrOverCTC):
		return splitCTC{}, module.Invalid("/annualCtc", "over_ctc", "The structure's fixed amounts come to more than this CTC.")
	case errors.Is(err, structure.ErrCTCTooSmall):
		return splitCTC{}, module.Invalid("/annualCtc", "under_costs", "This CTC does not cover the employer's PF, ESI and gratuity and the structure's fixed amounts.")
	case errors.Is(err, structure.ErrNoBalance):
		return splitCTC{}, module.Invalid("/annualCtc", "no_balance", "The structure's lines do not add up to this CTC, and it has no balance line.")
	case errors.Is(err, structure.ErrNoBasic):
		return splitCTC{}, module.Invalid("/structureId", "no_basic", "The structure needs a BASIC line.")
	case err != nil:
		return splitCTC{}, err
	}
	out.lines = make([]api.SalaryLine, len(amounts))
	for i, a := range amounts {
		out.lines[i] = api.SalaryLine{ComponentId: s.Lines[i].ComponentId, Code: a.Code, Name: s.Lines[i].Name, Monthly: a.Monthly.String()}
	}
	return out, nil
}

func (h *Handlers) PreviewSalary(ctx context.Context, req api.PreviewSalaryRequestObject) (api.PreviewSalaryResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	var out api.SalaryPreview
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		on := time.Now().UTC()
		if req.Body.EffectiveFrom != nil {
			on = req.Body.EffectiveFrom.Time
		}
		// The preview is not for a person: the general ESI ceiling (a person with a disability is split by
		// their own when the salary is recorded, Z-24).
		x, err := split(ctx, tx, req.Body.StructureId, req.Body.AnnualCtc, false, on, false)
		if err != nil {
			return err
		}
		out = api.SalaryPreview{AnnualCtc: x.annual.String(), MonthlyCtc: structure.Monthly(x.annual).String(), Lines: x.lines,
			CtcBasis: x.basis, MonthlyGross: x.gross.String(), EmployerPf: x.pf.String(), EmployerEsi: x.esi.String(),
			Gratuity: x.gratuity.String(), Rounding: x.rounds.String()}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.PreviewSalary200JSONResponse{Body: out}, nil
}

// ---- Salary revisions ----

func readSalaries(ctx context.Context, tx db.Tx, employee openapi_types.UUID, only *openapi_types.UUID) ([]api.EmployeeSalary, error) {
	rows, err := tx.Query(ctx, `SELECT s.id, s.effective_from, s.annual_ctc::text, st.id, st.name, s.reason, s.created_at,
		s.ctc_basis, s.monthly_gross::text, s.employer_pf::text, s.employer_esi::text, s.gratuity_provision::text, s.ctc_rounding::text
		FROM employee_salaries s JOIN salary_structures st ON st.tenant_id = s.tenant_id AND st.id = s.structure_id
		WHERE s.employee_id = $1 AND ($2::uuid IS NULL OR s.id = $2) ORDER BY s.effective_from DESC`, employee, only)
	if err != nil {
		return nil, err
	}
	out := []api.EmployeeSalary{}
	index := map[openapi_types.UUID]int{}
	for rows.Next() {
		var s api.EmployeeSalary
		var from time.Time
		if err := rows.Scan(&s.Id, &from, &s.AnnualCtc, &s.Structure.Id, &s.Structure.Name, &s.Reason, &s.CreatedAt,
			&s.CtcBasis, &s.MonthlyGross, &s.EmployerPf, &s.EmployerEsi, &s.Gratuity, &s.Rounding); err != nil {
			rows.Close()
			return nil, err
		}
		s.EffectiveFrom = openapi_types.Date{Time: from}
		annual, err := ParseDecimal(s.AnnualCtc)
		if err != nil {
			rows.Close()
			return nil, err
		}
		s.MonthlyCtc = structure.Monthly(statutory.Paise(annual)).String()
		s.Lines = []api.SalaryLine{}
		index[s.Id] = len(out)
		out = append(out, s)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	lines, err := tx.Query(ctx, `SELECT l.salary_id, c.id, c.code, c.name, l.monthly_amount::text FROM employee_salary_lines l
		JOIN employee_salaries s ON s.tenant_id = l.tenant_id AND s.id = l.salary_id
		JOIN salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id
		WHERE s.employee_id = $1 ORDER BY l.salary_id, l.id`, employee)
	if err != nil {
		return nil, err
	}
	defer lines.Close()
	for lines.Next() {
		var sid openapi_types.UUID
		var l api.SalaryLine
		if err := lines.Scan(&sid, &l.ComponentId, &l.Code, &l.Name, &l.Monthly); err != nil {
			return nil, err
		}
		if i, ok := index[sid]; ok {
			out[i].Lines = append(out[i].Lines, l)
		}
	}
	return out, lines.Err()
}

// employee checks the employee exists for the caller and returns their joining date and
// whether they are the caller.
func employee(ctx context.Context, tx db.Tx, id openapi_types.UUID) (time.Time, bool, error) {
	var joined time.Time
	var self bool
	err := tx.QueryRow(ctx, `SELECT joining_date, app.bound_user_is_employee(id) FROM employees WHERE id = $1`, id).Scan(&joined, &self)
	if errors.Is(err, pgx.ErrNoRows) {
		return joined, false, module.NotFound()
	}
	return joined, self, err
}

func (h *Handlers) ListEmployeeSalaries(ctx context.Context, req api.ListEmployeeSalariesRequestObject) (api.ListEmployeeSalariesResponseObject, error) {
	out := api.EmployeeSalaryList{Data: []api.EmployeeSalary{}}
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryView, codeSalaryManage); err != nil {
			return err
		}
		if _, _, err := employee(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		var err error
		if out.Data, err = readSalaries(ctx, tx, req.EmployeeId, nil); err != nil {
			return err
		}
		if out.GradeBand, err = salaryBand(ctx, tx, req.EmployeeId); err != nil {
			return err
		}
		// D-80 (4): a read of someone else's salary is a sensitive view.
		return db.RecordSensitiveRead(ctx, tx, b, "employee_salary.viewed", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx),
			"salary", req.EmployeeId.String(), nil)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListEmployeeSalaries200JSONResponse{Body: out}, nil
}

func (h *Handlers) CreateEmployeeSalary(ctx context.Context, req api.CreateEmployeeSalaryRequestObject) (api.CreateEmployeeSalaryResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.EmployeeSalary
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		joined, self, err := employee(ctx, tx, req.EmployeeId)
		if err != nil {
			return err
		}
		if self {
			return module.Refuse(httpx.Forbidden())
		}
		reason := strings.TrimSpace(in.Reason)
		if len(reason) < 3 {
			return module.Invalid("/reason", "required", "Say why the salary changes.")
		}
		if in.EffectiveFrom.Before(joined) {
			return module.Invalid("/effectiveFrom", "before_joining", "The date is on or after their joining date.")
		}
		disabled, err := esiDisabled(ctx, tx, []openapi_types.UUID{req.EmployeeId})
		if err != nil {
			return err
		}
		x, err := split(ctx, tx, in.StructureId, in.AnnualCtc, true, in.EffectiveFrom.Time, disabled[req.EmployeeId])
		if err != nil {
			return err
		}
		id, err := insertSalary(ctx, tx, b, req.EmployeeId, in.EffectiveFrom.Time, in.StructureId, reason, x)
		if err != nil {
			return err
		}
		list, err := readSalaries(ctx, tx, req.EmployeeId, &id)
		if err != nil {
			return err
		}
		out = list[0]
		return audit(ctx, tx, b, "employee_salary.created", "employee", req.EmployeeId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateEmployeeSalary201JSONResponse{Body: out, Headers: api.CreateEmployeeSalary201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, out.Id)), Location: module.Location("/employees/%s/salaries", req.EmployeeId)}}, nil
}

// insertSalary records a salary revision split as x, one per employee and date (409 revision_exists),
// under the employee's salary lock.
func insertSalary(ctx context.Context, tx db.Tx, b db.Binding, employee openapi_types.UUID, from time.Time, structureID openapi_types.UUID, reason string, x splitCTC) (openapi_types.UUID, error) {
	var id openapi_types.UUID
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('employee-salary:' || $1::text, 0))`, employee); err != nil {
		return id, err
	}
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employee_salaries WHERE employee_id = $1 AND effective_from = $2)`,
		employee, from).Scan(&exists); err != nil {
		return id, err
	}
	if exists {
		return id, module.Conflict("revision_exists", "A revision from this date is already recorded. Choose another date.")
	}
	// The basis and the employer's costs are stored with the salary (00078): the database works out
	// monthly_gross from them and keeps the basis the structure's.
	if err := tx.QueryRow(ctx, `INSERT INTO employee_salaries (tenant_id, employee_id, effective_from, annual_ctc, structure_id, reason,
		ctc_basis, employer_pf, employer_esi, gratuity_provision, ctc_rounding)
		VALUES ($1, $2, $3, $4::numeric, $5, $6, $7, $8::numeric, $9::numeric, $10::numeric, $11::numeric) RETURNING id`,
		b.TenantID, employee, from, x.annual.String(), structureID, reason,
		string(x.basis), x.pf.String(), x.esi.String(), x.gratuity.String(), x.rounds.String()).Scan(&id); err != nil {
		return id, err
	}
	for _, l := range x.lines {
		if _, err := tx.Exec(ctx, `INSERT INTO employee_salary_lines (tenant_id, salary_id, component_id, monthly_amount) VALUES ($1, $2, $3, $4::numeric)`,
			b.TenantID, id, l.ComponentId, l.Monthly); err != nil {
			return id, err
		}
	}
	return id, nil
}

func (h *Handlers) ListMySalary(ctx context.Context, _ api.ListMySalaryRequestObject) (api.ListMySalaryResponseObject, error) {
	out := api.EmployeeSalaryList{Data: []api.EmployeeSalary{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		out.Data, err = readSalaries(ctx, tx, me, nil)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListMySalary200JSONResponse{Body: out}, nil
}
