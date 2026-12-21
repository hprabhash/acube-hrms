package legaldetails

import (
	"encoding/json"
	"testing"
)

// Z-28b (owner decision D-28 (4)): a branch's PT, LWF and Shops Act registrations replace the
// company's on its documents; a null one keeps the company's; nothing else changes.
func TestBranchRegistrationsReplaceTheCompanys(t *testing.T) {
	var d Details
	raw := `{"legal_name": "Fictional Ltd", "pt_registration": "PTEC/CO/1", "lwf_registration": "LWF-CO", "shops_act_registration": "SE-CO",
		"branch_registrations": {"00000000-0000-7000-8000-0000000000a2": {"pt_registration": "PTEC/BLR/2", "lwf_registration": null, "shops_act_registration": "SE-BLR"}}}`
	if err := json.Unmarshal([]byte(raw), &d); err != nil {
		t.Fatal(err)
	}
	b := d.For("00000000-0000-7000-8000-0000000000a2")
	if *b.PtRegistration != "PTEC/BLR/2" || *b.LwfRegistration != "LWF-CO" || *b.ShopsActRegistration != "SE-BLR" || *b.LegalName != "Fictional Ltd" {
		t.Fatalf("the branch's: %+v", b)
	}
	if *d.PtRegistration != "PTEC/CO/1" {
		t.Fatal("the company's details are not changed")
	}
	if o := d.For("00000000-0000-7000-8000-0000000000a9"); *o.PtRegistration != "PTEC/CO/1" {
		t.Fatal("another branch has the company's")
	}
	if o := d.For(""); *o.ShopsActRegistration != "SE-CO" {
		t.Fatal("no branch has the company's")
	}
}
