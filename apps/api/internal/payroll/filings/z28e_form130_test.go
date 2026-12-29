package filings

import (
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-28e3 (KL-156 F3): Part B gives the TDS deposits payroll recorded in the filing tracker, each month's
// challan serial number, BSR code and date, and each quarter's Form 138 receipt number; what is not
// recorded says so, for the CA to complete from the portal.
func TestForm130DepositsAndReceipts(t *testing.T) {
	in := form130Input()
	in.Deposits = []TDSDeposit{
		{Period: "2026-05", FiledOn: time.Date(2026, 6, 6, 0, 0, 0, 0, time.UTC), Challan: "00012", BSRCode: "0510308"},
		{Period: "2026-04", FiledOn: time.Date(2026, 5, 7, 0, 0, 0, 0, time.UTC), Challan: "00031", BSRCode: "0510308"},
	}
	in.Receipts = [4]string{"QQ1234567", "", "", ""}
	c, err := ComputeForm130(statutory.Defaults(), in)
	if err != nil {
		t.Fatal(err)
	}
	s := string(plain(Form130PDF(in, c, time.Date(2027, 4, 10, 0, 0, 0, 0, time.UTC)).Content))
	order := []string{"salary paid and tax deducted, by quarter", "Form 138 receipt number", "QQ1234567", "Not recorded", "TDS deposited",
		"April 2026", "challan 00031, BSR code 0510308, 7 May 2026", "May 2026", "challan 00012, BSR code 0510308, 6 Jun 2026",
		"June 2026", "Not recorded", "computation of income and tax"}
	at := -1
	for _, w := range order {
		i := strings.Index(s[at+1:], w)
		if i < 0 {
			t.Fatalf("%q is missing after %d", w, at)
		}
		at += 1 + i
	}
	// Without records, the draft says the deposits are not recorded.
	in.Deposits, in.Receipts = nil, [4]string{}
	s = string(plain(Form130PDF(in, c, time.Date(2027, 4, 10, 0, 0, 0, 0, time.UTC)).Content))
	if !strings.Contains(s, "No TDS deposit is recorded in the filing tracker") {
		t.Fatal("the draft does not say no deposit is recorded")
	}
}
