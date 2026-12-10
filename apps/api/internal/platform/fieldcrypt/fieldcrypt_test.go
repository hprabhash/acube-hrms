package fieldcrypt

import (
	"bytes"
	"errors"
	"testing"
)

func kek(t *testing.T, id string, b byte) *Local {
	t.Helper()
	k, err := NewLocal(id, bytes.Repeat([]byte{b}, 32))
	if err != nil {
		t.Fatal(err)
	}
	return k
}

func TestSealAndOpen(t *testing.T) {
	c := New(kek(t, "dev1", 0x41))
	ct, err := c.Seal([]byte("totp:user-a1"), []byte("JBSWY3DPEHPK3PXP"))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(ct, []byte("JBSWY3DPEHPK3PXP")) || ct[0] != version1 {
		t.Fatalf("ciphertext %x", ct)
	}
	pt, err := c.Open([]byte("totp:user-a1"), ct)
	if err != nil || string(pt) != "JBSWY3DPEHPK3PXP" {
		t.Fatalf("open: %q %v", pt, err)
	}
	again, _ := c.Seal([]byte("totp:user-a1"), []byte("JBSWY3DPEHPK3PXP"))
	if bytes.Equal(ct, again) {
		t.Fatal("two seals of one value are identical: nonce or data key reused")
	}
}

// The associated data binds a value to its owner: a secret copied to another user's row does
// not open.
func TestTheContextIsBound(t *testing.T) {
	c := New(kek(t, "dev1", 0x41))
	ct, _ := c.Seal([]byte("totp:user-a1"), []byte("secret"))
	if _, err := c.Open([]byte("totp:user-b1"), ct); !errors.Is(err, ErrOpen) {
		t.Fatalf("another context opened it: %v", err)
	}
}

func TestTamperingIsDetected(t *testing.T) {
	c := New(kek(t, "dev1", 0x41))
	ct, _ := c.Seal([]byte("ctx"), []byte("secret"))
	for i := range ct {
		bad := bytes.Clone(ct)
		bad[i] ^= 0x01
		if _, err := c.Open([]byte("ctx"), bad); err == nil {
			t.Fatalf("a flipped byte at %d still opened", i)
		}
	}
	for _, bad := range [][]byte{nil, {}, ct[:1], ct[:len(ct)-1], append(bytes.Clone(ct), 0)} {
		if _, err := c.Open([]byte("ctx"), bad); err == nil {
			t.Fatalf("malformed %x opened", bad)
		}
	}
}

// Rotation (SECURITY_CONTROLS 7.1): a new KEK version becomes current; older versions still
// open what they sealed; a retired or unknown version does not.
func TestKEKRotation(t *testing.T) {
	old := kek(t, "dev1", 0x41)
	ct, _ := New(old).Seal([]byte("ctx"), []byte("secret"))
	rotated := kek(t, "dev2", 0x42)
	if err := rotated.AddOld("dev1", bytes.Repeat([]byte{0x41}, 32)); err != nil {
		t.Fatal(err)
	}
	c := New(rotated)
	if pt, err := c.Open([]byte("ctx"), ct); err != nil || string(pt) != "secret" {
		t.Fatalf("an old version no longer opens: %v", err)
	}
	fresh, _ := c.Seal([]byte("ctx"), []byte("secret"))
	if id, err := KEKID(fresh); err != nil || id != "dev2" {
		t.Fatalf("new values use %q, %v", id, err)
	}
	if _, err := New(kek(t, "dev3", 0x43)).Open([]byte("ctx"), ct); !errors.Is(err, ErrOpen) {
		t.Fatalf("an unknown version opened: %v", err)
	}
}

func TestKEKsAreValidated(t *testing.T) {
	for name, tc := range map[string]struct {
		id  string
		key []byte
	}{
		"short key": {"dev1", make([]byte, 16)}, "long key": {"dev1", make([]byte, 33)},
		"empty id": {"", make([]byte, 32)}, "long id": {string(bytes.Repeat([]byte("x"), 65)), make([]byte, 32)},
		"id with a space": {"dev 1", make([]byte, 32)},
	} {
		if _, err := NewLocal(tc.id, tc.key); err == nil {
			t.Errorf("%s accepted", name)
		}
	}
	k := kek(t, "dev1", 0x41)
	if err := k.AddOld("dev1", make([]byte, 32)); err == nil {
		t.Error("a second key with the current ID was accepted")
	}
}

// Keys never reach logs or formatted output.
func TestKeysAreNotPrintable(t *testing.T) {
	k := kek(t, "dev1", 0x41)
	for _, s := range []string{k.String(), k.GoString()} {
		if bytes.Contains([]byte(s), []byte("AAAA")) || bytes.Contains([]byte(s), bytes.Repeat([]byte{0x41}, 4)) {
			t.Fatalf("key material in %q", s)
		}
	}
}
