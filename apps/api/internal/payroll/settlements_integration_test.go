//go:build integration

package payroll_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// IMP-125 (HR-011): the full-and-final settlement run. Fictional people and amounts.

type settlementLine struct {
	Code, Kind, Value, Basis string
	Wage                     bool
}
type settlementDue struct {
	Settlement, Gratuity, Letters      string
	SettlementOverdue, GratuityOverdue bool
}
type settlementDetail struct {
	RunId, ExitId, Status, RunStatus                   string
	Gross, Deductions, Net, Receivable, ShortfallValue string
	FixedGross, EarnedLeaveDays                        string
	ShortfallDays                                      int
	MonthPaidByRun                                     *string
	YouComputed, LettersAvailable                      bool
	Problems                                           []string
	Lines                                              []settlementLine
	Due                                                settlementDue
}
type settlementList struct {
	Data []struct {
		RunId, Status, RunStatus string
		Net                      *string
	}
	ToSettle []struct {
		ExitId   string
		Employee runPeople
	}
}

const (
	leela     = "00000000-0000-7000-8000-0000000025a8"
	meera     = "00000000-0000-7000-8000-0000000025a9"
	ashaExit  = "00000000-0000-7000-8000-0000000025c5"
	leelaExit = "00000000-0000-7000-8000-0000000025c6"
	meeraExit = "00000000-0000-7000-8000-0000000025c7"
)

func lineOf(lines []settlementLine, code string) *settlementLine {
	for i := range lines {
		if lines[i].Code == code {
			return &lines[i]
		}
	}
	return nil
}

func TestSettlementRun(t *testing.T) {
	e, pay, chk, fin, _, _ := runSetup(t, "1200000.00")
	hr := e.SignIn("hr@tenant-a.example")
	hrUser := e.User(apitest.TenantA, "st-hr@tenant-a.example", "Hema HR")
	e.Grant(hrUser, "exits.manage")
	exHR := e.SignIn("st-hr@tenant-a.example")

	// Leela leaves on 20 October, after a full notice; Meera's LWD is still ahead; Asha leaves on
	// 20 November, 10 days short of her notice, and consented to the shortfall being set off.
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES
		($1, $3, 'ATS-000088', 'Leela', 'Menon', '2025-01-06', 'active'), ($2, $3, 'ATS-000089', 'Meera', 'Nair', '2025-02-03', 'active')`,
		leela, meera, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		SELECT $1, x, '2025-01-06', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4'
		FROM unnest($2::uuid[]) x`, apitest.TenantA, []string{leela, meera})
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Leela Menon', '\x00', '9876', 'HDFC0001234', true)`, apitest.TenantA, leela)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+leela+"/salaries", hr,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "600000.00", "structureId": runStructure(t, e, pay), "reason": "Annual revision"}), 201, "Leela's salary")
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $4, $5, 'resignation', 'Higher studies', '2026-10-01', '2026-11-20', 60, '2026-11-30', '2026-11-20', 10, 0, true, 'clearing', $7, $7, now(), $7),
		($2, $4, $6, 'resignation', 'Relocation', '2026-08-21', '2026-10-20', 60, '2026-10-20', '2026-10-20', 0, 0, false, 'confirmed', $7, $7, now(), $7),
		($3, $4, $8, 'resignation', 'Family', '2026-12-01', '2027-01-30', 60, '2027-01-30', '2027-01-30', 0, 0, false, 'confirmed', $7, $7, now(), $7)`,
		ashaExit, leelaExit, meeraExit, apitest.TenantA, asha, leela, hrUser, meera)

	// October: Asha is held (no bank account); the run pays Leela to her LWD and is approved.
	oct := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-10", "payDate": "2026-10-30"}), 201)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/runs/"+oct.ID+"/holds/"+asha, pay, map[string]any{"reason": "No bank account yet"}), 200, "hold Asha")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oct.ID+"/compute", pay, nil), 200, "compute October")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+oct.ID+"/approve", chk, nil), 200, "approve October")

	// November is computed with Asha in it, not approved.
	nov := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/compute", pay, nil), 200, "compute November")

	// Who may open one, and when.
	list := apitest.JSON[settlementList](t, e.Do(http.MethodGet, "/api/v1/payroll/settlements", fin, nil), 200)
	if len(list.Data) != 0 || len(list.ToSettle) != 2 {
		t.Fatalf("to settle: %+v", list)
	}
	body := map[string]any{"exitId": ashaExit, "payDate": "2026-12-16", "earnedLeaveDays": "10"}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", fin, body), 403, "finance opens none")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", exHR, body), 403, "HR opens none")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay, map[string]any{"exitId": meeraExit, "payDate": "2027-02-02"}), 409, "not_due")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay, map[string]any{"exitId": ashaExit, "payDate": "2026-10-31"}), 422, "range")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay, map[string]any{"exitId": ashaExit, "payDate": "2026-12-16", "noticePayInLieuDays": 5}), 422, "employer_only")

	// Asha: the settlement pays November to her LWD, as no approved run did.
	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay, body), 201)
	if st.Status != "settling" || st.RunStatus != "computed" || !st.YouComputed || st.MonthPaidByRun != nil || st.EarnedLeaveDays != "10" {
		t.Fatalf("opened: %+v", st)
	}
	for _, code := range []string{"BASIC", "HRA", "SPECIAL", "LEAVE_ENCASHMENT", "EPF", "NOTICE_SHORTFALL"} {
		if lineOf(st.Lines, code) == nil {
			t.Fatalf("no %s line: %+v", code, st.Lines)
		}
	}
	// 20 of 30 days of Basic 40,000; leave 1,00,000 ÷ 26 × 10; shortfall 1,00,000 ÷ 30 × 10.
	if l := lineOf(st.Lines, "BASIC"); l.Value != "26667.00" || !l.Wage {
		t.Fatalf("basic: %+v", l)
	}
	// IMP-154 (owner decision 2026-12-16, F2): the higher of fixed gross ÷ 26 (38,462) and the
	// previous month's daily average: October's approved run paid 1,00,000 over 22 working days.
	if l := lineOf(st.Lines, "LEAVE_ENCASHMENT"); l.Value != "45455.00" || l.Wage || !strings.Contains(l.Basis, "Previous month's earnings 100000.00") {
		t.Fatalf("leave encashment: %+v", l)
	}
	if st.ShortfallDays != 10 || st.ShortfallValue != "33333.00" {
		t.Fatalf("shortfall: %d %s", st.ShortfallDays, st.ShortfallValue)
	}
	set, rest := "0.00", "0.00"
	if l := lineOf(st.Lines, "NOTICE_RECOVERY"); l != nil {
		set = l.Value
	}
	if l := lineOf(st.Lines, "RECEIVABLE_NOTICE"); l != nil {
		rest = l.Value
	}
	if money(t, set)+money(t, rest) != money(t, "33333.00") || money(t, st.Net) != money(t, st.Gross)-money(t, st.Deductions) {
		t.Fatalf("set off %s, receivable %s, totals %+v", set, rest, st)
	}
	if len(st.Problems) != 1 || st.Problems[0] != "no_bank" {
		t.Fatalf("problems: %v", st.Problems)
	}
	// Due: LWD Friday 20 Nov + 2 working days; gratuity and the letters on calendar days.
	if st.Due.Settlement != "2026-11-24" || st.Due.Gratuity != "2026-12-20" || st.Due.Letters != "2026-11-30" || !st.Due.SettlementOverdue || st.Due.GratuityOverdue {
		t.Fatalf("due: %+v", st.Due)
	}
	if e.Count(`SELECT count(*) FROM exit_cases c JOIN employees x ON x.id = c.employee_id WHERE c.id = $1 AND c.status = 'settling' AND x.status = 'exited'`, ashaExit) != 1 {
		t.Fatal("Asha's exit is settling and she has left")
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay, body), 409, "settlement_exists")

	// The November run still pays Asha: not approved until computed again without her.
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/approve", chk, nil), 409, "settled_leaver")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/compute", pay, nil), 200, "compute November again")
	if n := e.Count(`SELECT count(*) FROM payroll_run_lines WHERE run_id = $1 AND employee_id = $2`, nov.ID, asha); n != 0 {
		t.Fatalf("November still pays Asha: %d", n)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/approve", chk, nil), 200, "approve November")

	// Approval: no bank account, then not by its maker; the checker approves once it is recorded.
	base := "/api/v1/payroll/settlements/" + st.RunId
	problem(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 409, "run_problems")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, asha)
	problem(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 409, "inputs_changed")
	st = apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, base+"/compute", pay, map[string]any{}), 200)
	if len(st.Problems) != 0 || st.EarnedLeaveDays != "10" {
		t.Fatalf("computed again: %+v", st)
	}
	problem(t, e.Do(http.MethodPost, base+"/approve", pay, nil), 403, "maker_checker")
	problem(t, e.Do(http.MethodGet, base+"/statement", pay, nil), 409, "not_approved")
	st = apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200)
	if st.Status != "settled" || st.RunStatus != "approved" {
		t.Fatalf("approved: %+v", st)
	}
	problem(t, e.Do(http.MethodPost, base+"/compute", pay, map[string]any{}), 409, "run_locked")

	// The statement and the letters; HR reads the settlement.
	w := e.Do(http.MethodGet, base+"/statement", fin, nil)
	if w.Code != 200 || w.Header().Get("Content-Type") != "application/pdf" || !strings.HasPrefix(w.Body.String(), "%PDF-") ||
		!strings.Contains(w.Header().Get("Content-Disposition"), "Settlement_ATS-000001.pdf") {
		t.Fatalf("statement: %d %v", w.Code, w.Header())
	}
	if text := apitest.PDFText(w.Body.Bytes()); !strings.Contains(text, "(Employer details) Tj") || !strings.Contains(text, "(Registered name) Tj") {
		t.Fatal("KL-150: the statement carries no employer details")
	}
	hs := apitest.JSON[settlementDetail](t, e.Do(http.MethodGet, "/api/v1/hr/exits/"+ashaExit+"/settlement", exHR, nil), 200)
	if hs.RunId != st.RunId || hs.Net != st.Net || hs.Status != "settled" || !hs.LettersAvailable {
		t.Fatalf("HR's view: %+v", hs)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/exits/"+ashaExit+"/settlement", fin, nil), 403, "finance reads no exit")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/exits/"+leelaExit+"/settlement", exHR, nil), 404, "no settlement yet")
	for _, letter := range []string{"service_certificate", "relieving_letter"} {
		w = e.Do(http.MethodGet, "/api/v1/hr/exits/"+ashaExit+"/letters/"+letter, exHR, nil)
		if w.Code != 200 || w.Header().Get("Content-Type") != "application/pdf" || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s: %d %v", letter, w.Code, w.Header())
		}
	}
	problem(t, e.Do(http.MethodGet, "/api/v1/hr/exits/"+meeraExit+"/letters/relieving_letter", exHR, nil), 409, "not_due")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/exits/"+ashaExit+"/letters/relieving_letter", fin, nil), 403, "letters are HR's")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/exits/"+ashaExit+"/settlement/statement", exHR, nil), 200, "HR hands over the statement")

	// Paid: the exit is closed.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+st.RunId+"/disburse", pay, nil), 200, "paid")
	if e.Count(`SELECT count(*) FROM exit_cases WHERE id = $1 AND status = 'closed'`, ashaExit) != 1 {
		t.Fatal("the exit is closed once paid")
	}

	// Leela: the October run already paid her final month, so the settlement pays only the rest.
	lt := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": leelaExit, "payDate": "2026-12-16", "earnedLeaveDays": "5"}), 201)
	if lt.MonthPaidByRun == nil || *lt.MonthPaidByRun != oct.ID || lineOf(lt.Lines, "BASIC") != nil || lineOf(lt.Lines, "FINAL_MONTH_PAID") == nil ||
		lineOf(lt.Lines, "LEAVE_ENCASHMENT") == nil || lineOf(lt.Lines, "EPF") != nil {
		t.Fatalf("Leela: %+v", lt)
	}
	// 50,000 ÷ 26 × 5.
	if l := lineOf(lt.Lines, "LEAVE_ENCASHMENT"); l.Value != "9615.00" {
		t.Fatalf("Leela's leave encashment: %+v", l)
	}

	list = apitest.JSON[settlementList](t, e.Do(http.MethodGet, "/api/v1/payroll/settlements", fin, nil), 200)
	if len(list.Data) != 2 || len(list.ToSettle) != 0 {
		t.Fatalf("settlements: %+v", list)
	}
	for action, want := range map[string]int{"settlement.computed": 3, "exit.settling": 2, "exit.settled": 1, "exit.closed": 1,
		"settlement.statement_downloaded": 2, "exit.letter_downloaded": 2, "settlement.viewed": 1} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); n != want {
			t.Errorf("%s audited %d times, want %d", action, n, want)
		}
	}
}

// Codex review (IMP-125, High): the monthly run that paid the final month is unlocked and paid
// again after the settlement was computed. The settlement is not approved on the old netting.
func TestSettlementAfterTheMonthIsUnlocked(t *testing.T) {
	e, pay, chk, _, _, _ := runSetup(t, "1200000.00")
	hr := e.SignIn("hr@tenant-a.example")
	hrUser := e.User(apitest.TenantA, "st-hr@tenant-a.example", "Hema HR")
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES ($1, $2, 'ATS-000088', 'Leela', 'Menon', '2025-01-06', 'active')`,
		leela, apitest.TenantA)
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Leela Menon', '\x00', '9876', 'HDFC0001234', true), ($1, $3, 'Asha A', '\x00', '1111', 'HDFC0001234', true)`, apitest.TenantA, leela, asha)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees/"+leela+"/salaries", hr,
		map[string]any{"effectiveFrom": "2026-04-01", "annualCtc": "600000.00", "structureId": runStructure(t, e, pay), "reason": "Annual revision"}), 201, "Leela's salary")
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Relocation', '2026-08-21', '2026-10-20', 60, '2026-10-20', '2026-10-20', 0, 0, false, 'confirmed', $4, $4, now(), $4)`,
		leelaExit, apitest.TenantA, leela, hrUser)
	oct := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-10", "payDate": "2026-10-30"}), 201)
	base := "/api/v1/payroll/runs/" + oct.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute October")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approve October")
	st := apitest.JSON[settlementDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay,
		map[string]any{"exitId": leelaExit, "payDate": "2026-12-16", "earnedLeaveDays": "5"}), 201)
	if st.MonthPaidByRun == nil || *st.MonthPaidByRun != oct.ID {
		t.Fatalf("month paid: %+v", st)
	}
	// October is unlocked, computed and approved again: the settlement is refused until computed again.
	apitest.Status(t, e.Do(http.MethodPost, base+"/unlock", pay, map[string]any{"reason": "A correction to October"}), 200, "ask to unlock")
	apitest.Status(t, e.Do(http.MethodPost, base+"/unlock/approve", chk, nil), 200, "unlock")
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute October again")
	apitest.Status(t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200, "approve October again")
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/approve", chk, nil), 409, "earlier_run_unlocked")

	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/compute", pay, map[string]any{}), 200, "compute again")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/settlements/"+st.RunId+"/approve", chk, nil), 200, "then approved")
}

// runStructure is the standard structure's ID, as runSetup made it.
func runStructure(t *testing.T, e *apitest.Env, pay apitest.Session) string {
	t.Helper()
	l := apitest.JSON[list[structure]](t, e.Do(http.MethodGet, "/api/v1/payroll/salary-structures", pay, nil), 200)
	if len(l.Data) == 0 {
		t.Fatal("no structure")
	}
	return l.Data[0].ID
}
