// Package scanfake is a scanner for tests. It reports the EICAR test file as
// infected and everything else as clean. It is never wired into a production
// build: it does not detect real malware.
package scanfake

import (
	"bytes"
	"context"
	"fmt"
	"io"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan"
)

// The EICAR signature is assembled at run time so no complete copy sits in source.
var eicar = []byte(`X5O!P%@AP[4\PZX54(P^)7CC)7}$` + `EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`)

// Scanner is the fake.
type Scanner struct{}

// New returns the fake.
func New() Scanner { return Scanner{} }

// Scan implements scan.Scanner.
func (Scanner) Scan(ctx context.Context, r io.Reader, size int64) (scan.Result, error) {
	if err := ctx.Err(); err != nil {
		return scan.Result{}, fmt.Errorf("%w: %v", scan.ErrUnavailable, err)
	}
	b, err := scan.ReadExactly(r, size)
	if err != nil {
		return scan.Result{}, err
	}
	if bytes.Contains(b, eicar) {
		return scan.Result{Verdict: scan.Infected, Signature: "EICAR-Test-File"}, nil
	}
	return scan.Result{Verdict: scan.Clean}, nil
}
