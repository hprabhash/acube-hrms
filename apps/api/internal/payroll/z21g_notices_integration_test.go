//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type proofQueue struct {
	Outstanding  int
	LastReminder *struct {
		At         string
		Recipients int
		By         struct{ ID, Name string }
	}
}

// Z-21g (KL-112, KL-108; D-10): the employee is told when payroll asks for more or rejects a proof;
// payroll reminds the people whose proofs are outstanding, at most once a day; "Push to payroll"
// computes again the year's computed runs that the declarations made stale.
func TestTaxProofNoticesRemindersAndPush(t *testing.T) {
	e, pay, _, fin, a, _ := runSetup(t, "1200000.00") // Asha: Basic ₹40,000, HRA ₹20,000, Special ₹40,000 a month
	hr := e.SignIn("hr@tenant-a.example")
	e.Exec(`INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5, pan_status)
		VALUES ($1, $2, decode(repeat('00', 16), 'hex'), '1234A', 'operative')`, apitest.TenantA, asha)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", a, ashaOld()), 200, "save")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "submit")
	const remind = "/api/v1/payroll/tax-proof-reminders?taxYear=2026"
	const queue = "/api/v1/payroll/tax-proofs?taxYear=2026"

	// No proofs-due date yet: nothing to remind of.
	problem(t, e.Do(http.MethodPost, remind, hr, nil), 409, "no_deadline")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/tax-declaration-windows/2026", pay,
		map[string]any{"opensOn": "2026-04-01", "closesOn": "2026-10-15", "proofsDue": "2026-10-31"}), 200, "window")
	q := apitest.JSON[proofQueue](t, e.Do(http.MethodGet, queue, hr, nil), 200)
	if q.Outstanding != 1 || q.LastReminder != nil {
		t.Fatalf("before reminding: %+v", q)
	}
	apitest.Status(t, e.Do(http.MethodPost, remind, fin, nil), 403, "a run viewer reminds nobody")
	sent := apitest.JSON[struct{ Recipients int }](t, e.Do(http.MethodPost, remind, hr, nil), 200)
	if sent.Recipients != 1 {
		t.Fatalf("sent: %+v", sent)
	}
	e.WantNotified("tax.proof_reminder", "asha@tenant-a.example")
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'tax.proof_reminder' AND title = 'Submit your tax proofs by 31 Oct 2026'`) != 1 {
		t.Fatal("the reminder names the due date")
	}
	problem(t, e.Do(http.MethodPost, remind, hr, nil), 409, "reminded_today")
	q = apitest.JSON[proofQueue](t, e.Do(http.MethodGet, queue, hr, nil), 200)
	if q.LastReminder == nil || q.LastReminder.Recipients != 1 || q.LastReminder.By.Name != "HR person" {
		t.Fatalf("the last reminder: %+v", q.LastReminder)
	}

	// Asking for more and rejecting tell the employee.
	file := func(name string) string {
		return e.UploadFor(a, "tax_proof", name, "application/pdf", apitest.SamplePDF(name+" (sample)"))
	}
	ppf := apitest.JSON[taxProof](t, submitProof(e, a, "c80:ppf", "100000.00", file("PPF.pdf")), 201)
	rent := apitest.JSON[taxProof](t, submitProof(e, a, "hra", "300000.00", file("Rent.pdf")), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+ppf.ID+"/ask", hr, map[string]any{"reason": "The April page is missing"}), 200, "ask")
	e.WantNotified("tax.proof_needs_info", "asha@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+rent.ID+"/reject", hr, map[string]any{"reason": "The receipts are not signed"}), 200, "reject")
	e.WantNotified("tax.proof_rejected", "asha@tenant-a.example")
	if e.Count(`SELECT count(*) FROM notifications WHERE notification_type LIKE 'tax.proof%' AND (title ILIKE '%April%' OR title ILIKE '%signed%')`) != 0 {
		t.Fatal("a notice never carries the reason")
	}
	if q = apitest.JSON[proofQueue](t, e.Do(http.MethodGet, queue, hr, nil), 200); q.Outstanding != 1 {
		t.Fatalf("a proof sent back is outstanding: %+v", q)
	}

	// Push to payroll: the computed November run uses the verified PPF once pushed.
	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")
	before := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", pay, nil), 200).Data, "ATS-000001").Tds
	apitest.Status(t, submitProof(e, a, "c80:ppf", "100000.00", file("PPF again.pdf")), 201, "again")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+ppf.ID+"/verify", hr, map[string]any{}), 200, "verify")
	const push = "/api/v1/payroll/tax-proof-push?taxYear=2026"
	apitest.Status(t, e.Do(http.MethodPost, push, hr, nil), 403, "pushing computes runs")
	pushed := apitest.JSON[struct {
		Runs   []struct{ ID, Period string }
		People int
	}](t, e.Do(http.MethodPost, push, pay, nil), 200)
	if len(pushed.Runs) != 1 || pushed.Runs[0].ID != run.ID || pushed.Runs[0].Period != "2026-11" || pushed.People != 1 {
		t.Fatalf("pushed: %+v", pushed)
	}
	d := apitest.JSON[runDetail](t, e.Do(http.MethodGet, base, pay, nil), 200)
	if len(d.InputsChanged) != 0 || d.Status != "computed" {
		t.Fatalf("the run after the push: %+v", d)
	}
	if after := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", pay, nil), 200).Data, "ATS-000001").Tds; after == before {
		t.Fatalf("TDS still %s after the verified PPF", after)
	}
	if again := apitest.JSON[struct{ Runs []struct{ ID string } }](t, e.Do(http.MethodPost, push, pay, nil), 200); len(again.Runs) != 0 {
		t.Fatalf("nothing left to push: %+v", again)
	}
}
