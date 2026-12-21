package filings

import (
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-28c2 (KL-154, KL-162; STATUTORY_RESEARCH_2026-12-21_ECR.md section 1, P: EPFO Introduction ECR 2.0):
// the arrear return's 8 fields, UAN, name, arrear EPF, EPS and EDLI wages, the employee's share, the
// employer's share and the pension contribution, in that order; whole rupees. With arrears filed apart,
// the month's return leaves their PF out.
func TestTheArrearReturn(t *testing.T) {
	r := statutory.Rupees
	nov := time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)
	joined := time.Date(2025, 1, 6, 0, 0, 0, 0, time.UTC)
	asha := Member{Code: "E1", Name: "Asha A", UAN: "100100100101", PFMember: true, Joined: joined,
		Gross: r(34400), PFWages: r(23000), EPSWages: r(23000), EDLIWages: r(23000), PFEmployee: r(2760), PFEPS: r(1916), PFEmployerEPF: r(844),
		Arrears: &ArrearPF{Wages: r(3000), EPSWages: r(3000), EDLIWages: r(3000), Employee: r(360), EPS: r(250), EmployerEPF: r(110)}}
	bala := Member{Code: "E2", Name: "Bala B", PFMember: true, Joined: joined, PFWages: r(10000), Gross: r(20000),
		Arrears: &ArrearPF{Wages: r(500), Employee: r(60), EmployerEPF: r(60)}}
	plain := Member{Code: "E3", Name: "Chitra C", UAN: "100100100103", PFMember: true, Joined: joined, Gross: r(20000), PFWages: r(10000),
		EPSWages: r(10000), EDLIWages: r(10000), PFEmployee: r(1200), PFEPS: r(833), PFEmployerEPF: r(367)}

	f := ArrearECR(nov, Issuer{EPFCode: "KNBNG0012345000"}, []Member{asha, bala, plain})
	if string(f.Content) != "100100100101#~#Asha A#~#3000#~#3000#~#3000#~#360#~#110#~#250" || f.Rows != 1 {
		t.Fatalf("the arrear return: %q (%d rows)", f.Content, f.Rows)
	}
	if f.Name != "ECR_ARREAR_2026-11_KNBNG0012345000_VERIFY-BEFORE-FILING.txt" || f.Format.Key != "epfo_arrear_ecr_2_0" {
		t.Fatalf("name and format: %s %s", f.Name, f.Format.Key)
	}
	if len(f.Warnings) != 1 || f.Warnings[0].Code != "uan_missing" || f.Warnings[0].EmployeeCode != "E2" {
		t.Fatalf("Bala has no UAN: %+v", f.Warnings)
	}

	month := WithoutArrears([]Member{asha, plain})
	if a := month[0]; a.PFWages != r(20000) || a.EPSWages != r(20000) || a.PFEmployee != r(2400) || a.PFEPS != r(1666) || a.PFEmployerEPF != r(734) ||
		a.Gross != r(34400) || a.Arrears != nil {
		t.Fatalf("the month's line without the arrears' PF (gross as paid): %+v", a)
	}
	if month[1].PFEmployee != r(1200) {
		t.Fatal("a line without arrears is unchanged")
	}
	if asha.PFWages != r(23000) {
		t.Fatal("the members given are not changed")
	}
}
