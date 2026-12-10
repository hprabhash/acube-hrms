// Package scan is ACUBE's contract for malware scanning of uploads (D8).
//
// A file stays in quarantine until a scanner returns Clean. Any error, timeout or
// cancellation is not a verdict: the file stays quarantined and the scan is
// retried, so a scanner outage can never release an unscanned file
// (docs/architecture/OBJECT_STORAGE.md). Vendor types never leave the adapter.
package scan

import (
	"context"
	"errors"
	"io"
)

// ErrUnavailable is returned when the scanner cannot give a verdict.
var ErrUnavailable = errors.New("scan: scanner unavailable")

// Verdict is the scanner's answer.
type Verdict string

const (
	Clean    Verdict = "clean"
	Infected Verdict = "infected"
)

// Result is a verdict with the matched signature, if any.
type Result struct {
	Verdict   Verdict
	Signature string
}

// Scanner scans exactly size bytes from r.
type Scanner interface {
	Scan(ctx context.Context, r io.Reader, size int64) (Result, error)
}

// ReadExactly reads the whole body and fails unless it is exactly size bytes.
// Adapters use it so a truncated or oversized stream is never given a verdict.
func ReadExactly(r io.Reader, size int64) ([]byte, error) {
	if size < 0 {
		return nil, errors.New("scan: negative size")
	}
	b, err := io.ReadAll(io.LimitReader(r, size+1))
	if err != nil {
		return nil, err
	}
	if int64(len(b)) != size {
		return nil, errors.New("scan: body size differs from the declared size")
	}
	return b, nil
}
