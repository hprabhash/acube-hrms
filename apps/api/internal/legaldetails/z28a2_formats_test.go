package legaldetails

import "testing"

// Z-28a2 (owner decision D-28 (3)): the five registration numbers take the format in force, which
// the adviser may change; the message names a changed format.
func TestRegistrationFormatsInForce(t *testing.T) {
	byCol := map[string]Field{}
	for _, f := range Fields {
		byCol[f.Column] = f
	}
	s := func(v string) *string { return &v }
	epf := byCol["epf_establishment_code"]
	if epf.Format != "epf" || byCol["esi_employer_code"].Format != "esi" || byCol["pt_registration"].Format != "pt" ||
		byCol["lwf_registration"].Format != "lwf" || byCol["shops_act_registration"].Format != "shops" || byCol["pan"].Format != "" {
		t.Fatal("the format keys")
	}
	if v, ok := epf.NormalizeAs(s("KN/BNG/0012345"), `^[A-Z]{5}[0-9]{7,10}$`); !ok || *v != "KNBNG0012345" {
		t.Errorf("an adviser's shorter EPF code: %v %v", v, ok)
	}
	if _, ok := epf.NormalizeAs(s("KN/BNG/0012345"), epf.Pattern()); ok {
		t.Error("the default refuses it")
	}
	if _, ok := epf.NormalizeAs(s("KNBNG0012345"), `^[A-Z{5}$`); ok {
		t.Error("a broken pattern accepts nothing")
	}
	if m := epf.MessageFor(epf.Pattern()); m != epf.Message {
		t.Errorf("the default's message: %q", m)
	}
	if m := epf.MessageFor(`^[A-Z]{5}[0-9]{7,10}$`); m != "Enter the EPF establishment code in the format the payroll adviser set: ^[A-Z]{5}[0-9]{7,10}$." {
		t.Errorf("an adviser's format: %q", m)
	}
}
