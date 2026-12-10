//go:build integration

package identity

import (
	"bytes"
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// querier is what verify needs from a pool; only the data-access layer and the
// test harness may hold a pgxpool (archtest).
type querier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// verify calls app.verify_assertion as the owner (it has no runtime grant), in
// its own transaction, so a successful call commits the consumption.
func verify(t *testing.T, owner querier, a Assertion, purpose, sub, ctx string, step bool) (bool, *int64) {
	t.Helper()
	var ok bool
	var got *int64
	err := owner.QueryRow(context.Background(), `
		SELECT r.ok, r.step FROM app.verify_assertion(
		  ROW($1::int, $2::text, $3::uuid, $4::uuid, $5::text, $6::text, $7::text, $8::text, $9::text, $10::bigint, $11::bigint, $12::bytea)::app.assertion,
		  $13, $14::uuid, $15, $16) r`,
		a.V, a.Kid, a.AID, a.Sub, a.AMR, a.CV, a.Aud, a.Purpose, a.Ctx, a.Iat, a.Exp, a.MAC,
		purpose, sub, ctx, step).Scan(&ok, &got)
	if err != nil {
		t.Fatal(err)
	}
	return ok, got
}

func TestTheDatabaseAcceptsWhatGoSigns(t *testing.T) {
	d := testdb.New(t)
	owner := d.Owner(t)
	ctx := context.Background()
	key := bytes.Repeat([]byte{0x5a}, 32) // synthetic (design §9.4: tests use a synthetic key)
	if _, err := owner.Exec(ctx, `INSERT INTO app.security_parameters (key, value, approved_on, approval)
		VALUES ('assertion_max_seconds', 120, current_date, 'synthetic test value')`); err != nil {
		t.Fatal(err)
	}
	if _, err := owner.Exec(ctx, `SELECT app.install_assertion_key('gotest', $1)`, key); err != nil {
		t.Fatal(err)
	}
	s, err := New("gotest", key, 60*time.Second)
	if err != nil {
		t.Fatal(err)
	}

	p, _ := newPrincipal(userA, AMRPassword, "3", PurposeSignIn, "-")
	a, err := s.sign(p)
	if err != nil {
		t.Fatal(err)
	}
	tampered := a
	tampered.MAC = append([]byte(nil), a.MAC...)
	tampered.MAC[0] ^= 1
	if ok, _ := verify(t, owner, tampered, PurposeSignIn, userA, "-", false); ok {
		t.Fatal("a tampered MAC was accepted")
	}
	if ok, _ := verify(t, owner, a, PurposeReauth, userA, "-", false); ok {
		t.Fatal("an assertion was accepted for another purpose")
	}
	if ok, _ := verify(t, owner, a, PurposeSignIn, "00000000-0000-7000-8000-0000000000b1", "-", false); ok {
		t.Fatal("an assertion was accepted for another subject")
	}
	if ok, _ := verify(t, owner, a, PurposeSignIn, userA, "-", false); !ok {
		t.Fatal("the database refused a Go-signed assertion")
	}
	if ok, _ := verify(t, owner, a, PurposeSignIn, userA, "-", false); ok {
		t.Fatal("a replay was accepted")
	}

	// A TOTP purpose: the database parses the step out of "<ctx>:<step>".
	p, _ = newPrincipal(userA, AMRTOTP, "4", PurposeTwoStep, sessionID+":59999999")
	a, _ = s.sign(p)
	ok, step := verify(t, owner, a, PurposeTwoStep, userA, sessionID, true)
	if !ok || step == nil || *step != 59999999 {
		t.Fatalf("two-step assertion: ok=%v step=%v", ok, step)
	}

	// A Go-computed Google context links in SQL terms.
	p, _ = newPrincipal(userA, AMRGoogle, "-", PurposeLinkGoogle, GoogleCtx("https://accounts.google.com", "google-subject-a"))
	a, _ = s.sign(p)
	var sqlCtx string
	if err := owner.QueryRow(ctx, `SELECT app.google_ctx('https://accounts.google.com', 'google-subject-a')`).Scan(&sqlCtx); err != nil {
		t.Fatal(err)
	}
	if ok, _ := verify(t, owner, a, PurposeLinkGoogle, userA, sqlCtx, false); !ok {
		t.Fatal("the database refused a Go-signed link_google assertion")
	}

	// A lifetime above assertion_max_seconds is refused by the database.
	long, _ := New("gotest", key, 121*time.Second)
	p, _ = newPrincipal(userA, AMRPassword, "3", PurposeSignIn, "-")
	a, _ = long.sign(p)
	if ok, _ := verify(t, owner, a, PurposeSignIn, userA, "-", false); ok {
		t.Fatal("the database accepted a lifetime above assertion_max_seconds")
	}
}
