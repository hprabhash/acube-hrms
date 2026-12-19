//go:build integration

package authn

import (
	"context"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/password"
)

// KL-46 (Z-04): a correct password over a hash weaker than the current parameters signs in and
// the hash is replaced with one at the current parameters. The person stays signed in elsewhere:
// the credential version does not move and no session is revoked. A wrong password changes nothing.
func TestSignInStoresAStrongerHash(t *testing.T) {
	e := newEnv(t)
	weak, err := password.Params{MemoryKiB: 512, Iterations: 1, Parallelism: 1}.Hash(goodPass)
	if err != nil {
		t.Fatal(err)
	}
	e.exec(`UPDATE password_credentials SET password_hash = $1 WHERE user_id = $2`, weak, userA1)
	// Another device, signed in before (written directly: a sign-in here would already rehash).
	other := strings.Repeat("e", 64)
	e.exec(`INSERT INTO sessions (tenant_id, user_id, token_hash, idle_expires_at, absolute_expires_at)
		VALUES ($1, $2, sha256(convert_to($3, 'UTF8')), now() + interval '1 hour', now() + interval '2 hours')`, tenantA, userA1, other)
	epoch := e.count(`SELECT set_epoch::int FROM password_credentials WHERE user_id = $1`, userA1)

	if w := e.signIn("asha@tenant-a.example", "Wrong-Horse-Battery-9"); w.Code != 401 {
		t.Fatalf("wrong password: %d", w.Code)
	}
	if e.count(`SELECT count(*) FROM password_credentials WHERE user_id = $1 AND password_hash = $2`, userA1, weak) != 1 {
		t.Fatal("a wrong password replaced the hash")
	}

	if w := e.signIn("asha@tenant-a.example", goodPass); w.Code != 200 {
		t.Fatalf("sign-in: %d %s", w.Code, w.Body.String())
	}
	var stored string
	if err := e.d.Owner(t).QueryRow(context.Background(), `SELECT password_hash FROM password_credentials WHERE user_id = $1`, userA1).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(stored, "$argon2id$v=19$m=1024,t=1,p=1$") {
		t.Fatalf("not rehashed: %s", stored)
	}
	if ok, again, err := password.Verify(stored, goodPass, fastParams); err != nil || !ok || again {
		t.Fatalf("the new hash: ok %v again %v err %v", ok, again, err)
	}
	if e.count(`SELECT set_epoch::int FROM password_credentials WHERE user_id = $1`, userA1) != epoch {
		t.Fatal("the credential version moved")
	}
	if e.count(`SELECT count(*) FROM sessions WHERE user_id = $1 AND token_hash = sha256(convert_to($2, 'UTF8')) AND revoked_at IS NULL`, userA1, other) != 1 {
		t.Fatal("the other session was revoked")
	}
	if e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.password_rehashed' AND entity_id = $1`, userA1) != 1 {
		t.Fatal("not audited")
	}
	// The next sign-in needs no rehash.
	if w := e.signIn("asha@tenant-a.example", goodPass); w.Code != 200 {
		t.Fatalf("next sign-in: %d", w.Code)
	}
	if e.count(`SELECT count(*) FROM audit_events WHERE action = 'auth.password_rehashed' AND entity_id = $1`, userA1) != 1 {
		t.Fatal("rehashed twice")
	}
}
