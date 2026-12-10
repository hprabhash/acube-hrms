package db

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// Until sqlc generates it, the Go SQL must stay identical to the query file.
func TestRateLimitSQLMatchesTheQueryFile(t *testing.T) {
	b, err := os.ReadFile("../../../../../db/queries/identity.sql")
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`(?s)-- name: RateLimitHit :one\n(?:--[^\n]*\n)*([^;]+);`).FindSubmatch(b)
	if m == nil {
		t.Fatal("RateLimitHit not found in db/queries/identity.sql")
	}
	n := 0
	positional := regexp.MustCompile(`@[a-z_]+`).ReplaceAllStringFunc(strings.TrimSpace(string(m[1])), func(string) string {
		n++
		return "$" + string(rune('0'+n))
	})
	if positional != rateLimitHitSQL {
		t.Fatalf("query file:\n  %s\nGo:\n  %s", positional, rateLimitHitSQL)
	}
}

func TestRateLimitPeekSQLMatchesTheQueryFile(t *testing.T) {
	b, err := os.ReadFile("../../../../../db/queries/identity.sql")
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`(?s)-- name: RateLimitPeek :one\n(?:--[^\n]*\n)*([^;]+);`).FindSubmatch(b)
	if m == nil {
		t.Fatal("RateLimitPeek not found in db/queries/identity.sql")
	}
	got := regexp.MustCompile(`@[a-z_]+`).ReplaceAllString(strings.TrimSpace(string(m[1])), "$$1")
	if got != rateLimitPeekSQL {
		t.Fatalf("query file:\n  %s\nGo:\n  %s", got, rateLimitPeekSQL)
	}
}
