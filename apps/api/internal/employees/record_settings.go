package employees

// The employee records settings (Z-41c2, IMP-342), area employee_records: the certification
// reminder days and the passport and visa reminder days (Z-41d), 60 by default from the design. HR managing records for all branches changes them;
// every change is a version (IMP-152) and an org admin's lock stops it. The worker reminds
// employees by them (app.certification_expiry_run), and the skills view shows Renew soon by them.

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitGetEmployeeRecordSettingsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitUpdateEmployeeRecordSettingsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

func readRecordSettings(ctx context.Context, tx db.Tx) (api.EmployeeRecordSettings, time.Time, error) {
	var s api.EmployeeRecordSettings
	var v time.Time
	var from *time.Time
	// The source and date are the latest version's (IMP-152), else the area's default; the company
	// filter is explicit as well as row-level security's.
	var items []string
	err := tx.QueryRow(ctx, `SELECT s.certification_reminder_days, s.travel_reminder_days, s.profile_strength_items, s.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'employee_records' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'employee_records')),
		(SELECT x.effective_from FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'employee_records' ORDER BY x.version DESC LIMIT 1)
		FROM employee_record_settings s WHERE s.tenant_id = app.current_tenant_id()`).Scan(&s.CertificationReminderDays, &s.TravelReminderDays, &items, &v, &s.Source, &from)
	if err != nil {
		return s, v, err
	}
	s.ProfileStrengthItems = make([]api.ProfileStrengthItem, len(items))
	for i, k := range items {
		s.ProfileStrengthItems[i] = api.ProfileStrengthItem(k)
	}
	if from != nil {
		s.EffectiveFrom = &openapi_types.Date{Time: *from}
	}
	s.Version = module.ETag(v)
	return s, v, nil
}

func (h *Handlers) GetEmployeeRecordSettings(ctx context.Context, _ api.GetEmployeeRecordSettingsRequestObject) (api.GetEmployeeRecordSettingsResponseObject, error) {
	var s api.EmployeeRecordSettings
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		view, err := db.HasPermission(ctx, tx, recordsView)
		if err != nil {
			return err
		}
		manage, err := db.HasPermission(ctx, tx, recordsManage)
		if err != nil {
			return err
		}
		if !view && !manage {
			return module.Refuse(httpx.Forbidden())
		}
		s, v, err = readRecordSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmployeeRecordSettings200JSONResponse{Body: s, Headers: api.GetEmployeeRecordSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

func (h *Handlers) UpdateEmployeeRecordSettings(ctx context.Context, req api.UpdateEmployeeRecordSettingsRequestObject) (api.UpdateEmployeeRecordSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	days, travel := req.Body.CertificationReminderDays, req.Body.TravelReminderDays
	var s api.EmployeeRecordSettings
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var all bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, recordsManage).Scan(&all); err != nil {
			return err
		}
		if !all {
			return module.Refuse(httpx.Forbidden())
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		if days < 1 || days > 365 {
			return module.Invalid("/certificationReminderDays", "range", "Enter 1 to 365 days.")
		}
		if travel < 1 || travel > 365 {
			return module.Invalid("/travelReminderDays", "range", "Enter 1 to 365 days.")
		}
		current, _, err := readRecordSettings(ctx, tx)
		if err != nil {
			return err
		}
		// D-80 (1): the Profile strength items, left out unchanged; each named once.
		items := make([]string, len(current.ProfileStrengthItems))
		for i, k := range current.ProfileStrengthItems {
			items[i] = string(k)
		}
		if req.Body.ProfileStrengthItems != nil {
			seen := map[api.ProfileStrengthItem]bool{}
			items = items[:0:0]
			for _, k := range *req.Body.ProfileStrengthItems {
				if seen[k] {
					return module.Invalid("/profileStrengthItems", "duplicate", "Name each item once.")
				}
				seen[k] = true
				items = append(items, string(k))
			}
		}
		same := len(items) == len(current.ProfileStrengthItems)
		for i := 0; same && i < len(items); i++ {
			same = items[i] == string(current.ProfileStrengthItems[i])
		}
		if current.CertificationReminderDays == days && current.TravelReminderDays == travel && same {
			// Nothing changed: no new version, nothing to audit (IMP-152 records a version only on a change).
			s, v, err = readRecordSettings(ctx, tx)
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE employee_record_settings SET certification_reminder_days = $2, travel_reminder_days = $3, profile_strength_items = $4
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`, version, days, travel, items)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, v, err = readRecordSettings(ctx, tx); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger), from today.
		s.Source = "Company setting"
		var day time.Time
		if err := tx.QueryRow(ctx, `SELECT `+today).Scan(&day); err != nil {
			return err
		}
		s.EffectiveFrom = &openapi_types.Date{Time: day}
		return db.RecordAuditDetails(ctx, tx, b, "employee_records.settings_updated", "employee_record_settings", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"certificationReminderDays": strconv.Itoa(days), "travelReminderDays": strconv.Itoa(travel), "profileStrengthItems": strings.Join(items, ",")})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateEmployeeRecordSettings200JSONResponse{Body: s, Headers: api.UpdateEmployeeRecordSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}
