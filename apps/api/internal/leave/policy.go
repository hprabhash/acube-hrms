package leave

// The leave policy (IMP-154; owner decisions 2026-12-16, items 4, 5, 21, 30 and F1 to F3): the
// leave law, the carry-forward caps, the encashment rate, the special leave quantities and the
// work-from-home cap, each a company setting with the owner's answer as its provisional default,
// versioned and lockable through the policy settings framework (IMP-152, area leave_policy). A
// value below the chosen leave law's minimum is shown, never refused or raised.

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// policy is the company's leave policy, days in halves.
type policy struct {
	law                                   string
	capShops, capOSH                      int
	encashment, sickCode                  string
	sickOnDischarge                       bool
	maternity, maternityTwo, adoption     int
	eligibility, miscarriage, tubectomy   int
	illnessMonths, paternity, bereavement int
	bonus                                 string
	freeCare, freeCareSet                 bool // Z-29a (s.64): no medical bonus; set: the update gave it
	wfhCap                                *int
	updated                               time.Time
	// Z-30b (D-20 (1)): compensatory off, its full- and half-day worked minutes and its expiry days.
	compOff                        bool
	compFull, compHalf, compExpiry int
	// Z-30d (D-20 (5), (6)): leave dated ahead uses what will have accrued by its start; a joiner's
	// yearly up-front days are prorated by the months left.
	advance, prorate bool
	// Z-35b (D-25 (2)): optional holidays an employee may choose a year.
	optionalLimit int
	// Z-92c (D-43): the days a year one may ask to encash of a leave type, in halves; nil: the days
	// above the carry-forward cap.
	encashLimit *int
}

const policyCols = `leave_law, (carry_forward_cap_shops_act * 2)::int, (carry_forward_cap_osh * 2)::int, encashment_rate, sick_leave_code,
	sick_paid_on_discharge, maternity_weeks, maternity_weeks_two_children, maternity_weeks_adoption, maternity_eligibility_days,
	miscarriage_weeks, tubectomy_weeks, pregnancy_illness_months, paternity_days, bereavement_days, medical_bonus::text, wfh_monthly_cap, updated_at, medical_bonus_free_care,
	comp_off_enabled, comp_off_full_minutes, comp_off_half_minutes, comp_off_expiry_days, advance_accrual, prorate_joiners, optional_holiday_limit,
	(encash_request_limit * 2)::int`

func readPolicy(ctx context.Context, tx db.Tx) (policy, error) {
	var p policy
	err := tx.QueryRow(ctx, `SELECT `+policyCols+` FROM leave_policy_settings`).Scan(&p.law, &p.capShops, &p.capOSH, &p.encashment, &p.sickCode,
		&p.sickOnDischarge, &p.maternity, &p.maternityTwo, &p.adoption, &p.eligibility, &p.miscarriage, &p.tubectomy, &p.illnessMonths,
		&p.paternity, &p.bereavement, &p.bonus, &p.wfhCap, &p.updated, &p.freeCare, &p.compOff, &p.compFull, &p.compHalf, &p.compExpiry,
		&p.advance, &p.prorate, &p.optionalLimit, &p.encashLimit)
	return p, err
}

// lawCap is the carry-forward cap of the company's leave law, in half days.
func (p policy) lawCap() int {
	if p.law == string(api.OshCode) {
		return p.capOSH
	}
	return p.capShops
}

// Minimums of each leave law, as read in .project/research/KARNATAKA_POLICY_RESEARCH_2026-12-16.md;
// a value below one is shown on the settings screen, never refused (IMP-154). Provisional: the CA
// or legal adviser confirms them.
type minimum struct {
	field  string
	min    int // whole units, or half days for the caps
	text   string
	source string
}

func (p policy) warnings(sickAnnualHalves *int) []api.LeavePolicyWarning {
	out := []api.LeavePolicyWarning{}
	add := func(below bool, m minimum) {
		if below {
			out = append(out, api.LeavePolicyWarning{Field: m.field, Minimum: m.text, Source: m.source})
		}
	}
	add(p.capShops < 90, minimum{"carryForwardCapShopsAct", 90, "45 days", "Karnataka Shops and Commercial Establishments Act s.15(7) (Act 8 of 2021)"})
	add(p.capOSH < 60, minimum{"carryForwardCapOsh", 60, "30 days", "OSH Code 2020 s.32(1)(vii)(a)"})
	add(p.maternity < 26, minimum{"maternityWeeks", 26, "26 weeks", "Code on Social Security 2020 s.60(3)"})
	add(p.maternityTwo < 12, minimum{"maternityWeeksTwoOrMoreChildren", 12, "12 weeks", "Code on Social Security 2020 s.60(3), first proviso"})
	add(p.adoption < 12, minimum{"maternityWeeksAdoption", 12, "12 weeks", "Code on Social Security 2020 s.60(4)"})
	add(p.eligibility > 80, minimum{"maternityEligibilityDays", 80, "at most 80 days", "Code on Social Security 2020 s.60(2)"})
	add(p.miscarriage < 6, minimum{"miscarriageWeeks", 6, "6 weeks", "Code on Social Security 2020 s.65(1)"})
	add(p.tubectomy < 2, minimum{"tubectomyWeeks", 2, "2 weeks", "Code on Social Security 2020 s.65(2)"})
	add(p.illnessMonths < 1, minimum{"pregnancyIllnessMonths", 1, "1 month", "Code on Social Security 2020 s.65(3)"})
	var rupees float64
	if _, err := fmt.Sscanf(p.bonus, "%f", &rupees); err == nil {
		add(rupees < 3500, minimum{"medicalBonus", 3500, "Rs 3,500", "Code on Social Security 2020 s.64"})
	}
	if p.law == "karnataka_shops_act" && sickAnnualHalves != nil {
		add(*sickAnnualHalves < 24, minimum{"sickLeaveCode", 24, "12 days a year", "Karnataka Shops and Commercial Establishments Act s.15(3)"})
	}
	return out
}

func (h *Handlers) policyOut(ctx context.Context, tx db.Tx) (api.LeavePolicy, time.Time, error) {
	p, err := readPolicy(ctx, tx)
	if err != nil {
		return api.LeavePolicy{}, time.Time{}, err
	}
	var sick *int
	if err := tx.QueryRow(ctx, `SELECT (annual_days * 2)::int FROM leave_types WHERE code = $1 AND status = 'active'`, p.sickCode).Scan(&sick); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return api.LeavePolicy{}, time.Time{}, err
	}
	var source string
	if err := tx.QueryRow(ctx, `SELECT coalesce((SELECT v.source FROM policy_setting_versions v WHERE v.area = 'leave_policy' ORDER BY v.version DESC LIMIT 1),
		(SELECT a.default_source FROM app.policy_setting_areas a WHERE a.key = 'leave_policy'))`).Scan(&source); err != nil {
		return api.LeavePolicy{}, time.Time{}, err
	}
	out := api.LeavePolicy{
		LeaveLaw: api.LeaveLaw(p.law), CarryForwardCapShopsAct: daysText(p.capShops), CarryForwardCapOsh: daysText(p.capOSH),
		EncashmentRate: api.LeavePolicyEncashmentRate(p.encashment), SickLeaveCode: p.sickCode, SickPaidOnDischarge: p.sickOnDischarge,
		MaternityWeeks: p.maternity, MaternityWeeksTwoOrMoreChildren: p.maternityTwo, MaternityWeeksAdoption: p.adoption,
		MaternityEligibilityDays: p.eligibility, MiscarriageWeeks: p.miscarriage, TubectomyWeeks: p.tubectomy,
		PregnancyIllnessMonths: p.illnessMonths, PaternityDays: p.paternity, BereavementDays: p.bereavement, MedicalBonus: p.bonus,
		MedicalBonusFreeCare: p.freeCare, WfhMonthlyCap: p.wfhCap, Source: source, BelowMinimum: p.warnings(sick), Version: module.ETag(p.updated),
		CompOffEnabled: p.compOff, CompOffFullDayMinutes: p.compFull, CompOffHalfDayMinutes: p.compHalf, CompOffExpiryDays: p.compExpiry,
		AdvanceAccrual: p.advance, ProrateJoiners: p.prorate, OptionalHolidayLimit: p.optionalLimit,
	}
	if p.encashLimit != nil {
		out.EncashRequestLimit = module.Ptr(daysText(*p.encashLimit))
	}
	return out, p.updated, nil
}

func (h *Handlers) GetLeavePolicy(ctx context.Context, _ api.GetLeavePolicyRequestObject) (api.GetLeavePolicyResponseObject, error) {
	var out api.LeavePolicy
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAny(ctx, tx, readCodes); err != nil {
			return err
		}
		var err error
		out, v, err = h.policyOut(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetLeavePolicy200JSONResponse{Body: out, Headers: api.GetLeavePolicy200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

var bonusPattern = regexp.MustCompile(`^\d{1,7}(\.\d{1,2})?$`)

// checkPolicy checks the values given; cur gives what an optional value left out keeps.
func checkPolicy(in api.LeavePolicyValues, cur policy) (policy, error) {
	var p policy
	if in.LeaveLaw != api.KarnatakaShopsAct && in.LeaveLaw != api.OshCode {
		return p, module.Invalid("/leaveLaw", "invalid", "Choose the Karnataka Shops Act or the OSH Code.")
	}
	capOf := func(s, ptr string) (int, error) {
		h, ok := halvesOf(s)
		if !ok || h < 0 || h > 730 {
			return 0, module.Invalid(ptr, "invalid", "Enter whole or half days, up to 365.")
		}
		return h, nil
	}
	var err error
	if p.capShops, err = capOf(in.CarryForwardCapShopsAct, "/carryForwardCapShopsAct"); err != nil {
		return p, err
	}
	if p.capOSH, err = capOf(in.CarryForwardCapOsh, "/carryForwardCapOsh"); err != nil {
		return p, err
	}
	if in.EncashmentRate != api.LeavePolicyValuesEncashmentRateHigherOfBoth && in.EncashmentRate != api.LeavePolicyValuesEncashmentRateGross26 {
		return p, module.Invalid("/encashmentRate", "invalid", "Choose the encashment rate.")
	}
	code := strings.TrimSpace(in.SickLeaveCode)
	if !typeCodeOK(code) {
		return p, module.Invalid("/sickLeaveCode", "invalid", "Use the code of a leave type.")
	}
	ranges := []struct {
		v        int
		max      int
		ptr, msg string
	}{
		{in.MaternityWeeks, 52, "/maternityWeeks", "Enter 0 to 52 weeks."},
		{in.MaternityWeeksTwoOrMoreChildren, 52, "/maternityWeeksTwoOrMoreChildren", "Enter 0 to 52 weeks."},
		{in.MaternityWeeksAdoption, 52, "/maternityWeeksAdoption", "Enter 0 to 52 weeks."},
		{in.MaternityEligibilityDays, 365, "/maternityEligibilityDays", "Enter 0 to 365 days."},
		{in.MiscarriageWeeks, 52, "/miscarriageWeeks", "Enter 0 to 52 weeks."},
		{in.TubectomyWeeks, 52, "/tubectomyWeeks", "Enter 0 to 52 weeks."},
		{in.PregnancyIllnessMonths, 12, "/pregnancyIllnessMonths", "Enter 0 to 12 months."},
		{in.PaternityDays, 60, "/paternityDays", "Enter 0 to 60 days."},
		{in.BereavementDays, 60, "/bereavementDays", "Enter 0 to 60 days."},
	}
	for _, r := range ranges {
		if r.v < 0 || r.v > r.max {
			return p, module.Invalid(r.ptr, "invalid", r.msg)
		}
	}
	if !bonusPattern.MatchString(in.MedicalBonus) {
		return p, module.Invalid("/medicalBonus", "invalid", "Enter an amount in rupees, with up to two decimals.")
	}
	if in.WfhMonthlyCap != nil && (*in.WfhMonthlyCap < 0 || *in.WfhMonthlyCap > 31) {
		return p, module.Invalid("/wfhMonthlyCap", "invalid", "Enter 0 to 31 days a month, or leave it empty for no cap.")
	}
	p.law, p.encashment, p.sickCode, p.sickOnDischarge = string(in.LeaveLaw), string(in.EncashmentRate), code, in.SickPaidOnDischarge
	p.maternity, p.maternityTwo, p.adoption, p.eligibility = in.MaternityWeeks, in.MaternityWeeksTwoOrMoreChildren, in.MaternityWeeksAdoption, in.MaternityEligibilityDays
	p.miscarriage, p.tubectomy, p.illnessMonths = in.MiscarriageWeeks, in.TubectomyWeeks, in.PregnancyIllnessMonths
	p.paternity, p.bereavement, p.bonus, p.wfhCap = in.PaternityDays, in.BereavementDays, in.MedicalBonus, in.WfhMonthlyCap
	if in.MedicalBonusFreeCare != nil {
		p.freeCare, p.freeCareSet = *in.MedicalBonusFreeCare, true
	}
	p.compOff, p.compFull, p.compHalf, p.compExpiry = cur.compOff, cur.compFull, cur.compHalf, cur.compExpiry
	if in.CompOffEnabled != nil {
		p.compOff = *in.CompOffEnabled
	}
	if in.CompOffFullDayMinutes != nil {
		p.compFull = *in.CompOffFullDayMinutes
	}
	if in.CompOffHalfDayMinutes != nil {
		p.compHalf = *in.CompOffHalfDayMinutes
	}
	if in.CompOffExpiryDays != nil {
		p.compExpiry = *in.CompOffExpiryDays
	}
	p.advance, p.prorate = cur.advance, cur.prorate
	if in.AdvanceAccrual != nil {
		p.advance = *in.AdvanceAccrual
	}
	if in.ProrateJoiners != nil {
		p.prorate = *in.ProrateJoiners
	}
	if p.compFull < 30 || p.compFull > 1440 {
		return p, module.Invalid("/compOffFullDayMinutes", "invalid", "Enter 30 minutes to 24 hours.")
	}
	if p.compHalf < 30 || p.compHalf > p.compFull {
		return p, module.Invalid("/compOffHalfDayMinutes", "invalid", "Enter at least 30 minutes, and no more than the full day's time.")
	}
	if p.compExpiry < 1 || p.compExpiry > 365 {
		return p, module.Invalid("/compOffExpiryDays", "invalid", "Enter 1 to 365 days.")
	}
	p.optionalLimit = cur.optionalLimit
	if in.OptionalHolidayLimit != nil {
		p.optionalLimit = *in.OptionalHolidayLimit
	}
	if p.optionalLimit < 0 || p.optionalLimit > 20 {
		return p, module.Invalid("/optionalHolidayLimit", "invalid", "Enter 0 to 20 days.")
	}
	p.encashLimit = nil
	if in.EncashRequestLimit != nil {
		h, ok := halvesOf(*in.EncashRequestLimit)
		if !ok || h < 0 || h > 730 {
			return p, module.Invalid("/encashRequestLimit", "invalid", "Enter 0 to 365 days, in whole or half days, or leave it empty for the days above the carry-forward cap.")
		}
		p.encashLimit = &h
	}
	return p, nil
}

func (h *Handlers) UpdateLeavePolicy(ctx context.Context, req api.UpdateLeavePolicyRequestObject) (api.UpdateLeavePolicyResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("leave: no body")
	}
	var out api.LeavePolicy
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		stored, err := readPolicy(ctx, tx)
		if err != nil {
			return err
		}
		p, err := checkPolicy(*req.Body, stored)
		if err != nil {
			return err
		}
		var cur time.Time
		if err := tx.QueryRow(ctx, `SELECT updated_at FROM leave_policy_settings FOR NO KEY UPDATE`).Scan(&cur); err != nil {
			return err
		}
		if !cur.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		if _, err := tx.Exec(ctx, `UPDATE leave_policy_settings SET leave_law = $1, carry_forward_cap_shops_act = $2::numeric / 2,
			carry_forward_cap_osh = $3::numeric / 2, encashment_rate = $4, sick_leave_code = $5, sick_paid_on_discharge = $6, maternity_weeks = $7,
			maternity_weeks_two_children = $8, maternity_weeks_adoption = $9, maternity_eligibility_days = $10, miscarriage_weeks = $11,
			tubectomy_weeks = $12, pregnancy_illness_months = $13, paternity_days = $14, bereavement_days = $15, medical_bonus = $16::numeric,
			wfh_monthly_cap = $17, medical_bonus_free_care = CASE WHEN $18 THEN $19 ELSE medical_bonus_free_care END,
			comp_off_enabled = $20, comp_off_full_minutes = $21, comp_off_half_minutes = $22, comp_off_expiry_days = $23,
			advance_accrual = $24, prorate_joiners = $25, optional_holiday_limit = $26, encash_request_limit = $27::numeric / 2`,
			p.law, p.capShops, p.capOSH, p.encashment, p.sickCode, p.sickOnDischarge, p.maternity, p.maternityTwo, p.adoption, p.eligibility,
			p.miscarriage, p.tubectomy, p.illnessMonths, p.paternity, p.bereavement, p.bonus, p.wfhCap, p.freeCareSet, p.freeCare,
			p.compOff, p.compFull, p.compHalf, p.compExpiry, p.advance, p.prorate, p.optionalLimit, p.encashLimit); err != nil {
			return err
		}
		// Record the version now (the trigger is deferred), so the answer shows its source.
		if _, err := tx.Exec(ctx, `SET CONSTRAINTS ALL IMMEDIATE`); err != nil {
			return err
		}
		if out, v, err = h.policyOut(ctx, tx); err != nil {
			return err
		}
		return audit(ctx, tx, b, "leave.policy_updated", "leave_policy_settings", "")
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateLeavePolicy200JSONResponse{Body: out, Headers: api.UpdateLeavePolicy200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}
