//go:build integration

package payroll_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
	st "github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

type itemProofs struct {
	Items []struct {
		Section, Declared string
		Item              *string
		Proof             *struct {
			ID, Status string
			Item       *string
		}
	}
}

// Z-21f (KL-112; D-10): one proof per declared 80C item (the design's card per item), and the
// previous employer's tax (Form No. 122) proved like a section. Once proofs are due, runs count the
// verified 80C items together within the cap, and credit the earlier employer's tax only as verified.
func TestTaxProofItems(t *testing.T) {
	e, pay, _, _, a, _ := runSetup(t, "1200000.00") // Asha: Basic ₹40,000, HRA ₹20,000, Special ₹40,000 a month
	hr := e.SignIn("hr@tenant-a.example")
	e.Exec(`INSERT INTO employee_tax_ids (tenant_id, employee_id, pan_ciphertext, pan_last5, pan_status)
		VALUES ($1, $2, decode(repeat('00', 16), 'hex'), '1234A', 'operative')`, apitest.TenantA, asha)
	v := ashaOld() // PPF ₹1,00,000; ₹10,00,000 and ₹1,00,000 tax from an earlier employer
	v["section80C"].(map[string]any)["elss"] = "30000.00"
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", a, v), 200, "save")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "submit")

	m := apitest.JSON[itemProofs](t, e.Do(http.MethodGet, myProofs, a, nil), 200)
	if len(m.Items) != 12 || m.Items[0].Section != "c80" || *m.Items[0].Item != "elss" || m.Items[0].Declared != "30000.00" ||
		*m.Items[1].Item != "ppf" || m.Items[1].Declared != "100000.00" || m.Items[2].Section != "hra" || m.Items[2].Item != nil ||
		m.Items[11].Section != "previous" || m.Items[11].Declared != "100000.00" {
		t.Fatalf("the list: %+v", m.Items)
	}
	file := func(name string) string {
		return e.UploadFor(a, "tax_proof", name, "application/pdf", apitest.SamplePDF(name+" (sample)"))
	}
	problem(t, submitProof(e, a, "c80", "1000.00", file("No item.pdf")), 422, "/item")
	problem(t, submitProof(e, a, "c80:all", "1000.00", file("All.pdf")), 422, "/item")
	problem(t, submitProof(e, a, "hra:ppf", "1000.00", file("Rent.pdf")), 422, "/item")
	problem(t, submitProof(e, a, "c80:nss", "1000.00", file("NSS.pdf")), 409, "not_declared")
	ppf := apitest.JSON[taxProof](t, submitProof(e, a, "c80:ppf", "100000.00", file("PPF.pdf")), 201)
	elss := apitest.JSON[taxProof](t, submitProof(e, a, "c80:elss", "30000.00", file("ELSS.pdf")), 201)
	prev := apitest.JSON[taxProof](t, submitProof(e, a, "previous", "100000.00", file("Form 130 from the earlier employer.pdf")), 201)
	if ppf.Declared != "100000.00" || elss.Declared != "30000.00" || prev.Declared != "100000.00" || ppf.ID == elss.ID {
		t.Fatalf("proofs: %+v %+v %+v", ppf, elss, prev)
	}
	q := apitest.JSON[struct {
		Data []struct {
			ID, Section string
			Item        *string
		}
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs?taxYear=2026&section=c80", pay, nil), 200)
	if len(q.Data) != 2 || *q.Data[0].Item != "ppf" || *q.Data[1].Item != "elss" {
		t.Fatalf("the queue: %+v", q.Data)
	}

	// Proofs due before November ends: the verified items count together; the earlier employer's tax
	// only once verified.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/tax-declaration-windows/2026", pay,
		map[string]any{"opensOn": "2026-04-01", "closesOn": "2026-10-15", "proofsDue": "2026-10-31"}), 200, "window")
	for _, x := range []struct{ id, amount string }{{ppf.ID, "100000.00"}, {elss.ID, "30000.00"}} {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+x.id+"/verify", hr, map[string]any{"verified": x.amount}), 200, "verify")
	}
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
	// As TestTaxProofsInTDS: November and four months to March, ₹15,00,000 with the earlier salary,
	// professional tax ₹1,100, no HRA exemption (rent unproved).
	want := func(c80, earlier st.Paise) string {
		t.Helper()
		r, err := st.Defaults().AnnualTax(st.TaxInput{Regime: st.RegimeOld, GrossSalary: st.Rupees(1500000), TaxYearStart: time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC),
			ProfessionalTax: st.Rupees(1100), Deductions: st.Deductions{Section80C: min(c80, st.Rupees(150000))}})
		if err != nil {
			t.Fatal(err)
		}
		return st.MonthlyTDS(r.Total, earlier, 5).String()
	}
	got, epf := tds()
	if w := want(st.Rupees(130000)+5*epf, 0); got != w {
		t.Fatalf("the earlier employer's tax unproved: TDS %s, want %s", got, w)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+prev.ID+"/verify", hr, map[string]any{"verified": "100000.00"}), 200, "verify")
	if got, _ := tds(); got != want(st.Rupees(130000)+5*epf, st.Rupees(100000)) {
		t.Fatalf("verified: TDS %s, want %s", got, want(st.Rupees(130000)+5*epf, st.Rupees(100000)))
	}
}

// Z-21f: a proof of the 80C items as one, made before 00128 (item all), can still be submitted again
// when payroll asks for more; a new one is refused.
func TestTaxProofItemsLegacyAll(t *testing.T) {
	e, _, _, _, a, _ := runSetup(t, "1200000.00")
	hr := e.SignIn("hr@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/me/tax-declaration?taxYear=2026", a, ashaOld()), 200, "save")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "submit")
	file := func(name string) string {
		return e.UploadFor(a, "tax_proof", name, "application/pdf", apitest.SamplePDF(name+" (sample)"))
	}
	p := apitest.JSON[taxProof](t, submitProof(e, a, "c80:ppf", "100000.00", file("Statement.pdf")), 201)
	// As 00128 left a proof made before it (the owner's update, with the triggers off).
	e.Exec(`ALTER TABLE tax_proofs DISABLE TRIGGER USER; UPDATE tax_proofs SET item = 'all' WHERE id = '` + p.ID + `'; ALTER TABLE tax_proofs ENABLE TRIGGER USER`)
	m := apitest.JSON[itemProofs](t, e.Do(http.MethodGet, myProofs, a, nil), 200)
	if *m.Items[0].Item != "ppf" || m.Items[0].Proof != nil || *m.Items[1].Item != "all" || m.Items[1].Declared != "100000.00" || m.Items[1].Proof == nil {
		t.Fatalf("the list: %+v", m.Items)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+p.ID+"/ask", hr, map[string]any{"reason": "The passbook page is missing"}), 200, "ask")
	again := apitest.JSON[taxProof](t, submitProof(e, a, "c80:all", "90000.00", file("Passbook.pdf")), 201)
	if again.ID != p.ID || again.Round != 2 || again.Item == nil || *again.Item != "all" {
		t.Fatalf("submitted again: %+v", again)
	}
}
