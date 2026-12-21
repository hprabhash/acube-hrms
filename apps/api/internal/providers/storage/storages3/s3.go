// Package storages3 is the production object store (Z-55b, D-35): a private Amazon S3 bucket in
// ap-south-1, reached with Signature Version 4 signed requests (sigv4.go) and no SDK. Uploads go
// from the browser straight to S3 through a pre-signed PUT whose signature covers the content type,
// the exact length and the SHA-256 checksum, so S3 itself refuses any other body. Downloads are
// pre-signed GETs that name the file safely (storage.ContentDisposition). The bucket's own default
// encryption (KMS) applies to every object; credentials come from the ECS task role (credentials.go).
package storages3

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// Config names the bucket. Endpoint is for tests only (a path-style server); production uses the
// bucket's virtual-hosted address in Region.
type Config struct {
	Bucket      string
	Region      string
	Endpoint    string
	HTTP        *http.Client
	Credentials CredentialSource
	Now         func() time.Time
}

// Store is a storage.Storage on one S3 bucket.
type Store struct{ c Config }

var _ storage.Storage = (*Store)(nil)

// New checks the configuration and returns the store.
func New(c Config) (*Store, error) {
	if c.Bucket == "" || c.Region == "" || c.Credentials == nil {
		return nil, errors.New("storages3: bucket, region and credentials are required")
	}
	if c.HTTP == nil {
		c.HTTP = &http.Client{Timeout: 60 * time.Second}
	}
	if c.Now == nil {
		c.Now = time.Now
	}
	return &Store{c: c}, nil
}

func (s *Store) objectURL(k storage.Key) *url.URL {
	if s.c.Endpoint != "" {
		u, _ := url.Parse(strings.TrimRight(s.c.Endpoint, "/") + "/" + s.c.Bucket + "/" + k.String())
		return u
	}
	return &url.URL{Scheme: "https", Host: s.c.Bucket + ".s3." + s.c.Region + ".amazonaws.com", Path: "/" + k.String()}
}

func checksum(sum [32]byte) string { return base64.StdEncoding.EncodeToString(sum[:]) }

// PresignPut returns the browser's upload URL; S3 refuses a body of another length or checksum.
func (s *Store) PresignPut(ctx context.Context, r storage.PutRequest) (storage.Presigned, error) {
	if err := r.Validate(); err != nil {
		return storage.Presigned{}, err
	}
	creds, err := s.c.Credentials.Retrieve(ctx)
	if err != nil {
		return storage.Presigned{}, err
	}
	u := s.objectURL(r.Key)
	now := s.c.Now()
	headers := map[string]string{
		"host":                  u.Host,
		"content-type":          r.ContentType,
		"content-length":        strconv.FormatInt(r.Size, 10),
		"x-amz-checksum-sha256": checksum(r.SHA256),
	}
	signed := presign(creds, s.c.Region, http.MethodPut, u, headers, r.TTL, now)
	return storage.Presigned{
		Method:    http.MethodPut,
		URL:       signed.String(),
		Headers:   map[string]string{"Content-Type": r.ContentType, "x-amz-checksum-sha256": checksum(r.SHA256)},
		ExpiresAt: now.Add(r.TTL),
	}, nil
}

// PresignGet returns a download URL for an existing object, served as an attachment named safely.
func (s *Store) PresignGet(ctx context.Context, k storage.Key, ttl time.Duration, downloadName string) (storage.Presigned, error) {
	if !k.Valid() || ttl <= 0 {
		return storage.Presigned{}, fmt.Errorf("%w: key or TTL", storage.ErrInvalidRequest)
	}
	if _, err := s.Head(ctx, k); err != nil {
		return storage.Presigned{}, err
	}
	creds, err := s.c.Credentials.Retrieve(ctx)
	if err != nil {
		return storage.Presigned{}, err
	}
	u := s.objectURL(k)
	q := u.Query()
	q.Set("response-content-disposition", storage.ContentDisposition(downloadName))
	q.Set("response-cache-control", "private, no-store")
	u.RawQuery = q.Encode()
	now := s.c.Now()
	signed := presign(creds, s.c.Region, http.MethodGet, u, map[string]string{"host": u.Host}, ttl, now)
	return storage.Presigned{Method: http.MethodGet, URL: signed.String(), ExpiresAt: now.Add(ttl)}, nil
}

// Head describes an object; its SHA-256 is the checksum S3 kept from the upload.
func (s *Store) Head(ctx context.Context, k storage.Key) (storage.ObjectInfo, error) {
	if !k.Valid() {
		return storage.ObjectInfo{}, fmt.Errorf("%w: key", storage.ErrInvalidRequest)
	}
	resp, err := s.do(ctx, http.MethodHead, s.objectURL(k), nil, -1, emptySHA256, map[string]string{"x-amz-checksum-mode": "ENABLED"})
	if err != nil {
		return storage.ObjectInfo{}, err
	}
	resp.Body.Close()
	info := storage.ObjectInfo{Key: k, Size: resp.ContentLength, ContentType: resp.Header.Get("Content-Type")}
	raw, err := base64.StdEncoding.DecodeString(resp.Header.Get("x-amz-checksum-sha256"))
	if err != nil || len(raw) != 32 {
		return storage.ObjectInfo{}, errors.New("storages3: the object has no SHA-256 checksum")
	}
	copy(info.SHA256[:], raw)
	return info, nil
}

// Open streams an object; the caller closes it.
func (s *Store) Open(ctx context.Context, k storage.Key) (io.ReadCloser, error) {
	if !k.Valid() {
		return nil, fmt.Errorf("%w: key", storage.ErrInvalidRequest)
	}
	resp, err := s.do(ctx, http.MethodGet, s.objectURL(k), nil, -1, emptySHA256, nil)
	if err != nil {
		return nil, err
	}
	return resp.Body, nil
}

// Copy copies an object within one company, keeping its SHA-256 checksum.
func (s *Store) Copy(ctx context.Context, src, dst storage.Key) error {
	if err := storage.CheckCopy(src, dst); err != nil {
		return err
	}
	source := "/" + s.c.Bucket + "/" + uriEncode(src.String(), true)
	resp, err := s.do(ctx, http.MethodPut, s.objectURL(dst), nil, 0, emptySHA256,
		map[string]string{"x-amz-copy-source": source, "x-amz-checksum-algorithm": "SHA256"})
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	// CopyObject can answer 200 and still fail; the error is then in the body.
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
	if bytes.Contains(body, []byte("<Error>")) {
		return fmt.Errorf("%w: copy failed", storage.ErrUnavailable)
	}
	return nil
}

// Delete removes an object; a missing object is not an error.
func (s *Store) Delete(ctx context.Context, k storage.Key) error {
	if !k.Valid() {
		return fmt.Errorf("%w: key", storage.ErrInvalidRequest)
	}
	resp, err := s.do(ctx, http.MethodDelete, s.objectURL(k), nil, -1, emptySHA256, nil)
	if errors.Is(err, storage.ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	resp.Body.Close()
	return nil
}

// Put stores a server-side write after checking its length and checksum here; S3 checks the
// checksum again, so nothing else is stored.
func (s *Store) Put(ctx context.Context, k storage.Key, contentType string, size int64, sum [32]byte, body io.Reader) error {
	if !k.Valid() || size <= 0 || contentType == "" || strings.ContainsAny(contentType, "\r\n") {
		return fmt.Errorf("%w: key, size or content type", storage.ErrInvalidRequest)
	}
	b, err := io.ReadAll(io.LimitReader(body, size+1))
	if err != nil {
		return err
	}
	if int64(len(b)) != size {
		return errors.New("storages3: the body differs from its declared size")
	}
	if sha256.Sum256(b) != sum {
		return errors.New("storages3: the body differs from its declared checksum")
	}
	resp, err := s.do(ctx, http.MethodPut, s.objectURL(k), b, size, hex.EncodeToString(sum[:]),
		map[string]string{"Content-Type": contentType, "x-amz-checksum-sha256": checksum(sum)})
	if err != nil {
		return err
	}
	resp.Body.Close()
	return nil
}

// do sends one signed request. A 404 is storage.ErrNotFound; a network failure, a 5xx or a 503
// SlowDown is storage.ErrUnavailable; any other failure is an error that names only the status.
func (s *Store) do(ctx context.Context, method string, u *url.URL, body []byte, length int64, payload string, headers map[string]string) (*http.Response, error) {
	creds, err := s.c.Credentials.Retrieve(ctx)
	if err != nil {
		return nil, err
	}
	var rd io.Reader
	if body != nil {
		rd = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, u.String(), rd)
	if err != nil {
		return nil, err
	}
	if length >= 0 {
		req.ContentLength = length
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	sign(creds, s.c.Region, req, payload, s.c.Now())
	resp, err := s.c.HTTP.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: %s %s", storage.ErrUnavailable, method, "request failed")
	}
	switch {
	case resp.StatusCode == http.StatusNotFound:
		resp.Body.Close()
		return nil, storage.ErrNotFound
	case resp.StatusCode >= 500:
		resp.Body.Close()
		return nil, fmt.Errorf("%w: S3 answered %d", storage.ErrUnavailable, resp.StatusCode)
	case resp.StatusCode >= 300:
		resp.Body.Close()
		return nil, fmt.Errorf("storages3: S3 answered %d to %s", resp.StatusCode, method)
	}
	return resp, nil
}
