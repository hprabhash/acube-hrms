//go:build integration

package activity_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type policySetting struct {
	Area, Title, Source          string
	Statutory, CanEdit, CanLock  bool
	Version                      int
	EffectiveFrom, ClosedThrough *string
	ChangedBy, ScreenPath        *string
	Lock                         *struct{ Reason, LockedBy, LockedAt string }
}

// problem checks a refusal's status and, when given, its problem code.
func problem(t *testing.T, w *httptest.ResponseRecorder, want int, code string) {
	t.Helper()
	if body := apitest.Status(t, w, want, code); code != "" && !strings.Contains(body, `"`+code+`"`) {
		t.Fatalf("want problem %s: %s", code, body)
	}
}

func policySettings(t *testing.T, e *apitest.Env, s apitest.Session) map[string]policySetting {
	t.Helper()
	list := apitest.JSON[struct{ Data []policySetting }](t, e.Do(http.MethodGet, "/api/v1/policy-settings", s, nil), 200)
	out := map[string]policySetting{}
	for _, p := range list.Data {
		out[p.Area] = p
	}
	return out
}

// IMP-152: org admins see every area and may lock; an owning role sees its own areas and may edit
// them; nobody else sees any.
func TestPolicySettingsList(t *testing.T) {
	e := apitest.New(t)
	admin := e.User(apitest.TenantA, "pol152a@tenant-a.example", "Pia Admin")
	e.Grant(admin, "organization.settings.manage")
	att := e.User(apitest.TenantA, "pol152t@tenant-a.example", "Pranav Attendance")
	e.Grant(att, "attendance.manage")
	branch := e.User(apitest.TenantA, "pol152b@tenant-a.example", "Prisha Branch")
	e.GrantIn(branch, []string{headOffice}, "attendance.manage")
	e.User(apitest.TenantA, "pol152p@tenant-a.example", "Pooja Person")

	all := policySettings(t, e, e.SignIn("pol152a@tenant-a.example"))
	// IMP-170 adds aadhaar (the Aadhaar purpose notice; screen HR › Employees › Aadhaar notice).
	// IMP-168 adds assets (accessory categories and the low-stock mark; screen Assets › Accessories › Settings).
	// IMP-166 adds claims (bill threshold, manager first, benefit types, with the claim types; screen Payroll › Settings › Reimbursements).
	// IMP-164 adds loans (advances only, personal loans off; screen Payroll › Settings › Loans and advances).
	// IMP-160 adds timesheets (deadline, reminders, daily note, reopening, Done %; screen Timesheets › Settings).
	// IMP-158 adds approvals (reminder and escalation days, delegation; screen Admin › Approvals).
	// IMP-154 adds the leave policy (statutory, a leave-year period, screen Leave policy › Policy).
	// IMP-172 adds email (sending on or off, the sender; screen Admin › Integrations › Email sending).
	// IMP-176 adds policies (the policy documents' acknowledgement default; screen HR › Policies).
	// IMP-174 adds legal_details (the company's legal details; screen Admin › Settings › Organisation).
	// Z-41c2 (IMP-342) adds employee_records (the certification reminder days; screen HR › Employees › Records settings).
	// IMP-178 adds statutory_outputs (the ECR's NCP rounding and the output formats; screen Payroll › Settings › Statutory outputs).
	// IMP-182 adds appraisals (the rating scale and the stages; screen HR › Appraisals › Settings).
	// Z-92f (D-48, 2026-12-23): legal (the Privacy and Acceptable use texts) is the 24th area.
	// D-52 (IMP-393, migration 00244): ip_allowlist (the sign-in IP allow-list; screen Admin › Settings › Network) is the 25th.
	// D-79 (IMP-399, migration 00284): payslip_template (the payslip's switches; screen Payroll › Settings › Payslip template) is the 26th.
	want := []string{"organization", "notifications", "attendance", "leave", "payroll", "exits", "onboarding", "helpdesk", "projects", "leave_policy", "approvals", "timesheets", "loans", "claims", "assets", "aadhaar", "email", "legal_details", "policies", "statutory_outputs", "appraisals", "retention", "employee_records", "legal", "ip_allowlist", "payslip_template"}
	if len(all) != len(want) {
		t.Fatalf("an org admin sees %d areas, want %d: %+v", len(all), len(want), all)
	}
	for _, k := range want {
		p, ok := all[k]
		if !ok || p.Title == "" || p.Source == "" || !p.CanLock || p.Lock != nil {
			t.Fatalf("%s: %+v", k, p)
		}
	}
	if !all["organization"].CanEdit || !all["helpdesk"].CanEdit || all["attendance"].CanEdit || all["payroll"].CanEdit {
		t.Fatalf("canEdit follows the owning permission: %+v", all)
	}
	if lp := all["leave_policy"]; !lp.Statutory || lp.ScreenPath == nil || *lp.ScreenPath != "/hr/leave?tab=policy" {
		t.Fatalf("leave policy: %+v", lp)
	}
	if !all["payroll"].Statutory || all["attendance"].Statutory {
		t.Fatalf("statutory: %+v %+v", all["payroll"], all["attendance"])
	}
	a := all["attendance"]
	if a.Version != 1 || a.EffectiveFrom != nil || a.ChangedBy != nil || a.ScreenPath == nil || *a.ScreenPath != "/hr/attendance?tab=shifts" ||
		a.Source != "Owner decision 2026-12-16 (items 2, 3); provisional default (BR-ATT-001)" {
		t.Fatalf("attendance baseline: %+v", a)
	}

	mine := policySettings(t, e, e.SignIn("pol152t@tenant-a.example"))
	if len(mine) != 1 || !mine["attendance"].CanEdit || mine["attendance"].CanLock {
		t.Fatalf("the attendance manager sees attendance only, editable, not lockable: %+v", mine)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/policy-settings", e.SignIn("pol152b@tenant-a.example"), nil), 403, "a branch-limited grant sees none")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/policy-settings", e.SignIn("pol152p@tenant-a.example"), nil), 403, "a person without rights sees none")
}

// IMP-152: an org admin locks an area with a reason; every write to it is refused with 409
// setting_locked until unlocked; both are audited; the history keeps each change.
func TestPolicySettingsLock(t *testing.T) {
	e := apitest.New(t)
	admin := e.User(apitest.TenantA, "pol152l@tenant-a.example", "Pia Admin")
	e.Grant(admin, "organization.settings.manage")
	att := e.User(apitest.TenantA, "pol152m@tenant-a.example", "Pranav Attendance")
	e.Grant(att, "attendance.manage")
	ad := e.SignIn("pol152l@tenant-a.example")
	am := e.SignIn("pol152m@tenant-a.example")

	problem(t, e.Do(http.MethodPost, "/api/v1/policy-settings/attendance/lock", am, map[string]any{"reason": "Fixed for the audit"}), 403, "")
	problem(t, e.Do(http.MethodPost, "/api/v1/policy-settings/attendance/lock", ad, map[string]any{"reason": "x"}), 422, "")
	l := apitest.JSON[policySetting](t, e.Do(http.MethodPost, "/api/v1/policy-settings/attendance/lock", ad, map[string]any{"reason": " Fixed for the audit "}), 200)
	if l.Lock == nil || l.Lock.Reason != "Fixed for the audit" || l.Lock.LockedBy != "Pia Admin" || l.CanEdit {
		t.Fatalf("locked: %+v %+v", l, l.Lock)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/policy-settings/attendance/lock", ad, map[string]any{"reason": "Again"}), 409, "already_locked")

	// The owning role sees it read-only, and its writes are refused.
	if m := policySettings(t, e, am)["attendance"]; m.CanEdit || m.Lock == nil || m.Lock.Reason != "Fixed for the audit" {
		t.Fatalf("the attendance manager sees the lock: %+v", m)
	}
	st := e.Do(http.MethodGet, "/api/v1/attendance-settings", am, nil)
	problem(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", am, map[string]any{"graceMinutes": 10}, "If-Match", st.Header().Get("ETag")), 409, "setting_locked")
	problem(t, e.Do(http.MethodPost, "/api/v1/shifts", am, map[string]any{"name": "Locked shift", "kind": "fixed", "startTime": "10:00", "endTime": "19:00", "breakMinutes": 60, "weekdays": []int{1, 2, 3, 4, 5}},
		"Idempotency-Key", "pol152-shift-1"), 409, "setting_locked")

	problem(t, e.Do(http.MethodPost, "/api/v1/policy-settings/attendance/unlock", am, map[string]any{"reason": "Done"}), 403, "")
	problem(t, e.Do(http.MethodPost, "/api/v1/policy-settings/helpdesk/unlock", ad, map[string]any{"reason": "Done"}), 409, "not_locked")
	u := apitest.JSON[policySetting](t, e.Do(http.MethodPost, "/api/v1/policy-settings/attendance/unlock", ad, map[string]any{"reason": "Audit finished"}), 200)
	if u.Lock != nil {
		t.Fatalf("unlocked: %+v", u.Lock)
	}
	st = e.Do(http.MethodGet, "/api/v1/attendance-settings", am, nil)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/attendance-settings", am, map[string]any{"graceMinutes": 10}, "If-Match", st.Header().Get("ETag")), 200, "writes work again")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action IN ('policy_setting.locked', 'policy_setting.unlocked') AND actor_user_id = $2`, apitest.TenantA, admin); n != 2 {
		t.Fatalf("audit: %d", n)
	}

	// The change is version 2, made by the attendance manager, from today; the history keeps both.
	cur := policySettings(t, e, am)["attendance"]
	if cur.Version != 2 || cur.ChangedBy == nil || *cur.ChangedBy != "Pranav Attendance" || cur.Source != "Company setting" || cur.EffectiveFrom == nil {
		t.Fatalf("after the change: %+v", cur)
	}
	h := apitest.JSON[struct {
		Data []struct {
			Version       int
			EffectiveFrom *string
			Source        string
			ChangedBy     *string
			Values        map[string]any
		}
	}](t, e.Do(http.MethodGet, "/api/v1/policy-settings/attendance/versions", am, nil), 200)
	if len(h.Data) != 2 || h.Data[0].Version != 2 || h.Data[0].Values["grace_minutes"] != float64(10) || h.Data[1].Version != 1 ||
		h.Data[1].Values["grace_minutes"] != float64(15) || h.Data[1].EffectiveFrom != nil || h.Data[1].ChangedBy != nil {
		t.Fatalf("history: %+v", h.Data)
	}
	if _, ok := h.Data[0].Values["tenant_id"]; ok {
		t.Fatalf("a version holds the values only: %+v", h.Data[0].Values)
	}
	problem(t, e.Do(http.MethodGet, "/api/v1/policy-settings/payroll/versions", am, nil), 404, "")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/policy-settings/payroll/versions", ad, nil), 200, "an org admin sees every area's history")
}

// IMP-152: the lock covers every retrofitted store's write, translated once (ACB11 to 409
// setting_locked).
func TestPolicySettingsLockCoversTheStores(t *testing.T) {
	e := apitest.New(t)
	admin := e.User(apitest.TenantA, "pol152s@tenant-a.example", "Pia Admin")
	e.Grant(admin, "organization.settings.manage", "organization.settings.view", "leave.manage", "payroll.settings.manage", "exits.manage", "projects.master.manage", "projects.master.view")
	s := e.SignIn("pol152s@tenant-a.example")
	writes := []struct {
		area, method, path, get string
		body                    any
	}{
		{"organization", http.MethodPatch, "/api/v1/organization/settings", "/api/v1/organization/settings", map[string]any{"lockoutThreshold": 4}},
		{"leave", http.MethodPut, "/api/v1/leave/settings", "/api/v1/leave/settings", map[string]any{"weeklyOffDays": []int{6, 7}}},
		{"payroll", http.MethodPut, "/api/v1/payroll/settings", "/api/v1/payroll/settings", map[string]any{"payDay": 28, "payableDaysBasis": "calendar", "pfEnabled": false, "esiEnabled": false, "ptCode": nil, "lwfState": nil, "defaultRegime": "new"}},
		{"exits", http.MethodPut, "/api/v1/hr/exits/settings", "/api/v1/hr/exits/settings", map[string]any{"noticeDaysProbation": 30, "noticeDaysConfirmed": 60, "noticeRecoveryTypes": []string{"resignation"}}},
		{"helpdesk", http.MethodPut, "/api/v1/helpdesk/settings", "/api/v1/helpdesk/settings", map[string]any{"targets": map[string]int{"urgent": 4, "high": 8, "normal": 24, "low": 72}, "reopenDays": 7, "dueSoonPercent": 85}},
		{"projects", http.MethodPut, "/api/v1/project-settings", "/api/v1/project-settings", map[string]any{"weeklyHours": 40, "leaveDayHours": 8, "underUtilisationPercent": 60, "overUtilisationPercent": 110, "approvalWaitDays": 2}},
	}
	for _, w := range writes {
		apitest.JSON[policySetting](t, e.Do(http.MethodPost, "/api/v1/policy-settings/"+w.area+"/lock", s, map[string]any{"reason": "Year-end freeze"}), 200)
		g := e.Do(http.MethodGet, w.get, s, nil)
		apitest.Status(t, g, 200, w.area+" read")
		problem(t, e.Do(w.method, w.path, s, w.body, "If-Match", g.Header().Get("ETag")), 409, "setting_locked")
		apitest.JSON[policySetting](t, e.Do(http.MethodPost, "/api/v1/policy-settings/"+w.area+"/unlock", s, map[string]any{"reason": "Freeze over"}), 200)
		g = e.Do(http.MethodGet, w.get, s, nil)
		if r := e.Do(w.method, w.path, s, w.body, "If-Match", g.Header().Get("ETag")); r.Code != 200 {
			t.Fatalf("%s after unlocking: %d %s", w.area, r.Code, r.Body.String())
		}
	}
}
