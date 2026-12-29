package employees

// The Aadhaar last 4 digits (IMP-170; owner decision 2026-12-16 F6 and F7, BR-DATA-002). The full
// number is never accepted, stored, answered or logged: the contract refuses anything but four digits
// (422 /last4, never shortened), and migration 00081's check does again. The digits are recorded by
// HR (employees.records.manage covering the employee) or by the employee on their own profile, each
// time with consent to the purpose notice in force, which the database stamps (who, when, which
// notice version). They are answered masked, XXXX XXXX 1234, to the employee and to records viewers;
// managers hold neither and never see them. They are deleted a year after exit (00081's purge, run by
// the retention job of IMP-185). The notice is HR's setting, area aadhaar of the policy settings
// framework (IMP-152): versioned, audited, lockable by an org admin. Nothing is a compliance claim.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitGetEmployeeAadhaarResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitSetEmployeeAadhaarResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitRemoveEmployeeAadhaarResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetMyAadhaarResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitSetMyAadhaarResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitRemoveMyAadhaarResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitGetAadhaarSettingsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateAadhaarSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }

// MaskAadhaar shows the last 4 digits behind XXXX XXXX, the only form the digits are ever answered in.
func MaskAadhaar(last4 string) string { return "XXXX XXXX " + last4 }

// fourDigits reports whether s is exactly four ASCII digits (the contract checks first, the database again).
func fourDigits(s string) bool {
	if len(s) != 4 {
		return false
	}
	for _, c := range []byte(s) {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

// noticeJSON is app.aadhaar_notice() (migration 00081): the notice in force today, with its version.
type noticeJSON struct {
	Text          string `json:"text"`
	Version       int    `json:"version"`
	Source        string `json:"source"`
	EffectiveFrom string `json:"effective_from"`
}

func readNotice(ctx context.Context, tx db.Tx) (api.AadhaarNotice, error) {
	var raw *string
	if err := tx.QueryRow(ctx, `SELECT app.aadhaar_notice()::text`).Scan(&raw); err != nil {
		return api.AadhaarNotice{}, err
	}
	if raw == nil {
		return api.AadhaarNotice{}, errors.New("employees: the company has no Aadhaar notice")
	}
	var n noticeJSON
	if err := json.Unmarshal([]byte(*raw), &n); err != nil {
		return api.AadhaarNotice{}, err
	}
	from, err := time.Parse(time.DateOnly, n.EffectiveFrom)
	if err != nil {
		return api.AadhaarNotice{}, err
	}
	return api.AadhaarNotice{Text: n.Text, Version: n.Version, Source: n.Source, EffectiveFrom: openapi_types.Date{Time: from}}, nil
}

// readAadhaar answers the employee's last 4 digits masked, with the consent and the notice in force.
func readAadhaar(ctx context.Context, tx db.Tx, employee openapi_types.UUID, canChange bool) (api.EmployeeAadhaar, error) {
	out := api.EmployeeAadhaar{Status: api.EmployeeAadhaarStatusNone, CanChange: canChange}
	notice, err := readNotice(ctx, tx)
	if err != nil {
		return out, err
	}
	out.Notice = notice
	var last4, by string
	var c api.AadhaarConsent
	err = tx.QueryRow(ctx, `SELECT a.aadhaar_last4, a.consent_at, a.consent_by, a.consent_notice_version, u.display_name
		FROM employee_aadhaar a LEFT JOIN users u ON u.tenant_id = a.tenant_id AND u.id = a.consent_recorded_by
		WHERE a.employee_id = $1`, employee).Scan(&last4, &c.At, &by, &c.NoticeVersion, &c.RecordedBy)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	c.By = api.AadhaarConsentBy(by)
	out.Status, out.Masked, out.Consent = api.EmployeeAadhaarStatusOnFile, module.Ptr(MaskAadhaar(last4)), &c
	return out, nil
}

// writeAadhaar records the digits with consent to the notice in force; the database stamps the
// consent and checks the digits and the notice version again.
func writeAadhaar(ctx context.Context, tx db.Tx, b db.Binding, employee openapi_types.UUID, in *api.AadhaarWrite) error {
	if in == nil {
		return errors.New("employees: no body")
	}
	if !fourDigits(in.Last4) {
		return module.Invalid("/last4", "format", "Enter only the last 4 digits of the Aadhaar number.")
	}
	if !in.Consent {
		return module.Invalid("/consent", "required", "Consent to the notice is needed before the digits are recorded.")
	}
	if err := lockEmployee(ctx, tx, "aadhaar", employee); err != nil {
		return err
	}
	notice, err := readNotice(ctx, tx)
	if err != nil {
		return err
	}
	if notice.Version < 1 || in.NoticeVersion != notice.Version {
		return module.Conflict("notice_changed", "The Aadhaar notice has changed. Read the current notice and give consent again.")
	}
	if _, err := tx.Exec(ctx, `INSERT INTO employee_aadhaar (tenant_id, employee_id, aadhaar_last4, consent_notice_version)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (tenant_id, employee_id) DO UPDATE
		SET aadhaar_last4 = EXCLUDED.aadhaar_last4, consent_notice_version = EXCLUDED.consent_notice_version`,
		b.TenantID, employee, in.Last4, in.NoticeVersion); err != nil {
		return err
	}
	// The audit keeps who and which notice, never the digits.
	return db.RecordAuditDetails(ctx, tx, b, "employee.aadhaar_set", "employee", employee.String(), httpx.RequestIDFrom(ctx),
		map[string]string{"noticeVersion": strconv.Itoa(in.NoticeVersion)})
}

// removeAadhaar deletes the digits and their consent (consent withdrawn); 404 when none is on file.
func removeAadhaar(ctx context.Context, tx db.Tx, b db.Binding, employee openapi_types.UUID) error {
	if err := lockEmployee(ctx, tx, "aadhaar", employee); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `DELETE FROM employee_aadhaar WHERE employee_id = $1`, employee)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return module.NotFound()
	}
	return db.RecordAudit(ctx, tx, b, "employee.aadhaar_removed", "employee", employee.String(), httpx.RequestIDFrom(ctx))
}

// ---- An employee's (HR) ----

// GetEmployeeAadhaar answers the last 4 digits masked to records viewers covering the employee.
func (h *Handlers) GetEmployeeAadhaar(ctx context.Context, req api.GetEmployeeAadhaarRequestObject) (api.GetEmployeeAadhaarResponseObject, error) {
	var out api.EmployeeAadhaar
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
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
		seeView, err := tryCovered(ctx, tx, recordsView, req.EmployeeId)
		if err != nil {
			return err
		}
		seeManage, err := tryCovered(ctx, tx, recordsManage, req.EmployeeId)
		if err != nil {
			return err
		}
		if !seeView && !seeManage {
			return module.NotFound()
		}
		if out, err = readAadhaar(ctx, tx, req.EmployeeId, seeManage); err != nil {
			return err
		}
		// D-80 (4): each read is audited, a sensitive view when it is someone else's.
		return db.RecordSensitiveRead(ctx, tx, b, "employee.aadhaar_viewed", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx),
			"aadhaar", req.EmployeeId.String(), nil)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmployeeAadhaar200JSONResponse{Body: out}, nil
}

// tryCovered reports whether the caller holds code covering the employee.
func tryCovered(ctx context.Context, tx db.Tx, code string, employee openapi_types.UUID) (bool, error) {
	var ok bool
	err := tx.QueryRow(ctx, `SELECT app.current_user_covers_employee($1, $2)`, code, employee).Scan(&ok)
	return ok, err
}

// SetEmployeeAadhaar records the digits with the employee's consent, recorded by HR.
func (h *Handlers) SetEmployeeAadhaar(ctx context.Context, req api.SetEmployeeAadhaarRequestObject) (api.SetEmployeeAadhaarResponseObject, error) {
	var out api.EmployeeAadhaar
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, recordsManage); err != nil {
			return err
		}
		if err := covered(ctx, tx, recordsManage, req.EmployeeId); err != nil {
			return err
		}
		if err := writeAadhaar(ctx, tx, b, req.EmployeeId, req.Body); err != nil {
			return err
		}
		var err error
		out, err = readAadhaar(ctx, tx, req.EmployeeId, true)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetEmployeeAadhaar200JSONResponse{Body: out}, nil
}

// RemoveEmployeeAadhaar removes the digits and their consent.
func (h *Handlers) RemoveEmployeeAadhaar(ctx context.Context, req api.RemoveEmployeeAadhaarRequestObject) (api.RemoveEmployeeAadhaarResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, recordsManage); err != nil {
			return err
		}
		if err := covered(ctx, tx, recordsManage, req.EmployeeId); err != nil {
			return err
		}
		return removeAadhaar(ctx, tx, b, req.EmployeeId)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveEmployeeAadhaar204Response{}, nil
}

// ---- The caller's own ----

func (h *Handlers) GetMyAadhaar(ctx context.Context, _ api.GetMyAadhaarRequestObject) (api.GetMyAadhaarResponseObject, error) {
	var out api.EmployeeAadhaar
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		out, err = readAadhaar(ctx, tx, me, true)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyAadhaar200JSONResponse{Body: out}, nil
}

func (h *Handlers) SetMyAadhaar(ctx context.Context, req api.SetMyAadhaarRequestObject) (api.SetMyAadhaarResponseObject, error) {
	var out api.EmployeeAadhaar
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if err := writeAadhaar(ctx, tx, b, me, req.Body); err != nil {
			return err
		}
		out, err = readAadhaar(ctx, tx, me, true)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetMyAadhaar200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemoveMyAadhaar(ctx context.Context, _ api.RemoveMyAadhaarRequestObject) (api.RemoveMyAadhaarResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		return removeAadhaar(ctx, tx, b, me)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemoveMyAadhaar204Response{}, nil
}

// ---- The notice (settings) ----

func readAadhaarSettings(ctx context.Context, tx db.Tx) (api.AadhaarSettings, time.Time, error) {
	var s api.AadhaarSettings
	var v time.Time
	var from *time.Time
	// The source and date are the latest version's (IMP-152), else the area's default; the company
	// filter is explicit as well as row-level security's.
	err := tx.QueryRow(ctx, `SELECT s.notice_text, s.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'aadhaar' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'aadhaar')),
		(SELECT x.effective_from FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'aadhaar' ORDER BY x.version DESC LIMIT 1),
		coalesce((SELECT max(x.version) FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'aadhaar'), 0)
		FROM aadhaar_settings s WHERE s.tenant_id = app.current_tenant_id()`).Scan(&s.NoticeText, &v, &s.Source, &from, &s.NoticeVersion)
	if err != nil {
		return s, v, err
	}
	if from != nil {
		s.EffectiveFrom = &openapi_types.Date{Time: *from}
	}
	s.Version = module.ETag(v)
	return s, v, nil
}

func (h *Handlers) GetAadhaarSettings(ctx context.Context, _ api.GetAadhaarSettingsRequestObject) (api.GetAadhaarSettingsResponseObject, error) {
	var s api.AadhaarSettings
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
		s, v, err = readAadhaarSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetAadhaarSettings200JSONResponse{Body: s, Headers: api.GetAadhaarSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

func (h *Handlers) UpdateAadhaarSettings(ctx context.Context, req api.UpdateAadhaarSettingsRequestObject) (api.UpdateAadhaarSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	text := strings.TrimSpace(req.Body.NoticeText)
	var s api.AadhaarSettings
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
		if n := len([]rune(text)); n < 40 || n > 4000 {
			return module.Invalid("/noticeText", "length", "Write the notice in 40 to 4000 characters.")
		}
		current, _, err := readAadhaarSettings(ctx, tx)
		if err != nil {
			return err
		}
		if current.NoticeText == text {
			// Nothing changed: no new version, nothing to audit (IMP-152 records a version only on a change).
			s, v, err = readAadhaarSettings(ctx, tx)
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE aadhaar_settings SET notice_text = $2 WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`, version, text)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, v, err = readAadhaarSettings(ctx, tx); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger), from today.
		s.Source = "Company setting"
		s.NoticeVersion++
		var day time.Time
		if err := tx.QueryRow(ctx, `SELECT `+today).Scan(&day); err != nil {
			return err
		}
		s.EffectiveFrom = &openapi_types.Date{Time: day}
		return db.RecordAuditDetails(ctx, tx, b, "aadhaar.settings_updated", "aadhaar_settings", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"noticeVersion": strconv.Itoa(s.NoticeVersion)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateAadhaarSettings200JSONResponse{Body: s, Headers: api.UpdateAadhaarSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}
