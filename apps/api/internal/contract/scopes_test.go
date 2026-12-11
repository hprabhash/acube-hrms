package contract

import (
	"slices"
	"testing"
)

func TestPermissionScopes(t *testing.T) {
	s, err := PermissionScopes()
	if err != nil {
		t.Fatal(err)
	}
	if got := s["users.view"]; !slices.Equal(got, []string{"all", "branch"}) {
		t.Errorf("users.view scopes %v, want [all branch]", got)
	}
	if got := s["access.roles.view"]; !slices.Equal(got, []string{"all"}) {
		t.Errorf("access.roles.view scopes %v, want [all]", got)
	}
	// grantUserRole was widened to [branch, all] (Stage D answer 4).
	if got := s["access.roles.assign"]; !slices.Equal(got, []string{"all", "branch"}) {
		t.Errorf("access.roles.assign scopes %v, want [all branch]", got)
	}
	for code := range s {
		if code == "" {
			t.Error("an empty permission code")
		}
	}
}
