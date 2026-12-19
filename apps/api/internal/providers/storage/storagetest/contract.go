// Package storagetest is the contract every storage.Storage adapter must pass.
// The local filesystem adapter runs it in CI; the S3 adapter runs it against a
// test bucket.
package storagetest

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// Uploader performs the browser's direct upload to a pre-signed URL.
type Uploader func(t *testing.T, p storage.Presigned, body []byte) error

// Factory builds a fresh, empty storage and its uploader.
type Factory func(t *testing.T) (storage.Storage, Uploader)

const tenant = "0193a1b2-0000-7000-8000-000000000001"

func key(t *testing.T, file string) storage.Key {
	t.Helper()
	k, err := storage.QuarantineKey(tenant, "employee_document", file)
	if err != nil {
		t.Fatal(err)
	}
	return k
}

// Run runs the contract.
func Run(t *testing.T, newStorage Factory) {
	ctx := context.Background()
	body := []byte("%PDF-1.7 contract test body")
	sum := sha256.Sum256(body)
	put := func(k storage.Key) storage.PutRequest {
		return storage.PutRequest{Key: k, ContentType: "application/pdf", Size: int64(len(body)), SHA256: sum, TTL: 5 * time.Minute}
	}

	t.Run("an upload through the pre-signed URL creates exactly that object", func(t *testing.T) {
		s, up := newStorage(t)
		k := key(t, "0193a1b2-0000-7000-8000-0000000000f1")
		before := time.Now()
		p, err := s.PresignPut(ctx, put(k))
		if err != nil {
			t.Fatal(err)
		}
		if p.Method != "PUT" || p.URL == "" || !p.ExpiresAt.After(before) || p.ExpiresAt.After(before.Add(5*time.Minute+time.Minute)) {
			t.Fatalf("presigned = %+v", p)
		}
		if err := up(t, p, body); err != nil {
			t.Fatal(err)
		}
		info, err := s.Head(ctx, k)
		if err != nil {
			t.Fatal(err)
		}
		if info.Size != int64(len(body)) || info.ContentType != "application/pdf" || info.SHA256 != sum {
			t.Fatalf("head = %+v", info)
		}
		r, err := s.Open(ctx, k)
		if err != nil {
			t.Fatal(err)
		}
		got, err := io.ReadAll(r)
		r.Close()
		if err != nil || !bytes.Equal(got, body) {
			t.Fatalf("Open read %q, %v", got, err)
		}
	})

	t.Run("an upload that differs from the declared size or checksum is refused", func(t *testing.T) {
		s, up := newStorage(t)
		k := key(t, "0193a1b2-0000-7000-8000-0000000000f2")
		p, err := s.PresignPut(ctx, put(k))
		if err != nil {
			t.Fatal(err)
		}
		if err := up(t, p, append([]byte{}, body[:len(body)-1]...)); err == nil {
			t.Fatal("a shorter body was accepted")
		}
		tampered := append([]byte{}, body...)
		tampered[0] = 'X'
		if err := up(t, p, tampered); err == nil {
			t.Fatal("a body with another checksum was accepted")
		}
		if _, err := s.Head(ctx, k); !errors.Is(err, storage.ErrNotFound) {
			t.Fatalf("Head after refused uploads = %v, want ErrNotFound", err)
		}
	})

	t.Run("invalid requests are refused", func(t *testing.T) {
		s, _ := newStorage(t)
		k := key(t, "0193a1b2-0000-7000-8000-0000000000f3")
		for name, r := range map[string]storage.PutRequest{
			"zero key":      {ContentType: "application/pdf", Size: 1, SHA256: sum, TTL: time.Minute},
			"no type":       {Key: k, Size: 1, SHA256: sum, TTL: time.Minute},
			"type injected": {Key: k, ContentType: "application/pdf\r\nx-amz-acl: public-read", Size: 1, SHA256: sum, TTL: time.Minute},
			"empty":         {Key: k, ContentType: "application/pdf", Size: 0, SHA256: sum, TTL: time.Minute},
			"no TTL":        {Key: k, ContentType: "application/pdf", Size: 1, SHA256: sum},
		} {
			if _, err := s.PresignPut(ctx, r); !errors.Is(err, storage.ErrInvalidRequest) {
				t.Errorf("%s: PresignPut = %v, want ErrInvalidRequest", name, err)
			}
		}
		if _, err := s.PresignGet(ctx, k, 0, "x.pdf"); !errors.Is(err, storage.ErrInvalidRequest) {
			t.Errorf("PresignGet without TTL = %v", err)
		}
	})

	t.Run("download links exist only for existing objects", func(t *testing.T) {
		s, up := newStorage(t)
		k := key(t, "0193a1b2-0000-7000-8000-0000000000f4")
		if _, err := s.PresignGet(ctx, k, time.Minute, "x.pdf"); !errors.Is(err, storage.ErrNotFound) {
			t.Fatalf("PresignGet on a missing object = %v, want ErrNotFound", err)
		}
		p, _ := s.PresignPut(ctx, put(k))
		if err := up(t, p, body); err != nil {
			t.Fatal(err)
		}
		g, err := s.PresignGet(ctx, k, time.Minute, "report \"final\".pdf")
		if err != nil {
			t.Fatal(err)
		}
		if g.Method != "GET" || g.URL == "" {
			t.Fatalf("presigned get = %+v", g)
		}
	})

	t.Run("a server-side write stores exactly that object (exports, Z-09a)", func(t *testing.T) {
		s, _ := newStorage(t)
		csv := []byte("occurred_at,action\n2026-12-20T00:00:00Z,auth.signed_out\n")
		csum := sha256.Sum256(csv)
		k, err := storage.FileKey(tenant, "export", "0193a1b2-0000-7000-8000-0000000000f9")
		if err != nil {
			t.Fatal(err)
		}
		if err := s.Put(ctx, k, "text/csv", int64(len(csv)), csum, bytes.NewReader(csv)); err != nil {
			t.Fatal(err)
		}
		if info, err := s.Head(ctx, k); err != nil || info.Size != int64(len(csv)) || info.ContentType != "text/csv" || info.SHA256 != csum {
			t.Fatalf("head = %+v, %v", info, err)
		}
		r, err := s.Open(ctx, k)
		if err != nil {
			t.Fatal(err)
		}
		got, _ := io.ReadAll(r)
		r.Close()
		if !bytes.Equal(got, csv) {
			t.Fatalf("read %q", got)
		}
		other, _ := storage.FileKey(tenant, "export", "0193a1b2-0000-7000-8000-0000000000fa")
		if err := s.Put(ctx, other, "text/csv", int64(len(csv))+1, csum, bytes.NewReader(csv)); err == nil {
			t.Fatal("a body shorter than its declared size was stored")
		}
		if err := s.Put(ctx, other, "text/csv", int64(len(csv)), sum, bytes.NewReader(csv)); err == nil {
			t.Fatal("a body with another checksum was stored")
		}
		if _, err := s.Head(ctx, other); !errors.Is(err, storage.ErrNotFound) {
			t.Fatalf("a refused write left an object: %v", err)
		}
		if err := s.Put(ctx, storage.Key{}, "text/csv", int64(len(csv)), csum, bytes.NewReader(csv)); !errors.Is(err, storage.ErrInvalidRequest) {
			t.Fatalf("an invalid key = %v, want ErrInvalidRequest", err)
		}
	})

	t.Run("copy, delete and missing objects", func(t *testing.T) {
		s, up := newStorage(t)
		src := key(t, "0193a1b2-0000-7000-8000-0000000000f5")
		dst, err := storage.FileKey(tenant, "employee_document", "0193a1b2-0000-7000-8000-0000000000f5")
		if err != nil {
			t.Fatal(err)
		}
		p, _ := s.PresignPut(ctx, put(src))
		if err := up(t, p, body); err != nil {
			t.Fatal(err)
		}
		if err := s.Copy(ctx, src, dst); err != nil {
			t.Fatal(err)
		}
		if err := s.Delete(ctx, src); err != nil {
			t.Fatal(err)
		}
		if err := s.Delete(ctx, src); err != nil {
			t.Fatalf("Delete must be idempotent: %v", err)
		}
		if _, err := s.Head(ctx, src); !errors.Is(err, storage.ErrNotFound) {
			t.Fatalf("Head on deleted = %v", err)
		}
		if info, err := s.Head(ctx, dst); err != nil || info.SHA256 != sum {
			t.Fatalf("Head on copy = %+v, %v", info, err)
		}
		if err := s.Copy(ctx, src, dst); !errors.Is(err, storage.ErrNotFound) {
			t.Fatalf("Copy from missing = %v, want ErrNotFound", err)
		}
		if _, err := s.Open(ctx, src); !errors.Is(err, storage.ErrNotFound) {
			t.Fatalf("Open missing = %v, want ErrNotFound", err)
		}
	})

	t.Run("copy never crosses companies", func(t *testing.T) {
		s, up := newStorage(t)
		src := key(t, "0193a1b2-0000-7000-8000-0000000000f6")
		other, err := storage.FileKey("0193a1b2-0000-7000-8000-000000000002", "employee_document", "0193a1b2-0000-7000-8000-0000000000f6")
		if err != nil {
			t.Fatal(err)
		}
		p, _ := s.PresignPut(ctx, put(src))
		if err := up(t, p, body); err != nil {
			t.Fatal(err)
		}
		if err := s.Copy(ctx, src, other); !errors.Is(err, storage.ErrInvalidRequest) {
			t.Fatalf("cross-company Copy = %v, want ErrInvalidRequest", err)
		}
	})
}
