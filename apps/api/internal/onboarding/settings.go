package onboarding

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// defaultSource names where the defaults come from: provisional, until the owner decides.
const defaultSource = "Provisional default (BR-ONB-001; design Onboarding.dc.html, 2026-12-12)"

// defaultThresholds are the design's readiness thresholds and windows (BR-ONB-001, provisional):
// at risk within 7 days below 80% done, behind within 14 days below 50%; attention for a joiner
// starting within 7 days with items pending; IT items 5 days before joining; a 6-week calendar.
var defaultThresholds = api.OnboardingThresholds{
	AtRiskDays: 7, AtRiskPercent: 80, BehindDays: 14, BehindPercent: 50, AttentionDays: 7, ItDueDays: 5, CalendarWeeks: 6,
}

// defaultJoinedStatus: a joiner starts on probation (BR-ONB-001, provisional).
const defaultJoinedStatus = api.OnboardingJoinedStatusProbation

// defaultTemplate is the design's suggested checklist of 13 items, and since Z-29b the maternity benefits notice (Onboarding.dc.html CHECK,
// L2096-2098; BR-ONB-001, provisional). Sub-texts that stated a rule (a default tax regime, a
// signature) or a sample device or address are made neutral. The payroll forms (Form 11,
// nominations, tax regime, previous employer's salary, UAN) are tasks the joiner ticks; their
// forms wait for HR-007. HR verifies the documents and the bank details.
var defaultTemplate = []api.OnboardingTemplateItem{
	{Key: "age", Group: "documents", Title: "Proof of age", Detail: "Birth certificate, school leaving certificate or passport", Owner: "joiner", NeedsVerification: true},
	{Key: "edu", Group: "documents", Title: "Attested education certificates", Detail: "Degree and mark sheets", Owner: "joiner", NeedsVerification: true},
	{Key: "rel", Group: "documents", Title: "Release letter from previous employer", Detail: "If applicable", Owner: "joiner", NeedsVerification: true},
	{Key: "ack", Group: "documents", Title: "Acknowledge HR policies and Code of Conduct", Detail: "Read the employee handbook", Owner: "joiner"},
	// Z-29b (KL-123; F3): the maternity benefits notice, nursing breaks included (My leave).
	{Key: "maternity", Group: "documents", Title: "Read the maternity benefits notice", Detail: "My leave › Maternity benefits: leave, the medical bonus, nursing breaks and the creche", Owner: "joiner"},
	{Key: "bank", Group: "payroll", Title: "Bank account and PAN", Detail: "For salary credit and TDS", Owner: "joiner", NeedsVerification: true},
	{Key: "uan", Group: "payroll", Title: "UAN (if you have one)", Detail: "Carries your PF across employers", Owner: "joiner"},
	{Key: "f11", Group: "payroll", Title: "PF declaration (Form 11)", Detail: "Whether you were a PF member before", Owner: "joiner"},
	{Key: "nom", Group: "payroll", Title: "Nominations for PF, gratuity and insurance", Detail: "Pick family members and their shares", Owner: "joiner"},
	{Key: "regime", Group: "payroll", Title: "Choose your tax regime", Detail: "Tell payroll which regime to use this year", Owner: "joiner"},
	{Key: "prev", Group: "payroll", Title: "Previous employer's salary this year", Detail: "So TDS isn't short; Form 16 or payslips", Owner: "joiner"},
	{Key: "emerg", Group: "payroll", Title: "Emergency contact", Detail: "Someone we can call", Owner: "joiner"},
	{Key: "laptop", Group: "day_one", Title: "Laptop imaged and tagged", Detail: "Ready on the first day", Owner: "it"},
	{Key: "mail", Group: "day_one", Title: "Email and chat account", Detail: "Work email and team chat", Owner: "it"},
}

// defaultAgenda is a generic first day (the design's times, without its sample names; BR-ONB-001).
var defaultAgenda = []api.OnboardingAgendaEntry{
	{Time: "09:30", Title: "Reception", Detail: "Bring your original ID"},
	{Time: "10:00", Title: "HR induction", Detail: "Policies, handbook, payroll and benefits"},
	{Time: "11:30", Title: "Laptop and accounts", Detail: "IT sets up your email and access"},
	{Time: "13:00", Title: "Lunch with your team", Detail: ""},
	{Time: "14:30", Title: "1:1 with your manager", Detail: "Your first 30 days"},
}

// settings are a company's onboarding settings, or the defaults (version 0).
type settings struct {
	th      api.OnboardingThresholds
	agenda  []api.OnboardingAgendaEntry
	joined  api.OnboardingJoinedStatus
	version int
}

func loadSettings(ctx context.Context, tx db.Tx) (settings, error) {
	s := settings{th: defaultThresholds, agenda: append([]api.OnboardingAgendaEntry{}, defaultAgenda...), joined: defaultJoinedStatus}
	var agenda []byte
	var joined string
	err := tx.QueryRow(ctx, `SELECT at_risk_days, at_risk_percent, behind_days, behind_percent, attention_days, it_due_days, calendar_weeks,
		joined_status, agenda, version FROM onboarding_settings`).Scan(&s.th.AtRiskDays, &s.th.AtRiskPercent, &s.th.BehindDays, &s.th.BehindPercent,
		&s.th.AttentionDays, &s.th.ItDueDays, &s.th.CalendarWeeks, &joined, &agenda, &s.version)
	if errors.Is(err, pgx.ErrNoRows) {
		return s, nil
	}
	if err != nil {
		return s, err
	}
	s.joined, s.agenda = api.OnboardingJoinedStatus(joined), []api.OnboardingAgendaEntry{}
	if err := json.Unmarshal(agenda, &s.agenda); err != nil {
		return s, err
	}
	return s, nil
}

// loadTemplate reads the company's checklist template, or the suggested one when it has none.
func loadTemplate(ctx context.Context, tx db.Tx) ([]api.OnboardingTemplateItem, bool, error) {
	rows, err := tx.Query(ctx, `SELECT key, item_group, title, detail, owner, needs_verification FROM onboarding_checklist_templates ORDER BY position, key`)
	if err != nil {
		return nil, false, err
	}
	defer rows.Close()
	out := []api.OnboardingTemplateItem{}
	for rows.Next() {
		var it api.OnboardingTemplateItem
		var group, owner string
		if err := rows.Scan(&it.Key, &group, &it.Title, &it.Detail, &owner, &it.NeedsVerification); err != nil {
			return nil, false, err
		}
		it.Group, it.Owner = api.OnboardingItemGroup(group), api.OnboardingItemOwner(owner)
		out = append(out, it)
	}
	if err := rows.Err(); err != nil {
		return nil, false, err
	}
	if len(out) == 0 {
		return append([]api.OnboardingTemplateItem{}, defaultTemplate...), false, nil
	}
	return out, true, nil
}

func readSettings(ctx context.Context, tx db.Tx) (api.OnboardingSettings, error) {
	var out api.OnboardingSettings
	s, err := loadSettings(ctx, tx)
	if err != nil {
		return out, err
	}
	tmpl, own, err := loadTemplate(ctx, tx)
	if err != nil {
		return out, err
	}
	out.Template, out.Agenda, out.Thresholds, out.JoinedStatus = tmpl, s.agenda, s.th, s.joined
	out.IsDefault = s.version == 0 && !own
	out.Source = "Company setting"
	if out.IsDefault {
		out.Source = defaultSource
	}
	out.Version = etag(s.version)
	return out, nil
}

func (h *Handlers) GetOnboardingSettings(ctx context.Context, _ api.GetOnboardingSettingsRequestObject) (api.GetOnboardingSettingsResponseObject, error) {
	var out api.OnboardingSettings
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx); err != nil {
			return err
		}
		var err error
		out, err = readSettings(ctx, tx)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetOnboardingSettings200JSONResponse{Body: out, Headers: api.GetOnboardingSettings200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

var (
	itemKey   = regexp.MustCompile(`^[a-z][a-z0-9_]{0,39}$`)
	clockTime = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)
)

// checkSettings answers 422 on the first field in error.
func checkSettings(in *api.OnboardingSettingsInput) error {
	n := len(in.Template)
	if n < 1 || n > 100 {
		return module.Invalid("/template", "length", "Keep 1 to 100 checklist items.")
	}
	seen := map[string]bool{}
	for i := range in.Template {
		it := &in.Template[i]
		p := "/template/" + strconv.Itoa(i)
		it.Title, it.Detail = strings.TrimSpace(it.Title), strings.TrimSpace(it.Detail)
		switch {
		case !itemKey.MatchString(it.Key):
			return module.Invalid(p+"/key", "format", "Use lower-case letters, digits and underscores, starting with a letter.")
		case seen[it.Key]:
			return module.Invalid(p+"/key", "duplicate", "Each item needs its own key.")
		case it.Group != "documents" && it.Group != "payroll" && it.Group != "day_one":
			return module.Invalid(p+"/group", "unknown", "Choose documents, payroll or day one.")
		case it.Owner != "joiner" && it.Owner != "hr" && it.Owner != "it":
			return module.Invalid(p+"/owner", "unknown", "Choose the joiner, HR or IT.")
		case it.Title == "" || len([]rune(it.Title)) > 120:
			return module.Invalid(p+"/title", "length", "Enter a title of up to 120 characters.")
		case len([]rune(it.Detail)) > 300:
			return module.Invalid(p+"/detail", "length", "Keep the detail to 300 characters.")
		}
		seen[it.Key] = true
	}
	if len(in.Agenda) > 12 {
		return module.Invalid("/agenda", "length", "Keep the agenda to 12 entries.")
	}
	for i := range in.Agenda {
		a := &in.Agenda[i]
		p := "/agenda/" + strconv.Itoa(i)
		a.Title, a.Detail = strings.TrimSpace(a.Title), strings.TrimSpace(a.Detail)
		switch {
		case !clockTime.MatchString(a.Time):
			return module.Invalid(p+"/time", "format", "Use a 24-hour time such as 09:30.")
		case a.Title == "" || len([]rune(a.Title)) > 80:
			return module.Invalid(p+"/title", "length", "Enter a title of up to 80 characters.")
		case len([]rune(a.Detail)) > 160:
			return module.Invalid(p+"/detail", "length", "Keep the detail to 160 characters.")
		}
	}
	t := in.Thresholds
	for _, c := range []struct {
		field     string
		v, lo, hi int
	}{{"atRiskDays", t.AtRiskDays, 1, 90}, {"atRiskPercent", t.AtRiskPercent, 1, 100}, {"behindDays", t.BehindDays, 1, 180},
		{"behindPercent", t.BehindPercent, 1, 100}, {"attentionDays", t.AttentionDays, 1, 90}, {"itDueDays", t.ItDueDays, 0, 90}, {"calendarWeeks", t.CalendarWeeks, 1, 26}} {
		if c.v < c.lo || c.v > c.hi {
			return module.Invalid("/thresholds/"+c.field, "range", "Choose from "+strconv.Itoa(c.lo)+" to "+strconv.Itoa(c.hi)+".")
		}
	}
	if t.AtRiskDays > t.BehindDays {
		return module.Invalid("/thresholds/behindDays", "range", "The behind window is at least the at-risk window.")
	}
	if in.JoinedStatus != "probation" && in.JoinedStatus != "active" {
		return module.Invalid("/joinedStatus", "unknown", "Choose probation or active.")
	}
	return nil
}

func (h *Handlers) UpdateOnboardingSettings(ctx context.Context, req api.UpdateOnboardingSettingsRequestObject) (api.UpdateOnboardingSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("onboarding: no body")
	}
	in := *req.Body
	var out api.OnboardingSettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx); err != nil {
			return err
		}
		want, err := parseVersion(req.Params.IfMatch, true)
		if err != nil {
			return err
		}
		var version int
		err = tx.QueryRow(ctx, `SELECT version FROM onboarding_settings FOR NO KEY UPDATE`).Scan(&version)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if version != want {
			return module.Refuse(httpx.StaleVersion())
		}
		if err := checkSettings(&in); err != nil {
			return err
		}
		agenda, err := json.Marshal(in.Agenda)
		if err != nil {
			return err
		}
		t := in.Thresholds
		if _, err := tx.Exec(ctx, `INSERT INTO onboarding_settings (tenant_id, at_risk_days, at_risk_percent, behind_days, behind_percent, attention_days, it_due_days, calendar_weeks, joined_status, agenda)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
			ON CONFLICT (tenant_id) DO UPDATE SET at_risk_days = EXCLUDED.at_risk_days, at_risk_percent = EXCLUDED.at_risk_percent,
			  behind_days = EXCLUDED.behind_days, behind_percent = EXCLUDED.behind_percent, attention_days = EXCLUDED.attention_days,
			  it_due_days = EXCLUDED.it_due_days, calendar_weeks = EXCLUDED.calendar_weeks, joined_status = EXCLUDED.joined_status, agenda = EXCLUDED.agenda`,
			b.TenantID, t.AtRiskDays, t.AtRiskPercent, t.BehindDays, t.BehindPercent, t.AttentionDays, t.ItDueDays, t.CalendarWeeks, string(in.JoinedStatus), agenda); err != nil {
			return err
		}
		// The template is replaced; joiners already added keep their copy.
		if _, err := tx.Exec(ctx, `DELETE FROM onboarding_checklist_templates`); err != nil {
			return err
		}
		for i, it := range in.Template {
			if _, err := tx.Exec(ctx, `INSERT INTO onboarding_checklist_templates (tenant_id, key, item_group, title, detail, owner, needs_verification, position)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, b.TenantID, it.Key, string(it.Group), it.Title, it.Detail, string(it.Owner), it.NeedsVerification, i+1); err != nil {
				return err
			}
		}
		if out, err = readSettings(ctx, tx); err != nil {
			return err
		}
		return audit(ctx, tx, b, "onboarding.settings_updated", "")
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.UpdateOnboardingSettings200JSONResponse{Body: out, Headers: api.UpdateOnboardingSettings200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}
