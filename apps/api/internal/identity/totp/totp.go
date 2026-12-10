// Package totp verifies authenticator codes: RFC 6238 with HMAC-SHA-1, a 30-second period and
// 6 digits, accepting the current time step and one either side (BR-SEC-TOTP, owner, 2026-12-10).
// Replay protection (one use per step) and the lock after wrong codes are the database's.
package totp

import (
	"crypto/hmac"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/binary"
	"fmt"
	"time"
)

const (
	// Period is the time step in seconds.
	Period = 30
	// Digits is the code length.
	Digits = 6
	// Drift is how many steps either side of the current one are accepted.
	Drift = 1
)

// Code is the RFC 4226 HOTP value for one time step.
func Code(secret []byte, step int64) string {
	m := hmac.New(sha1.New, secret)
	_ = binary.Write(m, binary.BigEndian, uint64(step))
	sum := m.Sum(nil)
	off := sum[len(sum)-1] & 0x0f
	v := binary.BigEndian.Uint32(sum[off:off+4]) & 0x7fffffff
	return fmt.Sprintf("%06d", v%1_000_000)
}

// Verify reports whether code is valid at now, and for which step. Every candidate step is
// computed and compared in constant time, so timing does not reveal which one matched.
func Verify(secret []byte, code string, now time.Time) (int64, bool) {
	if len(secret) == 0 || !sixDigits(code) {
		return 0, false
	}
	cur := Step(now)
	var step int64
	found := 0
	for d := int64(-Drift); d <= Drift; d++ {
		eq := subtle.ConstantTimeCompare([]byte(Code(secret, cur+d)), []byte(code))
		if eq == 1 && found == 0 {
			step, found = cur+d, 1
		}
	}
	return step, found == 1
}

func sixDigits(s string) bool {
	if len(s) != Digits {
		return false
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	return true
}

// Step is the RFC 6238 time step containing t, by floor division (correct before 1970 too).
func Step(t time.Time) int64 {
	u := t.Unix()
	s := u / Period
	if u%Period < 0 {
		s--
	}
	return s
}
