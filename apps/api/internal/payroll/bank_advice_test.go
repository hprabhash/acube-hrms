package payroll

import (
	"strings"
	"testing"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
)

// The bank advice file (PAY-011, IMP-088; built on the server since Z-09b2, D-08): one line a
// payment, account numbers in full, the holder's name made safe for spreadsheets; a batch whose
// payments do not make its count and total is never written.
func TestAdviceCSV(t *testing.T) {
	a := api.BankAdvice{Reference: "SAL-202611-0A1B2C3D", Period: "2026-11", PayDate: openapi_types.Date{Time: time.Date(2026, 11, 30, 0, 0, 0, 0, time.UTC)},
		Count: 2, Total: "141387.00"}
	pays := []bankPay{
		{code: "ATS-000001", holder: "Asha A", number: "000123456789", ifsc: "HDFC0001234", net: "91800.00"},
		{code: "ATS-000002", holder: "=Ravi, S", number: "50100099887766", ifsc: "ICIC0000123", net: "49587.00"},
	}
	got, err := adviceCSV(a, pays)
	if err != nil {
		t.Fatal(err)
	}
	want := "\ufeffBatch reference,Payment date,Employee code,Beneficiary name,Account number,IFSC,Amount,Narration\r\n" +
		"SAL-202611-0A1B2C3D,2026-11-30,ATS-000001,Asha A,000123456789,HDFC0001234,91800.00,Salary November 2026\r\n" +
		`SAL-202611-0A1B2C3D,2026-11-30,ATS-000002,"'=Ravi, S",50100099887766,ICIC0000123,49587.00,Salary November 2026` + "\r\n"
	if string(got) != want {
		t.Fatalf("got\n%q\nwant\n%q", got, want)
	}
	for _, c := range []api.BankAdvice{{Reference: a.Reference, Period: a.Period, PayDate: a.PayDate, Count: 2, Total: "141386.00"},
		{Reference: a.Reference, Period: a.Period, PayDate: a.PayDate, Count: 3, Total: a.Total}} {
		if _, err := adviceCSV(c, pays); err == nil || !strings.Contains(err.Error(), "summing to") {
			t.Errorf("%+v: %v, want a refusal", c, err)
		}
	}
}
