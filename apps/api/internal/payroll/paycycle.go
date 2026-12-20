package payroll

// The pay cycle and the salary structure template (IMP-162; owner decisions 2026-12-16 items 7, 8
// and F3; BR-PAY-002, BR-PAY-003). Company settings on payroll_settings, in the payroll area of the
// policy settings framework (IMP-152): versioned, audited and lockable by an org admin, and an
// approved run dates a change from the next month (migration 00076). Statutory and tax values are
// provisional defaults with their sources until the CA confirms them; no compliance is claimed.
// The input cutoff flags late inputs on the run; it does not move them to the next month (KL-138).
// Whether a structure's CTC holds the employer's costs is recorded on the structure (IMP-189, ctc.go).

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/structure"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// defaultSettings are the provisional defaults shown until the settings are first saved: the
// owner's answers of 2026-12-16 (items 6 to 8, F3) where they exist.
func defaultSettings() api.PayrollSettings {
	return api.PayrollSettings{
		PayDay: 1, PayableDaysBasis: api.Calendar, DefaultRegime: api.TaxRegimeNew,
		PayDateRule: api.PayOnLastWorkingDay, InputCutoffDay: 25, Rounding: api.RoundNearestRupee,
		TemplateBasicPercent: "50.00", TemplateHraPercent: "40.00", TemplateHraMetroPercent: "50.00", HraMetro: true,
		CtcIncludesEmployerCosts: true, CtcIncludesEmployerEsi: true, GratuityPercent: "4.81", MaternityMedicalBonus: "3500.00",
		GratuityCovered: true, GratuityRules: api.Central, GratuityFifthYearRule: true, GratuityInterestPercent: "10.00",
	}
}

// mergeGratuity applies the gratuity settings given (Z-22b) to the saved ones: coverage, its reason
// while off, whose rules apply, the fifth-year rule and the interest rate on late gratuity.
func mergeGratuity(ctx context.Context, cur api.PayrollSettings, in api.PayrollSettingsWrite) (api.PayrollSettings, error) {
	g := cur
	if in.GratuityCovered != nil {
		g.GratuityCovered = *in.GratuityCovered
	}
	if httpx.BodyHas(ctx, "gratuityCoverageReason") {
		g.GratuityCoverageReason = nil
		if in.GratuityCoverageReason != nil {
			if r := strings.TrimSpace(*in.GratuityCoverageReason); r != "" {
				g.GratuityCoverageReason = &r
			}
		}
	}
	if g.GratuityCovered {
		g.GratuityCoverageReason = nil
	} else if r := g.GratuityCoverageReason; r == nil || utf8.RuneCountInString(*r) < 3 || utf8.RuneCountInString(*r) > 500 {
		return g, module.Invalid("/gratuityCoverageReason", "required", "Say why the company is not covered, in 3 to 500 characters.")
	}
	if in.GratuityRules != nil {
		g.GratuityRules = *in.GratuityRules
	}
	if !slices.Contains([]api.GratuityRules{api.Central, api.Maharashtra, api.Karnataka, api.TamilNadu, api.Telangana, api.OtherState}, g.GratuityRules) {
		return g, module.Invalid("/gratuityRules", "enum", "Choose whose gratuity rules apply.")
	}
	if in.GratuityFifthYearRule != nil {
		g.GratuityFifthYearRule = *in.GratuityFifthYearRule
	}
	if in.GratuityInterestPercent != nil {
		g.GratuityInterestPercent = *in.GratuityInterestPercent
	}
	if bp, err := percentBP(g.GratuityInterestPercent, "/gratuityInterestPercent"); err != nil {
		return g, err
	} else if bp > 3000 {
		return g, module.Invalid("/gratuityInterestPercent", "range", "Give a rate from 0% to 30% a year.")
	}
	return g, nil
}

func percentBP(s, pointer string) (int64, error) {
	v, err := ParseDecimal(s)
	if err != nil || v > 10000 {
		return 0, module.Invalid(pointer, "range", "Give a percentage from 0 to 100, with up to two decimal places.")
	}
	return v, nil
}

// templateOf is the template the settings give: HRA at the metro rate when the city is marked a metro.
func templateOf(s api.PayrollSettings) (structure.Template, error) {
	basic, err := percentBP(s.TemplateBasicPercent, "/templateBasicPercent")
	if err != nil {
		return structure.Template{}, err
	}
	hra := s.TemplateHraPercent
	if s.HraMetro {
		hra = s.TemplateHraMetroPercent
	}
	h, err := percentBP(hra, "/templateHraPercent")
	if err != nil {
		return structure.Template{}, err
	}
	return structure.Template{BasicBP: basic, HRABP: h}, nil
}

// mergeCycle applies the pay cycle and template values given to the saved ones and checks them.
func mergeCycle(cur api.PayrollSettings, in api.PayrollSettingsWrite) (api.PayrollSettings, error) {
	c := cur
	if in.PayDateRule != nil {
		c.PayDateRule = *in.PayDateRule
	}
	if in.InputCutoffDay != nil {
		c.InputCutoffDay = *in.InputCutoffDay
	}
	if in.Rounding != nil {
		c.Rounding = *in.Rounding
	}
	if in.TemplateBasicPercent != nil {
		c.TemplateBasicPercent = *in.TemplateBasicPercent
	}
	if in.TemplateHraPercent != nil {
		c.TemplateHraPercent = *in.TemplateHraPercent
	}
	if in.TemplateHraMetroPercent != nil {
		c.TemplateHraMetroPercent = *in.TemplateHraMetroPercent
	}
	if in.HraMetro != nil {
		c.HraMetro = *in.HraMetro
	}
	if in.CtcIncludesEmployerCosts != nil {
		c.CtcIncludesEmployerCosts = *in.CtcIncludesEmployerCosts
	}
	if in.CtcIncludesEmployerEsi != nil {
		c.CtcIncludesEmployerEsi = *in.CtcIncludesEmployerEsi
	}
	if in.GratuityPercent != nil {
		c.GratuityPercent = *in.GratuityPercent
	}
	if in.MaternityMedicalBonus != nil {
		c.MaternityMedicalBonus = *in.MaternityMedicalBonus
	}
	if c.PayDateRule != api.PayOnLastWorkingDay && c.PayDateRule != api.PayOnFixedDay {
		return c, module.Invalid("/payDateRule", "enum", "Choose the last working day or a fixed day.")
	}
	if c.InputCutoffDay < 1 || c.InputCutoffDay > 31 {
		return c, module.Invalid("/inputCutoffDay", "range", "Choose a cutoff day from 1 to 31.")
	}
	if c.Rounding != api.RoundNearestRupee {
		return c, module.Invalid("/rounding", "enum", "Each component is rounded to the nearest rupee.")
	}
	basic, err := percentBP(c.TemplateBasicPercent, "/templateBasicPercent")
	if err != nil {
		return c, err
	}
	if basic == 0 {
		return c, module.Invalid("/templateBasicPercent", "range", "Basic is more than 0% of gross.")
	}
	hra, err := percentBP(c.TemplateHraPercent, "/templateHraPercent")
	if err != nil {
		return c, err
	}
	metro, err := percentBP(c.TemplateHraMetroPercent, "/templateHraMetroPercent")
	if err != nil {
		return c, err
	}
	if _, err := percentBP(c.GratuityPercent, "/gratuityPercent"); err != nil {
		return c, err
	}
	if v, err := ParseDecimal(c.MaternityMedicalBonus); err != nil || v > 100000000 {
		return c, module.Invalid("/maternityMedicalBonus", "range", "Give an amount in rupees, up to ₹10,00,000.")
	}
	// Special allowance is the balance: Basic and either HRA rate never come to more than the gross.
	if err := (structure.Template{BasicBP: basic, HRABP: max(hra, metro)}).Check(); err != nil {
		pointer := "/templateHraPercent"
		if metro > hra {
			pointer = "/templateHraMetroPercent"
		}
		return c, module.Invalid(pointer, "over_gross", "Basic and its HRA come to more than the gross, so Special allowance would be negative. Lower Basic or HRA.")
	}
	return c, nil
}

// ---- A structure from the template ----

func (h *Handlers) CreateSalaryStructureFromTemplate(ctx context.Context, req api.CreateSalaryStructureFromTemplateRequestObject) (api.CreateSalaryStructureFromTemplateResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.SalaryTemplateResult
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		name := strings.TrimSpace(in.Name)
		if name == "" {
			return module.Invalid("/name", "required", "Give the structure a name.")
		}
		var gross int64
		if in.MonthlyGross != nil {
			v, err := ParseDecimal(*in.MonthlyGross)
			if err != nil || v <= 0 {
				return module.Invalid("/monthlyGross", "format", "Give the monthly gross in rupees, above zero.")
			}
			gross = v
		}
		s, err := readSettings(ctx, tx)
		if err != nil {
			return err
		}
		tpl, err := templateOf(s)
		if err != nil {
			return err
		}
		if err := tpl.Check(); err != nil {
			return module.Conflict("template_invalid", "The template's Basic and HRA come to more than the gross. Change them in Payroll settings.")
		}
		ids := map[string]openapi_types.UUID{}
		class := map[string]string{}
		rows, err := tx.Query(ctx, `SELECT code, id, wage_class FROM salary_components WHERE code = ANY ($1) AND kind = 'earning' AND active`,
			[]string{structure.BasicCode, structure.HRACode, structure.SpecialCode})
		if err != nil {
			return err
		}
		for rows.Next() {
			var code, wc string
			var id openapi_types.UUID
			if err := rows.Scan(&code, &id, &wc); err != nil {
				rows.Close()
				return err
			}
			ids[code], class[code] = id, wc
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		if len(ids) < 3 {
			return module.Conflict("template_components", "Add active earnings with the codes BASIC, HRA and SPECIAL under Salary components first.")
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('salary-structures:' || $1::text, 0))`, b.TenantID); err != nil {
			return err
		}
		if err := nameTaken(ctx, tx, name, nil); err != nil {
			return err
		}
		description := in.Description
		if description == nil || strings.TrimSpace(*description) == "" {
			description = module.Ptr(fmt.Sprintf("From the template: Basic %s%% of gross, HRA %s%% of Basic, Special allowance the balance.",
				decimal(tpl.BasicBP), decimal(tpl.HRABP)))
		}
		// The structure records the basis the setting gives now (IMP-189); a later change of the
		// setting leaves it as built.
		basis := api.Gross
		if s.CtcIncludesEmployerCosts {
			basis = api.WithEmployerCosts
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO salary_structures (tenant_id, name, description, ctc_basis) VALUES ($1, $2, $3, $4) RETURNING id`,
			b.TenantID, name, description, string(basis)).Scan(&id); err != nil {
			return err
		}
		lines := make([]checkedLine, 0, 3)
		classes := make([]string, 0, 3)
		for _, l := range tpl.Lines() {
			classes = append(classes, class[l.Code])
			c := checkedLine{component: ids[l.Code], calc: string(l.Calc)}
			if l.Calc != structure.Balance {
				c.value = module.Ptr(decimal(l.Value))
			}
			lines = append(lines, c)
		}
		if err := writeLines(ctx, tx, b, id, lines); err != nil {
			return err
		}
		if out.Structure, err = readStructure(ctx, tx, id); err != nil {
			return err
		}
		out.Template = api.SalaryTemplate{BasicPercent: decimal(tpl.BasicBP), HraPercent: decimal(tpl.HRABP), Metro: s.HraMetro}
		if gross > 0 {
			rules, err := payrollRules(ctx, tx)
			if err != nil {
				return err
			}
			bd, err := breakdown(rules, s, tpl, classes, statutory.Paise(gross))
			if err != nil {
				return err
			}
			out.Breakdown = &bd
		}
		return audit(ctx, tx, b, "salary_structure.created", "salary_structure", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateSalaryStructureFromTemplate201JSONResponse{Body: out, Headers: api.CreateSalaryStructureFromTemplate201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, out.Structure.Id)), Location: module.Location("/payroll/salary-structures/%s", out.Structure.Id)}}, nil
}

// breakdown is a month's pay by the template and, when the company counts them inside CTC, the
// employer's costs a salary on the structure would reserve this month (ctcReserve: PF when deducted,
// ESI when deducted, counted and the gross is covered, and the gratuity provision on Basic).
func breakdown(rules *statutory.Rules, s api.PayrollSettings, tpl structure.Template, classes []string, gross statutory.Paise) (api.SalaryTemplateBreakdown, error) {
	var r *structure.Reserve
	if s.CtcIncludesEmployerCosts {
		x, err := ctcReserve(rules, s, classes, time.Now().UTC(), false)
		if err != nil {
			return api.SalaryTemplateBreakdown{}, err
		}
		r = &x
	}
	bd, err := structure.FromGross(tpl, gross, r)
	if err != nil {
		return api.SalaryTemplateBreakdown{}, err
	}
	return api.SalaryTemplateBreakdown{
		MonthlyGross: bd.Gross.String(), Basic: bd.Basic.String(), Hra: bd.HRA.String(), Special: bd.Special.String(),
		EmployerPf: bd.EmployerPF.String(), EmployerEsi: bd.EmployerESI.String(), Gratuity: bd.Gratuity.String(),
		MonthlyCtc: bd.CTC.String(), AnnualCtc: (bd.CTC * 12).String(),
	}, nil
}

// ---- The run's pay date and inputs after the cutoff ----

// payDateOf is the pay date the company's rule gives for a month.
func payDateOf(ctx context.Context, tx db.Tx, period time.Time) (time.Time, error) {
	var d *time.Time
	if err := tx.QueryRow(ctx, `SELECT app.payroll_pay_date($1::date)`, period).Scan(&d); err != nil {
		return time.Time{}, err
	}
	if d == nil {
		return time.Time{}, errors.New("payroll: no pay date for the month")
	}
	return *d, nil
}

// afterCutoff is a regular run's cutoff day and the inputs of its month recorded after it.
func afterCutoff(ctx context.Context, tx db.Tx, run openapi_types.UUID) (*openapi_types.Date, []api.RunAfterCutoff, error) {
	out := []api.RunAfterCutoff{}
	var day *time.Time
	if err := tx.QueryRow(ctx, `SELECT app.payroll_run_cutoff($1)`, run).Scan(&day); err != nil {
		return nil, out, err
	}
	if day == nil {
		return nil, out, nil
	}
	rows, err := tx.Query(ctx, `SELECT x.kind, e.id, e.employee_code, `+personName+`, x.recorded_at, x.reference
		FROM app.payroll_run_after_cutoff($1) x JOIN employees e ON e.id = x.employee_id
		ORDER BY x.recorded_at, e.employee_code, x.kind`, run)
	if err != nil {
		return nil, out, err
	}
	defer rows.Close()
	for rows.Next() {
		var a api.RunAfterCutoff
		var kind string
		if err := rows.Scan(&kind, &a.Employee.Id, &a.Employee.Code, &a.Employee.Name, &a.RecordedAt, &a.Reference); err != nil {
			return nil, out, err
		}
		a.Kind = api.RunAfterCutoffKind(kind)
		out = append(out, a)
	}
	return &openapi_types.Date{Time: *day}, out, rows.Err()
}
