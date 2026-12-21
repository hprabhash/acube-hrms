package clamav_test

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan/clamav"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan/scantest"
)

// fakeClamd speaks clamd's INSTREAM protocol: "zINSTREAM\0", then chunks of a 4-byte big-endian
// length and data, ended by a zero length. It answers with reply(stream) and records what it read.
func fakeClamd(t *testing.T, reply func(stream []byte) string) string {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = l.Close() })
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				r := bufio.NewReader(c)
				cmd, err := r.ReadString(0)
				if err != nil || cmd != "zINSTREAM\x00" {
					_, _ = c.Write([]byte("UNKNOWN COMMAND\x00"))
					return
				}
				var stream bytes.Buffer
				for {
					var n uint32
					if err := binary.Read(r, binary.BigEndian, &n); err != nil {
						return
					}
					if n == 0 {
						break
					}
					if _, err := io.CopyN(&stream, r, int64(n)); err != nil {
						return
					}
				}
				_, _ = c.Write([]byte(reply(stream.Bytes()) + "\x00"))
			}(c)
		}
	}()
	return l.Addr().String()
}

func eicarAware(stream []byte) string {
	if bytes.Contains(stream, scantest.EICAR()) {
		return "stream: Win.Test.EICAR_HDB-1 FOUND"
	}
	return "stream: OK"
}

func TestClamAVPassesTheContract(t *testing.T) {
	addr := fakeClamd(t, eicarAware)
	scantest.Run(t, func(t *testing.T) scan.Scanner { return clamav.New(addr, 5*time.Second) })
}

func TestTheSignatureIsReported(t *testing.T) {
	s := clamav.New(fakeClamd(t, eicarAware), 5*time.Second)
	b := scantest.EICAR()
	r, err := s.Scan(context.Background(), bytes.NewReader(b), int64(len(b)))
	if err != nil || r.Verdict != scan.Infected || r.Signature != "Win.Test.EICAR_HDB-1" {
		t.Fatalf("Scan = %+v, %v", r, err)
	}
}

func TestALargeFileIsStreamedInChunks(t *testing.T) {
	var got int
	s := clamav.New(fakeClamd(t, func(stream []byte) string { got = len(stream); return "stream: OK" }), 5*time.Second)
	b := bytes.Repeat([]byte("a"), 300_000)
	if r, err := s.Scan(context.Background(), bytes.NewReader(b), int64(len(b))); err != nil || r.Verdict != scan.Clean || got != len(b) {
		t.Fatalf("Scan = %+v, %v; clamd read %d bytes", r, err, got)
	}
}

// Anything but a clear verdict is unavailable, never clean: the file stays quarantined.
func TestAnUnclearAnswerIsUnavailableNeverClean(t *testing.T) {
	for _, reply := range []string{"INSTREAM size limit exceeded. ERROR", "stream: Can't allocate memory ERROR", "something else", ""} {
		s := clamav.New(fakeClamd(t, func([]byte) string { return reply }), 5*time.Second)
		b := []byte("%PDF-1.7")
		r, err := s.Scan(context.Background(), bytes.NewReader(b), int64(len(b)))
		if !errors.Is(err, scan.ErrUnavailable) || r.Verdict == scan.Clean {
			t.Fatalf("%q: Scan = %+v, %v", reply, r, err)
		}
	}
}

func TestNoDaemonIsUnavailable(t *testing.T) {
	l, _ := net.Listen("tcp", "127.0.0.1:0")
	addr := l.Addr().String()
	_ = l.Close()
	s := clamav.New(addr, time.Second)
	b := []byte("%PDF-1.7")
	if _, err := s.Scan(context.Background(), bytes.NewReader(b), int64(len(b))); !errors.Is(err, scan.ErrUnavailable) || strings.Contains(err.Error(), "PDF") {
		t.Fatalf("err = %v", err)
	}
}
