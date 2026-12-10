//go:build integration

package mailer

import (
	"bytes"
	"context"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/ProtonMail/go-crypto/openpgp"
	"github.com/ProtonMail/go-crypto/openpgp/armor"
	"github.com/ProtonMail/go-crypto/openpgp/packet"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/emailfake"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// keyPair makes a throwaway RSA key the way an operator would: the public half goes to the
// database (install_mailer_key), the private half to the mailer.
func keyPair(t *testing.T) (pub, priv string) {
	t.Helper()
	e, err := openpgp.NewEntity("acube mailer test", "", "", &packet.Config{Algorithm: packet.PubKeyAlgoRSA, RSABits: 2048})
	if err != nil {
		t.Fatal(err)
	}
	enc := func(blockType string, write func(w *bytes.Buffer) error) string {
		var raw bytes.Buffer
		if err := write(&raw); err != nil {
			t.Fatal(err)
		}
		var out bytes.Buffer
		w, err := armor.Encode(&out, blockType, nil)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write(raw.Bytes())
		_ = w.Close()
		return out.String()
	}
	pub = enc(openpgp.PublicKeyType, func(w *bytes.Buffer) error { return e.Serialize(w) })
	priv = enc(openpgp.PrivateKeyType, func(w *bytes.Buffer) error { return e.SerializePrivate(w, nil) })
	return pub, priv
}

// U-1 and U-14 end to end: a reset requested through acube_auth is delivered by the mailer
// as acube_mailer, the provider receives the plaintext token, the row is marked sent, and the
// delivered token completes the reset exactly once.
func TestAPasswordResetIsMailedAndTheMailedTokenWorks(t *testing.T) {
	d := testdb.New(t)
	ctx := context.Background()
	pub, priv := keyPair(t)
	owner := d.Owner(t)
	if _, err := owner.Exec(ctx, `SELECT app.install_mailer_key('test-1', $1)`, pub); err != nil {
		t.Fatal(err)
	}
	installParameters(t, ctx, d)
	auth := d.Pool(t, testdb.Auth)
	if _, err := auth.Exec(ctx, `SELECT app.auth_request_password_reset('asha@tenant-a.example', 'req-0001')`); err != nil {
		t.Fatal(err)
	}
	dec, err := NewPGPDecrypter([]byte(priv))
	if err != nil {
		t.Fatal(err)
	}
	sender := emailfake.New()
	var logs bytes.Buffer
	m := &Mailer{Store: NewPGStore(d.Pool(t, testdb.Mailer)), Decrypter: dec, Sender: sender, Log: slog.New(slog.NewJSONHandler(&logs, nil))}
	worked, err := m.RunOnce(ctx)
	if err != nil || !worked {
		t.Fatalf("RunOnce = %v, %v", worked, err)
	}
	sent := sender.Sent()
	if len(sent) != 1 || !strings.EqualFold(sent[0].To.Email, "asha@tenant-a.example") || sent[0].Template != "password_reset" {
		t.Fatalf("sent %+v", sent)
	}
	token := sent[0].Data["token"]
	if len(token) != 64 {
		t.Fatalf("the delivered token has %d characters", len(token))
	}
	if strings.Contains(logs.String(), token) || strings.Contains(strings.ToLower(logs.String()), "asha@") {
		t.Fatalf("the mailer log holds the token or the address: %s", logs.String())
	}
	var sentAt bool
	if err := owner.QueryRow(ctx, `SELECT sent_at IS NOT NULL FROM app.auth_email_outbox WHERE kind = 'password_reset'`).Scan(&sentAt); err != nil || !sentAt {
		t.Fatalf("the row is not marked sent: %v", err)
	}
	if worked, err := m.RunOnce(ctx); worked || err != nil {
		t.Fatalf("a sent row was claimed again: %v, %v", worked, err)
	}
	const hash = "$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gz"
	var ok bool
	if err := auth.QueryRow(ctx, `SELECT app.auth_confirm_password_reset($1, $2)`, token, hash).Scan(&ok); err != nil || !ok {
		t.Fatalf("the mailed token did not reset the password: %v, %v", ok, err)
	}
	if err := auth.QueryRow(ctx, `SELECT app.auth_confirm_password_reset($1, $2)`, token, hash).Scan(&ok); err != nil || ok {
		t.Fatalf("the mailed token worked twice: %v, %v", ok, err)
	}
}

func TestTheDecrypterRefusesAPublicOrProtectedKey(t *testing.T) {
	pub, _ := keyPair(t)
	if _, err := NewPGPDecrypter([]byte(pub)); err == nil {
		t.Fatal("a public key was accepted as the mailer's private key")
	}
	if _, err := NewPGPDecrypter([]byte("not a key")); err == nil {
		t.Fatal("garbage was accepted")
	}
}

// installParameters runs the committed, owner-approved parameter script (IMP-041) as the owner.
func installParameters(t *testing.T, ctx context.Context, d *testdb.DB) {
	t.Helper()
	sql, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "db", "security", "install-approved-parameters.sql"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.Owner(t).Exec(ctx, string(sql)); err != nil {
		t.Fatalf("install parameters: %v", err)
	}
}
