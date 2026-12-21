package legaldetails

import "testing"

// Z-28a (owner decision D-28 (3)): the official check rules. The GSTIN's 15th character is its check
// character, Luhn mod 36 over the first 14 (GSTN's validation; python-stdnum stdnum.in_.gstin,
// secondary); a PAN's 4th character is the holder's status (Income Tax Department, "About PAN",
// primary): A, B, C, F, G, H, J, L, P or T.
func TestGSTINCheckCharacter(t *testing.T) {
	for in, want := range map[string]bool{
		"06AAGCH6000C1Z9": true,  // the worked example: total 171, check 9
		"06AAGCH6000C1Z8": false, // one off
		"27AAPFU0939F1ZV": true,  // a commonly published valid GSTIN
		"27AAPFU0939F1ZW": false,
	} {
		if got := GSTINCheck(in); got != want {
			t.Errorf("%s: %v, want %v", in, got, want)
		}
	}
}

func TestPANHolderStatus(t *testing.T) {
	for in, want := range map[string]bool{"AAACA1234F": true, "ABCPK1234L": true, "ABCDE1234F": false, "ABCZE1234F": false, "AAATA1234F": true} {
		if got := PANStatus(in); got != want {
			t.Errorf("%s: %v, want %v", in, got, want)
		}
	}
}

func TestLegalDetailsUseTheChecks(t *testing.T) {
	field := func(col string) Field {
		for _, f := range Fields {
			if f.Column == col {
				return f
			}
		}
		t.Fatalf("no %s", col)
		return Field{}
	}
	s := func(v string) *string { return &v }
	if _, ok := field("gstin").Normalize(s("06AAGCH6000C1Z8")); ok {
		t.Error("a GSTIN with a wrong check character was accepted")
	}
	if _, ok := field("gstin").Normalize(s("06 aagch6000c1z9")); !ok {
		t.Error("a valid GSTIN was refused")
	}
	if _, ok := field("pan").Normalize(s("ABCDE1234F")); ok {
		t.Error("a PAN with an unknown holder status was accepted")
	}
	// The examples in the messages are themselves valid.
	for _, f := range Fields {
		if f.Column == "gstin" || f.Column == "pan" {
			ex := exampleIn(f.Message)
			if _, ok := f.Normalize(&ex); !ok {
				t.Errorf("%s's example %q is refused", f.Column, ex)
			}
		}
	}
}

// exampleIn is the word after "like " in a message, without its full stop.
func exampleIn(m string) string {
	for i := 0; i+5 <= len(m); i++ {
		if m[i:i+5] == "like " {
			e := m[i+5:]
			for j, r := range e {
				if r == '.' || r == ' ' || r == ',' || r == ';' {
					return e[:j]
				}
			}
			return e
		}
	}
	return ""
}
