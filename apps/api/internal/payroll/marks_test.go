package payroll

// Comparing input fingerprints (IMP-101). What is fingerprinted is tested through the API
// (TestInputsChangedSinceCompute) and the database (db/tests/71).

import (
	"reflect"
	"testing"
)

func TestChangedInputs(t *testing.T) {
	marks := func(over map[string]string) map[string]string {
		m := map[string]string{}
		for _, c := range inputCategories {
			m[c] = "x-" + c
		}
		for k, v := range over {
			m[k] = v
		}
		return m
	}
	base := marks(nil)
	for _, c := range []struct {
		name  string
		now   map[string]string
		want  []string
		store map[string]string
	}{
		{"unchanged", marks(nil), []string{}, base},
		{"in report order", marks(map[string]string{"settings": "y", "bank": "y", "people": "y"}), []string{"people", "bank", "settings"}, base},
		{"a category gone", func() map[string]string { m := marks(nil); delete(m, "leave"); return m }(), []string{"leave"}, base},
		{"computed before fingerprints", marks(map[string]string{"bank": "y"}), []string{}, nil},
		{"not to be told", nil, []string{}, base},
		// IMP-105: a run computed before declarations were fingerprinted read none.
		{"declarations added later, none yet", marks(map[string]string{"declarations": emptyMark}), []string{},
			func() map[string]string { m := marks(nil); delete(m, "declarations"); return m }()},
		{"declarations added later, one submitted", marks(map[string]string{"declarations": "y"}), []string{"declarations"},
			func() map[string]string { m := marks(nil); delete(m, "declarations"); return m }()},
	} {
		if got := changedInputs(c.store, c.now); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
}
