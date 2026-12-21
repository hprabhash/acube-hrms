package legaldetails

import (
	"strings"
	"testing"
)

func field(t *testing.T, column string) Field {
	t.Helper()
	for _, f := range Fields {
		if f.Column == column {
			return f
		}
	}
	t.Fatalf("no field %s", column)
	return Field{}
}

func ptr(s string) *string { return &s }

// IMP-174: formats only, after normalising; a wrong shape is refused, never shortened. Synthetic values.
func TestNormalizeFormats(t *testing.T) {
	for _, c := range []struct {
		column, in, want string
		ok               bool
	}{
		{"pan", "AAACA1234F", "AAACA1234F", true},
		{"pan", " aaaca 1234 f ", "AAACA1234F", true},
		{"pan", "AAACA1234FX", "AAACA1234FX", false},
		{"pan", "AAAC11234F", "AAAC11234F", false},
		{"tan", "blra12345b", "BLRA12345B", true},
		{"tan", "BLR123456B", "BLR123456B", false},
		// Z-28a (D-28 (3)): the check character is now computed, so the example ends in 6, not 5.
		{"gstin", "29AAACA1234F1Z6", "29AAACA1234F1Z6", true},
		{"gstin", "29AAACA1234F1Z5", "29AAACA1234F1Z5", false},
		{"gstin", "29AAACA1234F1X5", "29AAACA1234F1X5", false},
		{"gstin", "29AAACA1234F0Z5", "29AAACA1234F0Z5", false},
		{"epf_establishment_code", "KN/BNG/0012345/000", "KNBNG0012345000", true},
		{"epf_establishment_code", "kn-bng-0012345-000", "KNBNG0012345000", true},
		{"epf_establishment_code", "KNBNG001234500", "KNBNG001234500", false},
		{"esi_employer_code", "53 000 123 450 001 001", "53000123450001001", true},
		{"esi_employer_code", "5300012345000100", "5300012345000100", false},
		{"esi_employer_code", "٥3000123450001001", "٥3000123450001001", false},
		{"pt_registration", "ptec/blr/000123", "PTEC/BLR/000123", true},
		{"pt_registration", "PT", "PT", false},
		{"lwf_registration", "LWF 2026 01", "LWF202601", true},
		{"shops_act_registration", strings.Repeat("A", 31), strings.Repeat("A", 31), false},
		{"legal_name", "  Fictional Example Pvt Ltd ", "Fictional Example Pvt Ltd", true},
		{"legal_name", "Fictional\tPvt Ltd", "Fictional\tPvt Ltd", false},
		{"legal_name", strings.Repeat("x", 301), strings.Repeat("x", 301), false},
		{"registered_address", " No. 1, Example Road \r\n Bengaluru 560001 ", "No. 1, Example Road\nBengaluru 560001", true},
		{"registered_address", "No. 1\rExample Road", "No. 1\rExample Road", false},
		{"signatory_name", "Asha A", "Asha A", true},
	} {
		got, ok := field(t, c.column).Normalize(ptr(c.in))
		if got == nil || *got != c.want || ok != c.ok {
			t.Errorf("%s %q: %v %v, want %q %v", c.column, c.in, got, ok, c.want, c.ok)
		}
	}
	for _, blank := range []*string{nil, ptr(""), ptr("   "), ptr(" \n ")} {
		for _, f := range Fields {
			if got, ok := f.Normalize(blank); got != nil || !ok {
				t.Errorf("%s: a blank value is cleared, got %v %v", f.Column, got, ok)
			}
		}
	}
}

func TestShowNotSet(t *testing.T) {
	if Show(nil) != "Not set" || Show(ptr("  ")) != "Not set" || Show(ptr("AAACA1234F")) != "AAACA1234F" {
		t.Fatal("Show")
	}
	if got := AddressLines(nil); len(got) != 1 || got[0] != "Not set" {
		t.Fatalf("AddressLines(nil) = %v", got)
	}
	if got := AddressLines(ptr("No. 1, Example Road\n\n Bengaluru 560001")); strings.Join(got, "|") != "No. 1, Example Road|Bengaluru 560001" {
		t.Fatalf("AddressLines = %v", got)
	}
}

func TestFieldsCoverTheColumns(t *testing.T) {
	want := "legal_name,registered_address,pan,tan,gstin,epf_establishment_code,esi_employer_code,pt_registration,lwf_registration,shops_act_registration,signatory_name,signatory_designation"
	var got []string
	for _, f := range Fields {
		got = append(got, f.Column)
	}
	if strings.Join(got, ",") != want {
		t.Fatalf("fields %v", got)
	}
}
