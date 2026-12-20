//go:build integration

package payroll_test

import (
	"context"
	"net/http"
	"reflect"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll"
)

type particulars struct {
	Party                              string
	Name, Address, Relation, PanMasked *string
	PanAsked                           bool
	Missing                            []string
}

// Z-21e (KL-112; D-10; Income-tax Rules 2026 rule 205, Table Sl. 1 and 3): the declaration takes the
// Form No. 124 particulars: the landlord's address, relationship and PAN, the lender's address and PAN.
// A PAN is sealed (D4), never returned, and shown masked; left out it is kept, an empty string removes
// it. The reviewer of a house-rent or home-loan proof sees the particulars and which are missing; the
// landlord's PAN is asked for above the tax rule's yearly rent (1,00,000).
func TestForm124Particulars(t *testing.T) {
	e, pay, _, _, a, _ := runSetup(t, "1200000.00")
	const mine = "/api/v1/me/tax-declaration?taxYear=2026"
	v := ashaOld() // rent 25,000 a month: 3,00,000 a year, above the threshold
	v["rent"] = map[string]any{"monthly": "25000.00", "metro": true, "landlordName": "R. Landlord", "landlordAddress": " 4 Hill Street, Mysuru ",
		"landlordRelation": "None", "landlordPan": "abcpk1234f"}
	v["homeLoan"] = map[string]any{"interest": "150000.00", "lender": "Fictional Bank"}
	problem(t, e.Do(http.MethodPut, mine, a, withRent(v, "landlordPan", "1234")), 422, "/rent/landlordPan")

	d := apitest.JSON[struct {
		Values struct {
			Rent     map[string]any
			HomeLoan map[string]any
		}
		LandlordPanAbove *string
	}](t, e.Do(http.MethodPut, mine, a, v), 200)
	r := d.Values.Rent
	if r["landlordPan"] != nil || r["landlordPanMasked"] != "•••••1234F" || r["landlordAddress"] != "4 Hill Street, Mysuru" || r["landlordRelation"] != "None" ||
		d.Values.HomeLoan["lenderPanMasked"] != nil || d.LandlordPanAbove == nil || *d.LandlordPanAbove != "100000.00" {
		t.Fatalf("saved: %+v %v", d.Values, d.LandlordPanAbove)
	}
	// Sealed, bound to the company, the employee, the tax year and the party.
	var sealed []byte
	if err := e.D.Owner(t).QueryRow(context.Background(), `SELECT landlord_pan_ciphertext FROM tax_declarations WHERE employee_id = $1 AND tax_year = 2026`, asha).
		Scan(&sealed); err != nil {
		t.Fatal(err)
	}
	if pan, err := e.Fields.Open(payroll.PartyPANContext(apitest.TenantA, asha, 2026, "landlord"), sealed); err != nil || string(pan) != "ABCPK1234F" {
		t.Fatalf("the sealed PAN opens to %q (%v)", pan, err)
	}
	if _, err := e.Fields.Open(payroll.PartyPANContext(apitest.TenantA, asha, 2026, "lender"), sealed); err == nil {
		t.Fatal("the landlord's PAN opens as the lender's")
	}
	if n := e.Count(`SELECT count(*) FROM tax_declarations WHERE position('ABCPK1234F'::bytea IN landlord_pan_ciphertext) > 0`); n != 0 {
		t.Fatal("the PAN is stored in clear")
	}

	// Left out, the PAN is kept; the submission copies it. The home loan has no address or PAN yet.
	delete(v["rent"].(map[string]any), "landlordPan")
	apitest.Status(t, e.Do(http.MethodPut, mine, a, v), 200, "saved without the PAN")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "submit")
	if n := e.Count(`SELECT count(*) FROM tax_declaration_submissions WHERE employee_id = $1 AND landlord_pan_last5 = '1234F'
		AND landlord_pan_ciphertext IS NOT NULL`, asha); n != 1 {
		t.Fatalf("the submission has the PAN: %d", n)
	}
	rent := apitest.JSON[taxProof](t, submitProof(e, a, "hra", "300000.00", e.UploadFor(a, "tax_proof", "Rent.pdf", "application/pdf", apitest.SamplePDF("Rent (sample)"))), 201)
	loan := apitest.JSON[taxProof](t, submitProof(e, a, "home_loan", "150000.00", e.UploadFor(a, "tax_proof", "Loan.pdf", "application/pdf", apitest.SamplePDF("Loan (sample)"))), 201)
	got := func(id string) *particulars {
		return apitest.JSON[struct{ Particulars *particulars }](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs/"+id, pay, nil), 200).Particulars
	}
	want := &particulars{Party: "landlord", Name: ptr("R. Landlord"), Address: ptr("4 Hill Street, Mysuru"), Relation: ptr("None"),
		PanMasked: ptr("•••••1234F"), PanAsked: true, Missing: []string{}}
	if p := got(rent.ID); !reflect.DeepEqual(p, want) {
		t.Fatalf("landlord: %+v", p)
	}
	if p := got(loan.ID); p == nil || p.Party != "lender" || !p.PanAsked || !reflect.DeepEqual(p.Missing, []string{"address", "pan"}) || p.Relation != nil {
		t.Fatalf("lender: %+v", p)
	}

	// An empty string removes the PAN; at or below the threshold it is not asked for.
	v["rent"].(map[string]any)["landlordPan"] = ""
	v["rent"].(map[string]any)["monthly"] = "8000.00"
	v["homeLoan"] = map[string]any{"interest": "150000.00", "lender": "Fictional Bank", "lenderAddress": "1 Bank Road, Mumbai", "lenderPan": "AAACF1234C"}
	d2 := apitest.JSON[struct {
		Values struct{ Rent, HomeLoan map[string]any }
	}](t, e.Do(http.MethodPut, mine, a, v), 200)
	if d2.Values.Rent["landlordPanMasked"] != nil || d2.Values.HomeLoan["lenderPanMasked"] != "•••••1234C" {
		t.Fatalf("after removing: %+v", d2.Values)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/tax-declaration/submit?taxYear=2026", a, nil), 200, "submit again")
	if p := got(rent.ID); p.PanAsked || p.PanMasked != nil || len(p.Missing) != 0 {
		t.Fatalf("8,000 a month: %+v", p)
	}
	if p := got(loan.ID); len(p.Missing) != 0 || *p.PanMasked != "•••••1234C" {
		t.Fatalf("lender complete: %+v", p)
	}
	// Other sections have none.
	if p := got(apitest.JSON[taxProof](t, submitProof(e, a, "c80:ppf", "100000.00", e.UploadFor(a, "tax_proof", "PPF.pdf", "application/pdf", apitest.SamplePDF("PPF (sample)"))), 201).ID); p != nil {
		t.Fatalf("80C: %+v", p)
	}
}

func withRent(v map[string]any, key string, value any) map[string]any {
	c := map[string]any{}
	for k, x := range v {
		c[k] = x
	}
	r := map[string]any{}
	for k, x := range v["rent"].(map[string]any) {
		r[k] = x
	}
	r[key] = value
	c["rent"] = r
	return c
}

func ptr(s string) *string { return &s }
