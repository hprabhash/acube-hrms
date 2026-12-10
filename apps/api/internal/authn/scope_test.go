package authn

import "testing"

// CX-S2W2-2 (re-review): every identifier the database lookup treats as one account shares one
// rate-limit counter, whatever Go's and PostgreSQL's case tables say: case is folded to one
// representative per Unicode fold orbit, and only spaces are trimmed (btrim's default).
func TestIdentifierScopesMatchTheLookup(t *testing.T) {
	same := [][]string{
		{"asha@tenant-a.example", " ASHA@Tenant-A.example  ", "Asha@TENANT-A.EXAMPLE"},
		{"émile@x.example", "ÉMILE@X.EXAMPLE", "Émile@x.example"},
		{"kelvin@x.example", "Kelvin@x.example", "KELVIN@x.example"}, // KELVIN SIGN folds with k
		{"straße@x.example", "STRAẞE@x.example"},                     // ß and capital ẞ
		{"ats-000001", "ATS-000001", " Ats-000001 "},
		{"ats-ς", "ATS-Σ", "ats-σ"}, // employee IDs are upper-cased: upper(ς) = upper(σ) = Σ
	}
	for _, group := range same {
		want := identifierScope(group[0])
		for _, v := range group[1:] {
			if got := identifierScope(v); got != want {
				t.Errorf("%q -> %q, but %q -> %q", v, got, group[0], want)
			}
		}
	}
	// btrim trims only spaces: a tab is part of the identifier, as it is in the lookup.
	if identifierScope("\tats-000001") == identifierScope("ats-000001") {
		t.Error("a tab was trimmed, unlike the lookup")
	}
	if identifierScope("asha@tenant-a.example") == identifierScope("ats-000001") ||
		identifierScope("ats-000001") == identifierScope("ats-000002") {
		t.Error("different identifiers share a counter")
	}
}
