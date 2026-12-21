// Package clamav is the production malware scanner (Z-55b, D-35): it streams an upload to a clamd
// daemon over TCP with clamd's INSTREAM command and reads its verdict. Anything but a clear "OK" or
// "<signature> FOUND" is scan.ErrUnavailable, never clean, so the file stays quarantined and the
// scan is retried. Nothing about the file's content is logged or returned in an error.
package clamav

import (
	"bufio"
	"context"
	"encoding/binary"
	"fmt"
	"net"
	"strings"
	"time"

	"io"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan"
)

// chunk is the INSTREAM chunk size; clamd's StreamMaxLength still bounds the whole stream.
const chunk = 64 * 1024

// Scanner scans through the clamd daemon at addr (host:port).
type Scanner struct {
	addr    string
	timeout time.Duration
}

// New returns a scanner for the clamd at addr; timeout bounds one whole scan.
func New(addr string, timeout time.Duration) *Scanner {
	return &Scanner{addr: addr, timeout: timeout}
}

var _ scan.Scanner = (*Scanner)(nil)

// Scan reads exactly size bytes from r and asks clamd for a verdict.
func (s *Scanner) Scan(ctx context.Context, r io.Reader, size int64) (scan.Result, error) {
	if err := ctx.Err(); err != nil {
		return scan.Result{}, err
	}
	body, err := scan.ReadExactly(r, size)
	if err != nil {
		return scan.Result{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, s.timeout)
	defer cancel()
	var d net.Dialer
	conn, err := d.DialContext(ctx, "tcp", s.addr)
	if err != nil {
		return scan.Result{}, fmt.Errorf("%w: clamd is not reachable", scan.ErrUnavailable)
	}
	defer conn.Close()
	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
	}
	stop := context.AfterFunc(ctx, func() { _ = conn.SetDeadline(time.Now()) })
	defer stop()

	w := bufio.NewWriter(conn)
	if _, err := w.WriteString("zINSTREAM\x00"); err != nil {
		return scan.Result{}, unavailable(ctx)
	}
	var head [4]byte
	for off := 0; off < len(body); off += chunk {
		part := body[off:min(off+chunk, len(body))]
		binary.BigEndian.PutUint32(head[:], uint32(len(part)))
		if _, err := w.Write(head[:]); err != nil {
			return scan.Result{}, unavailable(ctx)
		}
		if _, err := w.Write(part); err != nil {
			return scan.Result{}, unavailable(ctx)
		}
	}
	binary.BigEndian.PutUint32(head[:], 0)
	if _, err := w.Write(head[:]); err != nil {
		return scan.Result{}, unavailable(ctx)
	}
	if err := w.Flush(); err != nil {
		return scan.Result{}, unavailable(ctx)
	}
	reply, err := bufio.NewReader(io.LimitReader(conn, 1024)).ReadString(0)
	if err != nil && reply == "" {
		return scan.Result{}, unavailable(ctx)
	}
	return verdict(strings.TrimRight(reply, "\x00\n"))
}

// verdict reads clamd's answer: "stream: OK" or "stream: <signature> FOUND"; anything else,
// including "... ERROR" (for example the size limit), is unavailable.
func verdict(reply string) (scan.Result, error) {
	rest, ok := strings.CutPrefix(reply, "stream: ")
	switch {
	case ok && rest == "OK":
		return scan.Result{Verdict: scan.Clean}, nil
	case ok && strings.HasSuffix(rest, " FOUND"):
		sig := strings.TrimSpace(strings.TrimSuffix(rest, " FOUND"))
		if sig == "" || strings.ContainsAny(sig, "\r\n") || len(sig) > 200 {
			return scan.Result{}, fmt.Errorf("%w: clamd's answer was not understood", scan.ErrUnavailable)
		}
		return scan.Result{Verdict: scan.Infected, Signature: sig}, nil
	default:
		return scan.Result{}, fmt.Errorf("%w: clamd did not give a verdict", scan.ErrUnavailable)
	}
}

func unavailable(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return fmt.Errorf("%w: %w", scan.ErrUnavailable, err)
	}
	return fmt.Errorf("%w: clamd connection failed", scan.ErrUnavailable)
}
