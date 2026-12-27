//go:build integration

package payroll_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type trackedFiling struct {
	Kind, Period, Name, PeriodLabel, Authority, DueDate string
	Deducted                                            *string
	Record                                              *struct {
		FiledOn, Reference, RecordedBy string
		BsrCode, Paid                  *string
	}
}

// Z-28e (KL-157, KL-156 F3; STATUTORY_RESEARCH_2026-12-21_FILING_DUE.md): the tax year's filings come
// from its approved runs with the filing_due dates; payroll records each filed (a TDS deposit's BSR code
// too); the records are the company's own, audited. Fictional data.
func TestTheFilingTracker(t *testing.T) {
	e, pay, chk, fin, a, _ := runSetup(t, "4800000.00") // TDS is charged on the months from October alone
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha A', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)
	e.Exec(`UPDATE payroll_settings SET pt_code = 'KA', lwf_state = 'KA' WHERE tenant_id = $1`, apitest.TenantA)
	for _, m := range [][2]string{{"2026-10", "2026-10-31"}, {"2026-11", "2026-11-30"}, {"2026-12", "2026-12-31"}} {
		r := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": m[0], "payDate": m[1]}), 201)
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+r.ID+"/compute", pay, nil), 200, m[0]+" computed")
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+r.ID+"/approve", chk, nil), 200, m[0]+" approved")
	}
	list := func() map[string]trackedFiling {
		t.Helper()
		l := apitest.JSON[struct {
			TaxYear     string
			Provisional bool
			Source      string
			Filings     []trackedFiling
		}](t, e.Do(http.MethodGet, "/api/v1/payroll/filings?taxYear=2026", pay, nil), 200)
		if l.TaxYear != "2026-27" || !l.Provisional || l.Source == "" {
			t.Fatalf("the list: %+v", l)
		}
		out := map[string]trackedFiling{}
		for _, f := range l.Filings {
			out[f.Kind+"/"+f.Period] = f
		}
		return out
	}
	got := list()
	for key, due := range map[string]string{
		"tds_deposit/2026-10": "2026-11-07", "pf/2026-10": "2026-11-15", "tds_deposit/2026-12": "2027-01-07", "pf/2026-12": "2027-01-15",
		"tds_statement/2026-27-Q3": "2027-01-31", "pt/2026-12": "2027-01-20", "lwf/2026-12": "2027-01-15",
	} {
		if f, ok := got[key]; !ok || f.DueDate != due {
			t.Errorf("%s due %s: %+v", key, due, f)
		}
	}
	sum := func(expr, from, to string) string {
		t.Helper()
		var out string
		if err := e.D.Owner(t).QueryRow(context.Background(), `SELECT sum(`+expr+`)::numeric(14,2)::text FROM payroll_run_lines l JOIN payroll_runs r ON r.id = l.run_id
			WHERE r.tenant_id = $1 AND r.period BETWEEN $2::date AND $3::date`, apitest.TenantA, from, to).Scan(&out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	for key, want := range map[string]string{
		"pt/2026-12":          sum("l.pt", "2026-10-01", "2026-12-01"),
		"lwf/2026-12":         sum("l.lwf_employee + l.lwf_employer", "2026-12-01", "2026-12-01"),
		"tds_deposit/2026-10": sum("l.tds", "2026-10-01", "2026-10-01"),
		"pf/2026-11":          sum("l.pf_employee + l.pf_employer_epf + l.pf_eps + l.pf_edli + l.pf_admin", "2026-11-01", "2026-11-01"),
	} {
		if f := got[key]; f.Deducted == nil || *f.Deducted != want || want == "" || want == "0.00" {
			t.Errorf("%s: the amount %s, want the lines' %q", key, deref(f.Deducted), want)
		}
	}
	if f := got["pt/2026-12"]; f.Authority != "Karnataka" || f.PeriodLabel != "Quarter to December 2026" {
		t.Errorf("the quarter's PT statement (under the threshold): %+v", f)
	}
	if _, ok := got["pt/2026-10"]; ok {
		t.Error("October's PT is in the quarter's statement")
	}
	if got["tds_statement/2026-27-Q3"].Deducted != nil {
		t.Error("no amount on a statement")
	}
	if _, ok := got["esi/2026-10"]; ok {
		t.Error("no ESI was charged, so no ESI filing")
	}

	path := "/api/v1/payroll/filings/tds_deposit/2026-10"
	body := map[string]any{"filedOn": "2026-11-06", "reference": "00012", "bsrCode": "0510308", "paid": "23812.00"}
	apitest.Status(t, e.Do(http.MethodPut, path, fin, body), 403, "a run viewer")
	apitest.Status(t, e.Do(http.MethodPut, path, a, body), 403, "an employee")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/filings?taxYear=2026", fin, nil), 403, "a run viewer reads none")
	problem(t, e.Do(http.MethodPut, "/api/v1/payroll/filings/pf/2026-05", pay, map[string]any{"filedOn": "2026-06-10", "reference": "TRRN1"}), 404, "not_found")
	problem(t, e.Do(http.MethodPut, path, pay, map[string]any{"filedOn": "2099-01-01", "reference": "00012"}), 422, "future")
	problem(t, e.Do(http.MethodPut, "/api/v1/payroll/filings/pf/2026-10", pay, map[string]any{"filedOn": "2026-11-10", "reference": "TRRN1", "bsrCode": "0510308"}), 422, "not_allowed")
	rec := apitest.JSON[struct {
		FiledOn, Reference, RecordedBy string
		BsrCode, Paid                  *string
	}](t, e.Do(http.MethodPut, path, pay, body), 200)
	if rec.Reference != "00012" || rec.BsrCode == nil || *rec.BsrCode != "0510308" || rec.Paid == nil || *rec.Paid != "23812.00" || rec.RecordedBy == "" {
		t.Fatalf("the record: %+v", rec)
	}
	apitest.Status(t, e.Do(http.MethodPut, path, pay, map[string]any{"filedOn": "2026-11-07", "reference": "00013", "bsrCode": "0510308"}), 200, "corrected")
	if r := list()["tds_deposit/2026-10"].Record; r == nil || r.Reference != "00013" || r.FiledOn != "2026-11-07" || r.Paid != nil {
		t.Fatalf("the corrected record in the list: %+v", r)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'statutory_filing.recorded' AND tenant_id = $1`, apitest.TenantA); n != 2 {
		t.Fatalf("two records audited, got %d", n)
	}

	// Another company's record is not this company's.
	other := e.User(apitest.TenantB, "filer@tenant-b.example", "Bea B")
	e.Exec(`INSERT INTO statutory_filing_records (tenant_id, kind, period, authority, filed_on, reference, recorded_by)
		VALUES ($1, 'pf', '2026-10', 'EPFO', '2026-11-10', 'TRRNB', $2)`, apitest.TenantB, other)
	if r := list()["pf/2026-10"].Record; r != nil {
		t.Fatalf("tenant B's record shows in tenant A: %+v", r)
	}

	// Z-28e3 (KL-156 F3): Form 130's Part B prints the challan and the quarter's Form 138 receipt number.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/filings/tds_statement/2026-27-Q3", pay, map[string]any{"filedOn": "2026-12-20", "reference": "QQ1234567"}), 200, "Q3's statement")
	draft := apitest.PDFText(exportedFile(t, e, pay, e.Do(http.MethodPost, "/api/v1/payroll/form130-draft/2026", pay, map[string]any{"employeeId": asha})).Content)
	for _, want := range []string{"(challan 00013, BSR code 0510308, 7 Nov 2026) Tj", "(QQ1234567) Tj", "(Not recorded) Tj"} {
		if !strings.Contains(draft, want) {
			t.Fatalf("the draft lacks %s", want)
		}
	}

	apitest.Status(t, e.Do(http.MethodDelete, path, pay, nil), 204, "removed")
	apitest.Status(t, e.Do(http.MethodDelete, path, pay, nil), 404, "nothing to remove")
	if r := list()["tds_deposit/2026-10"].Record; r != nil {
		t.Fatalf("due again: %+v", r)
	}
}

func deref(s *string) string {
	if s == nil {
		return "<nil>"
	}
	return *s
}
