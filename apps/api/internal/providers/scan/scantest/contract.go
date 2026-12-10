// Package scantest is the contract every scan.Scanner adapter must pass.
package scantest

import (
	"bytes"
	"context"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan"
)

// EICAR is the industry-standard anti-malware test file. It is harmless.
// It is assembled at run time so the repository holds no complete copy of it,
// which keeps local anti-malware tools from quarantining the source file.
func EICAR() []byte {
	return []byte(`X5O!P%@AP[4\PZX54(P^)7CC)7}$` + `EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`)
}

// Factory builds a fresh scanner.
type Factory func(t *testing.T) scan.Scanner

// Run runs the contract.
func Run(t *testing.T, newScanner Factory) {
	t.Run("a clean file is clean", func(t *testing.T) {
		s := newScanner(t)
		b := []byte("%PDF-1.7 harmless")
		r, err := s.Scan(context.Background(), bytes.NewReader(b), int64(len(b)))
		if err != nil || r.Verdict != scan.Clean {
			t.Fatalf("Scan = %+v, %v", r, err)
		}
	})
	t.Run("the EICAR test file is infected", func(t *testing.T) {
		s := newScanner(t)
		b := EICAR()
		r, err := s.Scan(context.Background(), bytes.NewReader(b), int64(len(b)))
		if err != nil || r.Verdict != scan.Infected || r.Signature == "" {
			t.Fatalf("Scan = %+v, %v", r, err)
		}
	})
	t.Run("a cancelled scan returns an error, never a verdict", func(t *testing.T) {
		s := newScanner(t)
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		b := []byte("%PDF-1.7")
		if r, err := s.Scan(ctx, bytes.NewReader(b), int64(len(b))); err == nil {
			t.Fatalf("Scan returned %+v with a cancelled context", r)
		}
	})
	t.Run("a size that does not match the body is an error", func(t *testing.T) {
		s := newScanner(t)
		b := []byte("%PDF-1.7")
		if r, err := s.Scan(context.Background(), bytes.NewReader(b), int64(len(b))+1); err == nil {
			t.Fatalf("Scan returned %+v for a truncated body", r)
		}
	})
}
