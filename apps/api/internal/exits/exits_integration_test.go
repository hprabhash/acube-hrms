//go:build integration

package exits_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type ref struct{ ID, Name string }
type person struct{ ID, EmployeeCode, DisplayName string }
type item struct {
	Team, State string
	Note        *string
	CanChange   bool
}
type exit struct {
	ID, Status, SeparationType, SubmittedOn, RequestedLastWorkingDay, PolicyLastWorkingDay string
	FinalLastWorkingDay, ManagerLastWorkingDay, ApprovalRequestId                          *string
	Note, WaiverReason                                                                     *string
	NoticeDays, WaivedDays, ClearanceDone, ClearanceTotal                                  int
	ShortfallDays                                                                          *int
	RecoveryConsent, CanConfirm                                                            bool
	Employee                                                                               person
	Manager                                                                                *person
	Clearance                                                                              []item
	Interview                                                                              *struct {
		Notes  *string
		Rehire *string
	}
	Context *struct{ AssetsHeld, LoansOpen, ClaimsOpen int }
	Version string
}
type mine struct {
	Exit  *exit
	Terms struct {
		Tier, PolicyLastWorkingDay, Source string
		NoticeDays                         int
		ShortfallRecovered                 bool
	}
}
type overview struct {
	Today string
	Kpis  struct{ InProgress, LeavingThisMonth, Settling, ExitedLast12Months int }
	Data  []exit
	Board []struct {
		Status string
		Count  int
	}
}
type settings struct {
	NoticeDaysProbation, NoticeDaysConfirmed int
	NoticeRecoveryTypes                      []string
	IsDefault                                bool
	Source, Version                          string
}

const (
	hq    = "00000000-0000-7000-8000-0000000000a2"
	eng   = "00000000-0000-7000-8000-0000000000a3"
	desig = "00000000-0000-7000-8000-0000000000a4"
	asha  = "00000000-0000-7000-8000-0000000000a5"
	ravi  = "00000000-0000-7000-8000-0000000021b1"
	meena = "00000000-0000-7000-8000-0000000021b2"
)

func has(body, want string) bool { return strings.Contains(body, want) }

// IMP-124 (HR-010, HR-011, AUTH-013): Ravi resigns; his manager Asha accepts in the approvals
// inbox, proposing another last working day; HR confirms the terms with a waiver; IT, finance, the
// manager and HR clear their own items; HR records the interview, whose reading is audited; HR
// starts an employer-initiated exit; another company sees nothing. After his last working day
// Ravi's session ends and he no longer signs in, both audited.
func TestExits(t *testing.T) {
	e := apitest.New(t)
	days := e.Count(`SELECT (now() AT TIME ZONE timezone)::date - date '2000-01-01' FROM tenants WHERE id = $1`, apitest.TenantA)
	today := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, days)
	on := func(n int) string { return today.AddDate(0, 0, n).Format("2006-01-02") }

	raviUser := e.User(apitest.TenantA, "ravi@tenant-a.example", "Ravi Kumar")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status) VALUES
		($1, $3, $4, 'ATS-000300', 'Ravi', 'Kumar', '2025-01-06', 'active'),
		($2, $3, NULL, 'ATS-000301', 'Meena', 'Nair', '2024-03-01', 'active')`, ravi, meena, apitest.TenantA, raviUser)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id, reporting_manager_id) VALUES
		($1, $2, '2026-01-05', $4, $5, $6, NULL), ($1, $3, '2025-01-06', $4, $5, $6, $2), ($1, $7, '2024-03-01', $4, $5, $6, NULL)`,
		apitest.TenantA, asha, ravi, hq, eng, desig, meena)
	e.Grant(apitest.UserA1, "approvals.decide")
	hrUser := e.User(apitest.TenantA, "ex-hr@tenant-a.example", "Hema HR")
	e.Grant(hrUser, "exits.manage", "reports.view", "employees.directory.view")
	e.Grant(e.User(apitest.TenantA, "ex-it@tenant-a.example", "Ravi IT"), "exits.clear.it")
	e.Grant(e.User(apitest.TenantA, "ex-fin@tenant-a.example", "Pooja Payroll"), "exits.clear.finance")
	e.Grant(apitest.UserB1, "exits.manage")
	h := e.SignIn("ex-hr@tenant-a.example")
	it := e.SignIn("ex-it@tenant-a.example")
	fin := e.SignIn("ex-fin@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")
	r := e.SignIn("ravi@tenant-a.example")
	b := e.SignIn("bala@tenant-b.example")

	// Nothing yet; the notice Ravi owes, from the provisional defaults.
	m := apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/exit", r, nil), 200)
	if m.Exit != nil || m.Terms.Tier != "confirmed" || m.Terms.NoticeDays != 60 || m.Terms.PolicyLastWorkingDay != on(60) ||
		!m.Terms.ShortfallRecovered || !has(m.Terms.Source, "BR-EXT-001") {
		t.Fatalf("terms: %+v", m)
	}
	if w := e.Do(http.MethodGet, "/api/v1/hr/exits", h, nil); apitest.Status(t, w, 200, "empty") != "" && (!has(w.Body.String(), `"data":[]`) ||
		!has(w.Body.String(), `"inProgress":0`)) {
		t.Fatalf("empty: %s", w.Body)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/exits", r, nil), 403, "an employee does not see the exits")

	// Ravi resigns, with his manager's step.
	resign := func(lwd string) map[string]any {
		return map[string]any{"reason": "Career growth", "requestedLastWorkingDay": lwd, "note": "Thank you.", "recoveryConsent": true, "buyoutRequested": false}
	}
	if w := e.Do(http.MethodPost, "/api/v1/me/exit", r, resign(on(-1)), "Idempotency-Key", "ex-1"); !has(apitest.Status(t, w, 422, "past day"), "/requestedLastWorkingDay") {
		t.Fatalf("past day: %s", w.Body)
	}
	x := apitest.JSON[exit](t, e.Do(http.MethodPost, "/api/v1/me/exit", r, resign(on(30)), "Idempotency-Key", "ex-2"), 201)
	if x.Status != "submitted" || x.NoticeDays != 60 || x.PolicyLastWorkingDay != on(60) || x.ApprovalRequestId == nil || !x.RecoveryConsent ||
		x.Manager == nil || x.Manager.ID != asha || x.ClearanceTotal != 0 || x.Version != `"1"` {
		t.Fatalf("resigned: %+v", x)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/exit", r, resign(on(30)), "Idempotency-Key", "ex-3"), 409, "one open exit")
	path := "/api/v1/hr/exits/" + x.ID
	apitest.Status(t, e.Do(http.MethodGet, path, it, nil), 404, "IT sees an exit once confirmed")

	// Asha accepts in her inbox, proposing a later day; she cannot reject it.
	inbox := e.Do(http.MethodGet, "/api/v1/approvals/inbox", a, nil)
	if !has(apitest.Status(t, inbox, 200, "inbox"), `"requestType":"exit.resignation"`) {
		t.Fatalf("inbox: %s", inbox.Body)
	}
	var step string
	if err := e.D.Owner(t).QueryRow(context.Background(), `SELECT id::text FROM approval_steps WHERE approval_request_id = $1`, *x.ApprovalRequestId).Scan(&step); err != nil {
		t.Fatal(err)
	}
	decide := "/api/v1/approvals/requests/" + *x.ApprovalRequestId + "/steps/" + step + "/decision"
	if w := e.Do(http.MethodPost, decide, a, map[string]any{"decision": "reject", "comment": "No"}); !has(apitest.Status(t, w, 422, "reject"), "/decision") {
		t.Fatalf("reject: %s", w.Body)
	}
	if w := e.Do(http.MethodPost, decide, a, map[string]any{"decision": "approve", "lastWorkingDay": on(400)}); !has(apitest.Status(t, w, 422, "far day"), "/lastWorkingDay") {
		t.Fatalf("far day: %s", w.Body)
	}
	apitest.Status(t, e.Do(http.MethodPost, decide, a, map[string]any{"decision": "approve", "lastWorkingDay": on(45)}), 200, "accept")
	m = apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/exit", r, nil), 200)
	if m.Exit == nil || m.Exit.Status != "accepted" || m.Exit.ManagerLastWorkingDay == nil || *m.Exit.ManagerLastWorkingDay != on(45) {
		t.Fatalf("accepted: %+v", m.Exit)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'exit.accepted' AND entity_id = $1`, x.ID) != 1 {
		t.Fatal("the acceptance is audited")
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/exit/withdraw", r, nil), 409, "no withdrawing once accepted")

	// HR confirms: the version must be current; a waiver has its reason and is at most the shortfall.
	confirm := map[string]any{"separationType": "resignation", "finalLastWorkingDay": on(45), "waivedDays": 5, "waiverReason": nil}
	apitest.Status(t, e.Do(http.MethodPost, path+"/confirm", h, confirm, "If-Match", `"1"`), 412, "stale version")
	if w := e.Do(http.MethodPost, path+"/confirm", h, confirm, "If-Match", m.Exit.Version); !has(apitest.Status(t, w, 422, "no reason"), "/waiverReason") {
		t.Fatalf("no reason: %s", w.Body)
	}
	confirm["waivedDays"] = 16
	confirm["waiverReason"] = "Handover done"
	if w := e.Do(http.MethodPost, path+"/confirm", h, confirm, "If-Match", m.Exit.Version); !has(apitest.Status(t, w, 422, "too many"), "/waivedDays") {
		t.Fatalf("too many: %s", w.Body)
	}
	apitest.Status(t, e.Do(http.MethodPost, path+"/confirm", a, confirm, "If-Match", m.Exit.Version), 403, "the manager does not confirm")
	confirm["waivedDays"] = 5
	x = apitest.JSON[exit](t, e.Do(http.MethodPost, path+"/confirm", h, confirm, "If-Match", m.Exit.Version), 200)
	if x.Status != "confirmed" || x.FinalLastWorkingDay == nil || *x.FinalLastWorkingDay != on(45) || x.ShortfallDays == nil || *x.ShortfallDays != 15 ||
		x.WaivedDays != 5 || x.ClearanceTotal != 4 || x.ClearanceDone != 0 || !x.CanConfirm || x.Context == nil {
		t.Fatalf("confirmed: %+v", x)
	}
	if e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND status = 'on_notice' AND exit_date = $2::date`, ravi, on(45)) != 1 {
		t.Fatal("Ravi is on notice until his final last working day")
	}

	// Clearance: each team its own item.
	apitest.Status(t, e.Do(http.MethodPost, path+"/clearance/finance", it, map[string]any{"state": "cleared", "note": nil}), 403, "IT does not clear finance's item")
	apitest.Status(t, e.Do(http.MethodPost, path+"/clearance/it", r, map[string]any{"state": "cleared", "note": nil}), 403, "the leaver clears nothing")
	x = apitest.JSON[exit](t, e.Do(http.MethodPost, path+"/clearance/it", it, map[string]any{"state": "cleared", "note": nil}), 200)
	if x.Status != "clearing" || x.ClearanceDone != 1 || x.Interview != nil || x.Note != nil {
		t.Fatalf("IT cleared: %+v", x)
	}
	if w := e.Do(http.MethodPost, path+"/clearance/finance", fin, map[string]any{"state": "flagged", "note": " "}); !has(apitest.Status(t, w, 422, "flag"), "/note") {
		t.Fatalf("flag: %s", w.Body)
	}
	apitest.Status(t, e.Do(http.MethodPost, path+"/clearance/finance", fin, map[string]any{"state": "flagged", "note": "Advance open"}), 200, "finance flags")
	apitest.Status(t, e.Do(http.MethodPost, path+"/clearance/manager", a, map[string]any{"state": "cleared", "note": nil}), 200, "the manager clears")

	// The interview: HR only; reading it is audited.
	x = apitest.JSON[exit](t, e.Do(http.MethodPost, path+"/interview", h, map[string]any{"interviewOn": on(0), "notes": "Wants a larger role.", "rehire": "yes"}), 200)
	if x.Interview == nil || x.Interview.Notes == nil || *x.Interview.Notes != "Wants a larger role." {
		t.Fatalf("interview: %+v", x)
	}
	apitest.Status(t, e.Do(http.MethodPost, path+"/interview", a, map[string]any{"interviewOn": nil, "notes": "x", "rehire": nil}), 403, "not the manager")
	x = apitest.JSON[exit](t, e.Do(http.MethodGet, path, h, nil), 200)
	if x.Interview == nil || x.Note == nil || x.WaiverReason == nil {
		t.Fatalf("HR reads: %+v", x)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'exit.interview_viewed' AND entity_id = $1`, x.ID) != 1 {
		t.Fatal("reading the interview is audited")
	}
	for _, s := range []apitest.Session{it, a} {
		if y := apitest.JSON[exit](t, e.Do(http.MethodGet, path, s, nil), 200); y.Interview != nil || y.Note != nil || y.WaiverReason != nil {
			t.Fatalf("limited reader: %+v", y)
		}
	}
	// The manager (and a clearer) reads the employee, the type, the dates and the status, not why
	// Ravi leaves, his consent, a buyout request or the shortfall (Codex review of IMP-124); the
	// manager sees his own clearance item only.
	for who, s := range map[string]apitest.Session{"manager": a, "IT": it} {
		body := apitest.Status(t, e.Do(http.MethodGet, path, s, nil), 200, who+" reads")
		for _, f := range []string{`"reason":null`, `"recoveryConsent":null`, `"buyoutRequested":null`, `"shortfallDays":null`, `"waivedDays":null`, `"waiverReason":null`, `"note":null`} {
			if !has(body, f) {
				t.Fatalf("%s reads %s: %s", who, f, body)
			}
		}
		if has(body, "Career growth") {
			t.Fatalf("%s reads the reason: %s", who, body)
		}
	}
	if y := apitest.JSON[exit](t, e.Do(http.MethodGet, path, a, nil), 200); len(y.Clearance) != 1 || y.Clearance[0].Team != "manager" || y.Status != "clearing" ||
		y.FinalLastWorkingDay == nil || *y.FinalLastWorkingDay != on(45) {
		t.Fatalf("the manager's view: %+v", y)
	}
	if y := apitest.JSON[exit](t, e.Do(http.MethodGet, path, h, nil), 200); !has(apitest.Status(t, e.Do(http.MethodGet, path, h, nil), 200, "HR"), "Career growth") || y.WaivedDays != 5 || !y.RecoveryConsent {
		t.Fatalf("HR reads everything: %+v", y)
	}
	apitest.Status(t, e.Do(http.MethodGet, path, r, nil), 404, "the leaver reads his own at /me/exit")
	apitest.Status(t, e.Do(http.MethodGet, path, b, nil), 404, "another company sees nothing")
	if o := apitest.JSON[overview](t, e.Do(http.MethodGet, "/api/v1/hr/exits", b, nil), 200); len(o.Data) != 0 {
		t.Fatalf("another company's list: %+v", o)
	}

	// HR starts an exit for Meena; not for Ravi, who is already leaving.
	start := map[string]any{"employeeId": meena, "separationType": "end_of_contract", "reason": "Contract ends", "note": nil,
		"finalLastWorkingDay": on(20), "waivedDays": 0, "waiverReason": nil}
	y := apitest.JSON[exit](t, e.Do(http.MethodPost, "/api/v1/hr/exits", h, start, "Idempotency-Key", "ex-4"), 201)
	if y.Status != "confirmed" || y.ClearanceTotal != 4 || y.ShortfallDays == nil || *y.ShortfallDays != 0 || y.ApprovalRequestId != nil {
		t.Fatalf("started: %+v", y)
	}
	start["employeeId"] = ravi
	if w := e.Do(http.MethodPost, "/api/v1/hr/exits", h, start, "Idempotency-Key", "ex-5"); !has(apitest.Status(t, w, 422, "leaving"), "/employeeId") {
		t.Fatalf("leaving: %s", w.Body)
	}
	o := apitest.JSON[overview](t, e.Do(http.MethodGet, "/api/v1/hr/exits", h, nil), 200)
	if len(o.Data) != 2 || o.Kpis.InProgress != 2 || len(o.Board) != 6 {
		t.Fatalf("overview: %+v", o)
	}
	if o := apitest.JSON[overview](t, e.Do(http.MethodGet, "/api/v1/hr/exits", a, nil), 200); len(o.Data) != 1 {
		t.Fatalf("the manager sees his report's exit only: %+v", o)
	}

	// Cancelling (Codex review of IMP-124): HR reverses Meena's exit before her last working day;
	// she is a normal employee again, with no exit date, so the reports and payroll stop counting
	// her as a leaver; the clearance stays as history.
	type movement struct{ Leavers int }
	moves := "/api/v1/reports/movement?from=" + on(0) + "&to=" + on(60)
	if mv := apitest.JSON[movement](t, e.Do(http.MethodGet, moves, h, nil), 200); mv.Leavers != 2 {
		t.Fatalf("leavers before cancelling: %+v", mv)
	}
	cancel := "/api/v1/hr/exits/" + y.ID + "/cancel"
	apitest.Status(t, e.Do(http.MethodPost, cancel, it, map[string]any{"reason": "Contract extended"}, "If-Match", y.Version), 403, "IT does not cancel")
	apitest.Status(t, e.Do(http.MethodPost, cancel, a, map[string]any{"reason": "Contract extended"}, "If-Match", y.Version), 404, "nor a stranger to the case")
	if w := e.Do(http.MethodPost, cancel, h, map[string]any{"reason": " "}, "If-Match", y.Version); !has(apitest.Status(t, w, 422, "no reason"), "/reason") {
		t.Fatalf("no reason: %s", w.Body)
	}
	apitest.Status(t, e.Do(http.MethodPost, cancel, h, map[string]any{"reason": "Contract extended"}, "If-Match", `"9"`), 412, "stale version")
	c := apitest.JSON[exit](t, e.Do(http.MethodPost, cancel, h, map[string]any{"reason": "Contract extended"}, "If-Match", y.Version), 200)
	if c.Status != "cancelled" || c.ClearanceTotal != 4 || c.CanConfirm {
		t.Fatalf("cancelled: %+v", c)
	}
	if e.Count(`SELECT count(*) FROM employees WHERE id = $1 AND status = 'active' AND exit_date IS NULL`, meena) != 1 {
		t.Fatal("Meena is active again, with no exit date")
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'exit.cancelled' AND entity_id = $1`, y.ID) != 1 {
		t.Fatal("the cancellation is audited")
	}
	if mv := apitest.JSON[movement](t, e.Do(http.MethodGet, moves, h, nil), 200); mv.Leavers != 1 {
		t.Fatalf("leavers after cancelling: %+v", mv)
	}
	apitest.Status(t, e.Do(http.MethodPost, cancel, h, map[string]any{"reason": "Again"}, "If-Match", c.Version), 409, "a cancelled exit stays cancelled")
	if o := apitest.JSON[overview](t, e.Do(http.MethodGet, "/api/v1/hr/exits", h, nil), 200); len(o.Data) != 1 || o.Kpis.InProgress != 1 {
		t.Fatalf("a cancelled exit is off the board: %+v", o)
	}
	start["employeeId"] = meena
	y2 := apitest.JSON[exit](t, e.Do(http.MethodPost, "/api/v1/hr/exits", h, start, "Idempotency-Key", "ex-6"), 201)
	e.Exec(`UPDATE exit_cases SET status = 'settling' WHERE id = $1`, y2.ID)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/exits/"+y2.ID+"/cancel", h, map[string]any{"reason": "Too late"}, "If-Match", `"2"`), 409, "not once settling")

	// IMP-135: the resignation reaches HR of his branch and his manager (never another company);
	// the decision and the confirmation reach Ravi; Meena, with no account, hears nothing; no
	// title carries the reason.
	e.WantNotified("exit.resignation_submitted", "asha@tenant-a.example,ex-hr@tenant-a.example")
	e.WantNotified("exit.resignation_decided", "ravi@tenant-a.example")
	e.WantNotified("exit.confirmed", "ravi@tenant-a.example")
	e.WantNotified("exit.started", "")
	if e.Count(`SELECT count(*) FROM notifications WHERE title ILIKE '%career%' OR title ILIKE '%contract%'`) != 0 {
		t.Fatal("no reason in a title")
	}

	// The settings: the defaults with their source, then the company's.
	s := apitest.JSON[settings](t, e.Do(http.MethodGet, "/api/v1/hr/exits/settings", h, nil), 200)
	if !s.IsDefault || s.Version != `"0"` || s.NoticeDaysProbation != 30 || s.NoticeDaysConfirmed != 60 || len(s.NoticeRecoveryTypes) != 1 || !has(s.Source, "BR-EXT-001") {
		t.Fatalf("default settings: %+v", s)
	}
	in := map[string]any{"noticeDaysProbation": 15, "noticeDaysConfirmed": 60, "noticeRecoveryTypes": []string{"resignation", "resignation"}}
	if w := e.Do(http.MethodPut, "/api/v1/hr/exits/settings", h, in, "If-Match", `"0"`); !has(apitest.Status(t, w, 422, "repeat"), "/noticeRecoveryTypes") {
		t.Fatalf("repeat: %s", w.Body)
	}
	in["noticeRecoveryTypes"] = []string{"resignation"}
	if s = apitest.JSON[settings](t, e.Do(http.MethodPut, "/api/v1/hr/exits/settings", h, in, "If-Match", `"0"`), 200); s.IsDefault || s.Version != `"1"` || s.NoticeDaysProbation != 15 {
		t.Fatalf("saved: %+v", s)
	}

	// AUTH-013: once Ravi's last working day has ended, his session ends and he no longer signs in.
	e.Exec(`UPDATE exit_cases SET final_lwd = $2::date WHERE id = $1`, x.ID, on(-1))
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/exit", r, nil), 401, "his session has ended")
	if e.Count(`SELECT count(*) FROM sessions WHERE user_id = $1 AND revoked_at IS NULL`, raviUser) != 0 ||
		e.Count(`SELECT count(*) FROM audit_events WHERE action = 'auth.session_ended_exited' AND entity_id = $1`, raviUser) != 1 {
		t.Fatal("his sessions are revoked, once, audited")
	}
	w := e.Do(http.MethodPost, "/api/v1/auth/sign-in", apitest.Session{}, map[string]any{"identifier": "ravi@tenant-a.example", "password": apitest.Password})
	apitest.Status(t, w, 401, "no sign-in after the last working day")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'auth.sign_in_refused_exited' AND entity_id = $1`, raviUser) != 1 {
		t.Fatal("the refused sign-in is audited")
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/exits", a, nil), 200, "others carry on")
	x = apitest.JSON[exit](t, e.Do(http.MethodGet, path, h, nil), 200)
	apitest.Status(t, e.Do(http.MethodPost, path+"/cancel", h, map[string]any{"reason": "Changed his mind"}, "If-Match", x.Version), 409, "not once his last working day has passed")
}
