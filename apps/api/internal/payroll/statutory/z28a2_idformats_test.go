package statutory

import (
	"encoding/json"
	"testing"
	"time"
)

// Z-28a2 (owner decision D-28 (3)): the registration number formats are a family the adviser confirms.
func TestIDFormatsFamily(t *testing.T) {
	r := Defaults()
	f, err := r.IDFormats(time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC))
	if err != nil || f.EPF != `^[A-Z]{5}[0-9]{10}$` || f.ESI != `^[0-9]{17}$` {
		t.Fatalf("the default formats: %+v %v", f, err)
	}
	day := time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC)
	ok := FamilyVersion{Family: "id_formats", EffectiveFrom: day, Source: Source{Ref: "Adviser", Tag: TagPrimary},
		Rule: json.RawMessage(`{"epf":"^[A-Z]{5}[0-9]{7,10}$","esi":"^[0-9]{17}$","pt":"^[A-Z0-9/-]{3,30}$","lwf":"^[A-Z0-9/-]{3,30}$","shops":"^[A-Z0-9/-]{3,30}$"}`)}
	if _, err := CheckVersion(ok); err != nil {
		t.Fatalf("a valid version refused: %v", err)
	}
	for _, rule := range []string{
		`{"epf":"[A-Z]{5}","esi":"^[0-9]{17}$","pt":"^A$x","lwf":"^[A-Z]$","shops":"^[A-Z]$"}`,
		`{"epf":"^[A-Z{5}$","esi":"^[0-9]{17}$","pt":"^[A-Z]$","lwf":"^[A-Z]$","shops":"^[A-Z]$"}`,
		`{"epf":"^[A-Z]$","esi":"^[0-9]{17}$","pt":"^[A-Z]$","lwf":"^[A-Z]$"}`,
	} {
		bad := ok
		bad.Rule = json.RawMessage(rule)
		if _, err := CheckVersion(bad); err == nil {
			t.Errorf("accepted %s", rule)
		}
	}
}
