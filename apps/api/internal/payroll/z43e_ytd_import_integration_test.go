//go:build integration

package payroll_test

// Z-43e (IMP-356; D-37): year-to-date figures paid outside ACUBE. Problems by line; nothing saved
// while any row has one; once recorded, a later month's run counts them in the year to date, so the
// projected taxable pay rises by exactly the imported taxable pay; one row per person and tax year;
// none for a month ACUBE has an approved run in. Fictional data.

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

func TestZ43eYearToDateImport(t *testing.T) {
	k := newRunKit(t)
	e := k.e
	post := func(csv string, save bool) (int, salaryImportResult, string) {
		w := e.Do(http.MethodPost, "/api/v1/ytd-imports", k.pay, map[string]any{"csv": csv, "save": save})
		if w.Code != 200 {
			return w.Code, salaryImportResult{}, w.Body.String()
		}
		return 200, apitest.JSON[salaryImportResult](t, w, 200), w.Body.String()
	}
	header := "employee_code,tax_year,paid_through,months_paid,gross,taxable,tds,employee_pf,professional_tax,hra,basic,half_year_gross\n"
	bad := header +
		"ATS-000001,2026,2026-08,5,500000.00,450000.00,20000.00,18000,1000,100000,200000,500000\n" + // 2: fine
		"ATS-000001,2026,2026-07,4,1,1,1,,,,,\n" + // 3: the same person and tax year again
		"ATS-000077,2026,2026-08,5,1,1,1,,,,,\n" + // 4: one's own pay
		"ATS-009999,2026,2026-08,5,1,1,1,,,,,\n" + // 5: no such employee
		"ATS-000001,2027,2026-08,5,1,1,1,,,,,\n" + // 6: the month is outside the tax year
		"ATS-000001,2025,2026-01,11,1,1,1,,,,,\n" + // 7: April to January is ten months
		"ATS-000001,2024,2024-06,2,100.00,1,1,,,80.00,30.00,\n" + // 8: HRA and basic above the gross
		"ATS-000001,2023,2023-06,2,1,x,1,,,,,\n" // 9: not an amount
	code, r, raw := post(bad, true)
	if code != 200 {
		t.Fatalf("%d %s", code, raw)
	}
	got := map[string]bool{}
	for _, p := range r.Problems {
		c := ""
		if p.Column != nil {
			c = *p.Column
		}
		got[strconv.Itoa(p.Line)+":"+c] = true
	}
	for _, key := range []string{"3:employee_code", "4:employee_code", "5:employee_code", "6:paid_through", "7:months_paid", "8:gross", "9:taxable"} {
		if !got[key] {
			t.Errorf("missing %s in %+v", key, r.Problems)
		}
	}
	if got["2:employee_code"] || r.Created != 0 || e.Count(`SELECT count(*) FROM payroll_ytd_openings`) != 0 {
		t.Fatalf("a file with problems saved, or a good row refused: %+v", r)
	}

	// September's run, before and after the figures through August.
	sep := k.open("2026-09", "2026-09-30")
	k.compute(sep)
	before := k.ashaLine(sep)
	// Large enough that tax is due past the rebate, so TDS must move with the figures.
	good := header + "ATS-000001,2026,2026-08,5,1600000.00,1500000.00,20000.00,18000.00,1000.00,100000.00,200000.00,500000.00\n"
	if _, r, _ := post(good, false); len(r.Problems) != 0 || r.Created != 0 {
		t.Fatalf("dry run: %+v", r)
	}
	if n := e.Count(`SELECT count(*) FROM payroll_ytd_openings`); n != 0 {
		t.Fatalf("the dry run wrote %d", n)
	}
	if _, r, raw := post(good, true); len(r.Problems) != 0 || r.Created != 1 {
		t.Fatalf("save: %s", raw)
	}
	k.compute(sep)
	after := k.ashaLine(sep)
	if d := money(t, after.ProjectedTaxable) - money(t, before.ProjectedTaxable); d != 150000000 {
		t.Fatalf("the projected taxable pay rose by %d paise, want the imported 15,00,000.00 (before %s, after %s)", d, before.ProjectedTaxable, after.ProjectedTaxable)
	}
	if after.Tds == before.Tds {
		t.Fatalf("TDS did not change with the year to date: %s", after.Tds)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'payroll.ytd_imported' AND details ->> 'rows' = '1'`); n != 1 {
		t.Fatalf("import audit rows: %d", n)
	}
	// Once a person and tax year.
	if _, r, _ := post(good, true); r.Created != 0 || len(r.Problems) != 1 || r.Problems[0].Line != 2 {
		t.Fatalf("again: %+v", r)
	}
	// Not for a month ACUBE has an approved run in.
	k.approve(sep)
	// The Form 130 draft counts the opening as this employer's pay before ACUBE's months: its gross in
	// the year's total paid and its TDS in the tax deducted, each with September's.
	rs := func(p int64) string { return fmt.Sprintf("(₹%s.%02d) Tj", indian(p/100), p%100) }
	draft := func() string {
		return apitest.PDFText(exportedFile(t, e, k.pay, e.Do(http.MethodPost, "/api/v1/payroll/form130-draft/2026", k.pay, map[string]any{"employeeId": asha})).Content)
	}
	paid, tds := 160000000+money(t, after.Gross), 2000000+money(t, after.Tds)
	if with := draft(); !strings.Contains(with, rs(paid)) || !strings.Contains(with, rs(tds)) {
		t.Fatalf("the draft lacks the year's paid %s or TDS %s", rs(paid), rs(tds))
	}
	e.Exec(`DELETE FROM payroll_ytd_openings`)
	if without := draft(); strings.Contains(without, rs(paid)) || !strings.Contains(without, rs(money(t, after.Gross))) {
		t.Fatal("without the opening the draft still counts it")
	}
	late := header + "ATS-000001,2026,2026-09,6,600000.00,540000.00,24000.00,,,,,\n"
	if _, r, raw := post(late, true); r.Created != 0 || len(r.Problems) != 1 || r.Problems[0].Column == nil || *r.Problems[0].Column != "paid_through" {
		t.Fatalf("over an approved run: %s", raw)
	}
	// Finance reads runs but does not import.
	if w := e.Do(http.MethodPost, "/api/v1/ytd-imports", k.fin, map[string]any{"csv": good, "save": false}); w.Code != 403 {
		t.Fatalf("finance: %d", w.Code)
	}
}
