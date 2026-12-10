package db

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestMalformedTokensNeverReachTheDatabase(t *testing.T) {
	// A nil pool proves no database call: any query would panic.
	tn := &Tenant{}
	called := false
	for _, tok := range []string{"", "short", strings.Repeat("A", 64), strings.Repeat("a", 63), strings.Repeat("a", 65), strings.Repeat("g", 64), strings.Repeat("a", 63) + "\n"} {
		err := tn.Do(context.Background(), tok, Read, func(context.Context, Tx, Binding) error { called = true; return nil })
		if !errors.Is(err, ErrNoSession) {
			t.Errorf("Do(%q) = %v, want ErrNoSession", tok, err)
		}
	}
	if called {
		t.Fatal("the function ran for a malformed token")
	}
}
