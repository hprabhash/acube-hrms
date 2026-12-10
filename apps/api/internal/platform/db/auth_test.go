package db

import (
	"reflect"
	"testing"
)

// One permission held through several roles: "all" wins over branches; branch lists combine;
// output is sorted for a stable session body (IMP-048).
func TestGrantsMergeAcrossRoles(t *testing.T) {
	got := mergeGrants([]rawGrant{
		{Code: "holidays.view", Branches: []string{"b2"}},
		{Code: "employees.directory.view", Branches: []string{"b2"}},
		{Code: "employees.directory.view", All: true},
		{Code: "holidays.view", Branches: []string{"b1", "b2"}},
		{Code: "projects.view"},
	})
	want := []Grant{
		{Code: "employees.directory.view", Scope: "all", BranchIDs: []string{}},
		{Code: "holidays.view", Scope: "branch", BranchIDs: []string{"b1", "b2"}},
		{Code: "projects.view", Scope: "branch", BranchIDs: []string{}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v\nwant %+v", got, want)
	}
}
