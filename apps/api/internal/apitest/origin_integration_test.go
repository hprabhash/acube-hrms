//go:build integration

package apitest

import "testing"

// A browser-test API answers only its own public origin, so the requests the seed sends
// through Do (signing in, for one) must carry that origin rather than the default test one.
func TestDoSendsTheEnvOrigin(t *testing.T) {
	e := NewFor(t, "http://localhost:3101")
	if s := e.SignIn("asha@tenant-a.example"); s.Token == "" {
		t.Fatal("no session")
	}
}
