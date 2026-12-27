package payroll

import (
	"bytes"
	"regexp"
	"strings"
	"testing"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
)

// Z-23e (D-16 (5)): the PDF, like the page, shows a month's salary parts when a revision split it,
// with their dates, paid days and salary; a month from one salary shows none. A negative earning
// (late leave or a recovery, Z-23b and Z-23c) prints with its sign.
func TestPayslipPDFShowsSalaryParts(t *testing.T) {
	p := slip()
	first, second := "43333.00", "61667.00"
	date := func(s string) openapi_types.Date {
		d, _ := time.Parse(time.DateOnly, s)
		return openapi_types.Date{Time: d}
	}
	parts := []api.SalaryPart{
		{From: date("2026-11-01"), To: date("2026-11-15"), PaidDays: 13, Value: &first},
		{From: date("2026-11-16"), To: date("2026-11-30"), PaidDays: 14.5, Value: &second},
	}
	p.SalaryParts = &parts
	p.Items = append(p.Items, api.PayslipItem{Code: "SAL_REC", Name: "Excess salary recovered for Oct 2026", Kind: api.PayslipItemKindEarning, Value: "-1500.00"})
	b, _ := payslipPDF("Acube Technologies", p, generated)
	b = plain(b)
	for _, want := range []string{
		"(Salary in parts) Tj", "(1 Nov 2026 to 15 Nov 2026, 13 days paid) Tj", "(₹43,333.00) Tj",
		"(16 Nov 2026 to 30 Nov 2026, 14.5 days paid) Tj", "(₹61,667.00) Tj",
		"(-₹1,500.00) Tj",
	} {
		if !bytes.Contains(b, []byte(want)) {
			t.Errorf("missing %s", want)
		}
	}
	// A long item name wraps in its column (Inter, UX-D-011); its words are all drawn, in order.
	if drawn := strings.Join(regexp.MustCompile(`\(([^)]*)\) Tj`).FindAllString(string(b), -1), " "); !strings.Contains(
		regexp.MustCompile(`\) Tj \(`).ReplaceAllString(drawn, " "), "Excess salary recovered for Oct 2026") {
		t.Errorf("the recovery's name is not drawn whole: %s", drawn)
	}
	one := parts[:1]
	p.SalaryParts = &one
	if b, _ := payslipPDF("Acube Technologies", p, generated); bytes.Contains(b, []byte("(Salary in parts) Tj")) {
		t.Error("a month from one salary shows no parts")
	}
}
