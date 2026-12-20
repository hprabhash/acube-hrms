//go:build integration

package payroll_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

type taxProof struct {
	ID, Section, Declared, Claimed, Status string
	Employee                               runPeople
	Verified, Reason, Item                 *string
	Round, Version                         int
	Files                                  []struct{ ID, Purpose string }
}

type taxProofDetail struct {
	taxProof
	EligibleLimit *string
	History       []struct{ Action, Status string }
	EarlierFiles  []struct{ ID string }
}

type myTaxProofs struct {
	TaxYear        int
	Regime         *string
	ProofsDue      *string
	DeadlinePassed bool
	YearClosed     bool
	Items          []struct {
		Section, Declared string
		Proof             *taxProof
	}
}

type taxProofQueue struct {
	Counts struct{ Submitted, NeedsInfo, Verified, Rejected, ToReview, Done, All int }
	Data   []struct {
		ID, Section, Status string
		Files               int
	}
}

const myProofs = "/api/v1/me/tax-proofs?taxYear=2026"

// proofKeys numbers each submission: every submit is its own action with its own Idempotency-Key, as
// a screen sends (IMP-123 stores keys, so reusing one for another body is refused).
var proofKeys atomic.Int64

// submitProof submits a tax proof as the session; "c80:ppf" names an item (Z-21f).
func submitProof(e *apitest.Env, s apitest.Session, section, claimed string, files ...string) *httptest.ResponseRecorder {
	body := map[string]any{"section": section, "claimed": claimed, "fileIds": files}
	if sec, item, ok := strings.Cut(section, ":"); ok {
		body["section"], body["item"] = sec, item
	}
	return e.Do(http.MethodPost, myProofs, s, body, "Idempotency-Key", fmt.Sprintf("proof-%s-%s-%d", section, claimed, proofKeys.Add(1)))
}

// TAX-002, IMP-137: an employee proves each declared section with files; payroll verifies (at most
// the lower of the proof and the declared amount), asks for information or rejects with a reason,
// never their own; the files are read by the employee and payroll only.
func TestTaxProofs(t *testing.T) {
	e, pay, chk, fin, a, _ := runSetup(t, "1200000.00")
	hr := e.SignIn("hr@tenant-a.example")

	// Before any declaration, nothing is declared.
	m := apitest.JSON[myTaxProofs](t, e.Do(http.MethodGet, myProofs, a, nil), 200)
	// Z-21f: the earlier employer's tax (Form No. 122) is listed last.
	if m.TaxYear != 2026 || m.Regime != nil || len(m.Items) != 11 || m.Items[3].Section != "d80d_self" || m.Items[9].Section != "nps" || m.Items[10].Section != "previous" || m.Items[0].Section != "c80" || m.Items[0].Declared != "0.00" || m.Items[0].Proof != nil {
		t.Fatalf("before declaring: %+v", m)
	}
	problem(t, e.Do(http.MethodGet, myProofs, chk, nil), 409, "no_employee_record")

	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", a, ashaOld()), 200, "save")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "submit")
	m = apitest.JSON[myTaxProofs](t, e.Do(http.MethodGet, myProofs, a, nil), 200)
	if *m.Regime != "old" || m.Items[0].Declared != "100000.00" || m.Items[1].Section != "hra" || m.Items[1].Declared != "300000.00" || m.Items[2].Declared != "0.00" {
		t.Fatalf("declared: %+v", m)
	}

	// Uploads: tax_proof files by an employee only; the purpose and the uploader are checked.
	f1 := e.UploadFor(a, "tax_proof", "PPF passbook.pdf", "application/pdf", apitest.SamplePDF("PPF passbook (sample)"))
	f2 := e.UploadFor(a, "tax_proof", "Rent receipts.png", "image/png", apitest.SamplePNG())
	f3 := e.UploadFor(a, "tax_proof", "ELSS statement.pdf", "application/pdf", apitest.SamplePDF("ELSS statement (sample)"))
	doc := e.Upload(a, "PAN card.pdf", "application/pdf", apitest.SamplePDF("PAN card (sample)"))
	theirs := e.UploadFor(pay, "tax_proof", "Mine.pdf", "application/pdf", apitest.SamplePDF("Payroll's own (sample)"))
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/files/uploads", fin, map[string]any{"purpose": "tax_proof", "originalName": "x.pdf",
		"contentType": "application/pdf", "sizeBytes": 10, "checksumSha256": apitest.Checksum([]byte("0123456789"))}), 403, "no employee record, no proof upload")

	problem(t, submitProof(e, a, "home_loan", "1000.00", f1), 409, "not_declared")
	problem(t, submitProof(e, a, "c80:ppf", "0.00", f1), 422, "/claimed")
	problem(t, submitProof(e, a, "c80:ppf", "100000.00", doc), 422, "/fileIds")
	problem(t, submitProof(e, a, "c80:ppf", "100000.00", theirs), 422, "/fileIds")
	apitest.Status(t, submitProof(e, a, "c80:ppf", "100000.00"), 422, "at least one file")

	p := apitest.JSON[taxProof](t, submitProof(e, a, "c80:ppf", "100000.00", f1), 201)
	if p.Status != "submitted" || p.Round != 1 || p.Declared != "100000.00" || p.Claimed != "100000.00" || p.Verified != nil || len(p.Files) != 1 || p.Files[0].ID != f1 {
		t.Fatalf("submitted: %+v", p)
	}
	problem(t, submitProof(e, a, "hra", "280000.00", f1), 422, "/fileIds") // a file belongs to one proof
	h := apitest.JSON[taxProof](t, submitProof(e, a, "hra", "280000.00", f2), 201)

	// The files: the employee and payroll download them; nobody else.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+f1+"/download-link", a, nil), 200, "Asha's own proof")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+f1+"/download-link", pay, nil), 200, "payroll")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+f1+"/download-link", fin, nil), 404, "a run viewer")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+f3+"/download-link", a, nil), 404, "a proof file attached to nothing")

	// The queue.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs?taxYear=2026", fin, nil), 403, "a run viewer")
	e.Grant(e.User(apitest.TenantA, "runner@tenant-a.example", "Run Manager"), "payroll.runs.manage")
	runner := e.SignIn("runner@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs?taxYear=2026", runner, nil), 403, "a run manager reads amounts in runs only (Codex, IMP-137)")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs/"+p.ID, runner, nil), 403, "nor one proof")
	q := apitest.JSON[taxProofQueue](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs?taxYear=2026", pay, nil), 200)
	if q.Counts.Submitted != 2 || q.Counts.ToReview != 2 || q.Counts.All != 2 || len(q.Data) != 2 || q.Data[0].Files != 1 {
		t.Fatalf("queue: %+v", q)
	}
	if q := apitest.JSON[taxProofQueue](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs?taxYear=2026&section=hra", pay, nil), 200); len(q.Data) != 1 || q.Data[0].ID != h.ID || q.Counts.All != 2 {
		t.Fatalf("by section: %+v", q)
	}
	if q := apitest.JSON[taxProofQueue](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs?taxYear=2026&status=verified", pay, nil), 200); len(q.Data) != 0 {
		t.Fatalf("by status: %+v", q)
	}
	e.Grant(e.User(apitest.TenantB, "payroll@tenant-b.example", "Payroll B"), "payroll.salary.manage")
	other := e.SignIn("payroll@tenant-b.example")
	if q := apitest.JSON[taxProofQueue](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs?taxYear=2026", other, nil), 200); q.Counts.All != 0 || len(q.Data) != 0 {
		t.Fatalf("another company sees: %+v", q)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs/"+p.ID, other, nil), 404, "another company's proof")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+p.ID+"/verify", other, nil), 404, "nor verify it")
	d := apitest.JSON[taxProofDetail](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs/"+p.ID, pay, nil), 200)
	if d.Section != "c80" || len(d.Files) != 1 || len(d.History) != 1 || d.History[0].Action != "submitted" || d.EligibleLimit == nil || *d.EligibleLimit != "150000.00" {
		t.Fatalf("detail: %+v", d)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs/00000000-0000-7000-8000-00000000ffff", pay, nil), 404, "no such proof")

	// Decisions.
	base := "/api/v1/payroll/tax-proofs/" + p.ID
	problem(t, e.Do(http.MethodPost, base+"/ask", hr, map[string]any{"reason": "  "}), 422, "/reason")
	apitest.Status(t, e.Do(http.MethodPost, base+"/ask", fin, map[string]any{"reason": "More please"}), 403, "a run viewer decides nothing")
	apitest.Status(t, e.Do(http.MethodPost, base+"/ask", a, map[string]any{"reason": "More please"}), 403, "nor the employee")
	p = apitest.JSON[taxProof](t, e.Do(http.MethodPost, base+"/ask", hr, map[string]any{"reason": "Upload the ELSS statement too"}), 200)
	if p.Status != "needs_info" || p.Reason == nil || *p.Reason != "Upload the ELSS statement too" {
		t.Fatalf("asked: %+v", p)
	}
	problem(t, e.Do(http.MethodPost, base+"/ask", hr, map[string]any{"reason": "Again"}), 409, "state")
	m = apitest.JSON[myTaxProofs](t, e.Do(http.MethodGet, myProofs, a, nil), 200)
	if m.Items[0].Proof == nil || m.Items[0].Proof.Status != "needs_info" || *m.Items[0].Proof.Reason != "Upload the ELSS statement too" {
		t.Fatalf("Asha sees the request: %+v", m.Items[0])
	}

	p = apitest.JSON[taxProof](t, submitProof(e, a, "c80:ppf", "90000.00", f3), 201)
	if p.Status != "submitted" || p.Round != 2 || p.Reason != nil || len(p.Files) != 1 || p.Files[0].ID != f3 {
		t.Fatalf("submitted again: %+v", p)
	}
	problem(t, e.Do(http.MethodPost, base+"/verify", hr, map[string]any{"verified": "95000.00"}), 422, "/verified")
	problem(t, e.Do(http.MethodPost, base+"/verify", hr, map[string]any{"verified": "80000.00"}), 422, "/reason")
	p = apitest.JSON[taxProof](t, e.Do(http.MethodPost, base+"/verify", hr, map[string]any{"verified": "80000.00", "reason": "One receipt is for the next year"}), 200)
	if p.Status != "verified" || *p.Verified != "80000.00" {
		t.Fatalf("verified: %+v", p)
	}
	problem(t, submitProof(e, a, "c80:ppf", "90000.00", f1), 409, "verified")
	problem(t, e.Do(http.MethodPost, base+"/verify", hr, nil), 409, "state")
	p = apitest.JSON[taxProof](t, e.Do(http.MethodPost, base+"/undo", pay, nil), 200)
	if p.Status != "submitted" || p.Verified != nil {
		t.Fatalf("undone: %+v", p)
	}
	p = apitest.JSON[taxProof](t, e.Do(http.MethodPost, base+"/verify", pay, nil), 200)
	if *p.Verified != "90000.00" {
		t.Fatalf("verified at the lower of the proof and the declared amount: %+v", p)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+h.ID+"/reject", hr, map[string]any{"reason": "x"}), 422, "/reason")
	if r := apitest.JSON[taxProof](t, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+h.ID+"/reject", hr, map[string]any{"reason": "The rent agreement is missing"}), 200); r.Status != "rejected" || r.Verified != nil {
		t.Fatalf("rejected: %+v", r)
	}
	d = apitest.JSON[taxProofDetail](t, e.Do(http.MethodGet, base, pay, nil), 200)
	var actions []string
	for _, x := range d.History {
		actions = append(actions, x.Action)
	}
	if !reflect.DeepEqual(actions, []string{"submitted", "needs_info", "resubmitted", "verified", "undone", "verified"}) || len(d.EarlierFiles) != 1 || d.EarlierFiles[0].ID != f1 {
		t.Fatalf("history: %v, earlier files %+v", actions, d.EarlierFiles)
	}

	// Payroll's own proof: submitted as an employee, verified by someone else.
	own := zeroValues()
	own["regime"] = "old"
	own["section80C"].(map[string]any)["ppf"] = "50000.00"
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", pay, own), 200, "payroll's own declaration")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", pay, nil), 200, "submitted")
	mine := apitest.JSON[taxProof](t, submitProof(e, pay, "c80:ppf", "50000.00", theirs), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+mine.ID+"/verify", pay, nil), 403, "never one's own")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+mine.ID+"/verify", hr, nil), 200, "someone else verifies it")

	for action, n := range map[string]int{"tax_proof.submitted": 4, "tax_proof.verified": 3, "tax_proof.info_requested": 1,
		"tax_proof.rejected": 1, "tax_proof.undone": 1} {
		if got := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); got != n {
			t.Errorf("%s audited %d times, want %d", action, got, n)
		}
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'tax_proof.viewed'`) < 6 {
		t.Error("reads of the queue and the proofs are not audited")
	}
}

// IMP-137: TDS uses declared amounts until proofs are due; for a run whose month ends after the
// due date, only verified amounts count, and each proof decision makes a computed run stale.
func TestTaxProofsInTDS(t *testing.T) {
	e, pay, _, _, a, _ := runSetup(t, "1200000.00") // Asha: Basic ₹40,000, HRA ₹20,000, Special ₹40,000 a month
	hr := e.SignIn("hr@tenant-a.example")
	e.Exec(`INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5, pan_status)
		VALUES ($1, $2, decode(repeat('00', 16), 'hex'), '1234A', 'operative')`, apitest.TenantA, asha)
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", a, ashaOld()), 200, "save")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "submit")

	run := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	base := "/api/v1/payroll/runs/" + run.ID
	tds := func() (string, st.Paise) {
		t.Helper()
		apitest.Status(t, e.Do(http.MethodPost, base+"/compute", pay, nil), 200, "compute")
		l := findLine(t, apitest.JSON[list[runLine]](t, e.Do(http.MethodGet, base+"/lines", pay, nil), 200).Data, "ATS-000001")
		epf, err := payroll.ParseDecimal(l.Epf)
		if err != nil {
			t.Fatal(err)
		}
		return l.Tds, st.Paise(epf)
	}
	// November and four months to March: salary ₹5,00,000 plus ₹10,00,000 earlier, ₹1,00,000 tax
	// deducted there. IMP-191 (F1): less the year's professional tax under the old regime, November to
	// March at Karnataka's ₹200 a month and ₹300 in February: ₹1,100.
	// Z-21f (IMP-247): once proofs are due, the earlier employer's tax counts only as verified; earlier
	// is the tax deducted before November.
	want := func(c80 st.Paise, hraExempt st.Paise, earlier st.Paise) string {
		t.Helper()
		r, err := st.Defaults().AnnualTax(st.TaxInput{Regime: st.RegimeOld, GrossSalary: st.Rupees(1500000), TaxYearStart: time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC),
			ProfessionalTax: st.Rupees(1100),
			Deductions:      st.Deductions{Section80C: min(c80, st.Rupees(150000)), HRAExempt: hraExempt}})
		if err != nil {
			t.Fatal(err)
		}
		return st.MonthlyTDS(r.Total, earlier, 5).String()
	}
	changed := func(want []string) {
		t.Helper()
		if got := apitest.JSON[runDetail](t, e.Do(http.MethodGet, base, pay, nil), 200).InputsChanged; !reflect.DeepEqual(got, want) {
			t.Fatalf("inputs changed: %v, want %v", got, want)
		}
	}

	// No window: the declared amounts (80C ₹1,00,000 and the HRA exemption ₹1,00,000).
	got, epf := tds()
	if w := want(st.Rupees(100000)+5*epf, st.Rupees(100000), st.Rupees(100000)); got != w {
		t.Fatalf("declared: TDS %s, want %s", got, w)
	}
	// Proofs due before November ends: nothing is proved, so only Provident Fund counts.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/tax-declaration-windows/2026", pay,
		map[string]any{"opensOn": "2026-04-01", "closesOn": "2026-10-15", "proofsDue": "2026-10-31"}), 200, "window")
	changed([]string{"declarations"})
	unproved, _ := tds()
	if w := want(5*epf, 0, 0); unproved != w {
		t.Fatalf("unproved: TDS %s, want %s", unproved, w)
	}
	m := apitest.JSON[myTaxProofs](t, e.Do(http.MethodGet, myProofs, a, nil), 200)
	if !m.DeadlinePassed || m.ProofsDue == nil || *m.ProofsDue != "2026-10-31" {
		t.Fatalf("deadline: %+v", m)
	}
	// A late proof may still be submitted; under review it counts for nothing.
	f := e.UploadFor(a, "tax_proof", "PPF passbook.pdf", "application/pdf", apitest.SamplePDF("PPF passbook (sample)"))
	p := apitest.JSON[taxProof](t, submitProof(e, a, "c80:ppf", "100000.00", f), 201)
	changed([]string{"declarations"})
	if got, _ := tds(); got != unproved {
		t.Fatalf("under review: TDS %s, want %s", got, unproved)
	}
	// Verified at ₹80,000: that counts from the next computation.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+p.ID+"/verify", hr,
		map[string]any{"verified": "80000.00", "reason": "The passbook shows ₹80,000 this year"}), 200, "verify")
	changed([]string{"declarations"})
	if got, _ := tds(); got != want(st.Rupees(80000)+5*epf, 0, 0) {
		t.Fatalf("verified: TDS %s, want %s", got, want(st.Rupees(80000)+5*epf, 0, 0))
	}
	changed([]string{})
}

// Codex (IMP-137, Medium): first submissions of one section at the same moment give one proof,
// never a server error; each is either taken (as a new round) or refused.
func TestTaxProofsConcurrentFirstSubmissions(t *testing.T) {
	e, _, _, _, a, _ := runSetup(t, "1200000.00")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", a, ashaOld()), 200, "save")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "submit")
	const n = 4
	files := make([]string, n)
	for i := range files {
		files[i] = e.UploadFor(a, "tax_proof", fmt.Sprintf("Receipt %d.pdf", i), "application/pdf", apitest.SamplePDF(fmt.Sprintf("Receipt %d (sample)", i)))
	}
	codes := make([]int, n)
	sessions := make([]apitest.Session, n) // one per device: a session's own requests run one at a time
	for i := range sessions {
		sessions[i] = e.SignIn("asha@tenant-a.example")
	}
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			codes[i] = e.Do(http.MethodPost, myProofs, sessions[i], map[string]any{"section": "c80", "item": "ppf", "claimed": "100000.00", "fileIds": []string{files[i]}},
				"Idempotency-Key", fmt.Sprintf("race-%d", i)).Code
		}()
	}
	close(start)
	wg.Wait()
	t.Logf("statuses %v", codes)
	for i, c := range codes {
		if c != 201 && c != 409 {
			t.Errorf("submission %d: status %d, want 201 or 409", i, c)
		}
	}
	if got := e.Count(`SELECT count(*) FROM tax_proofs WHERE employee_id = $1`, asha); got != 1 {
		t.Fatalf("%d proofs, want 1", got)
	}
}
