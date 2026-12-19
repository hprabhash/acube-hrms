// Package storagelocal is the filesystem storage adapter for local development
// and tests (ADR-010). It behaves like a private bucket: objects are reached only
// through pre-signed URLs, which are HMAC-SHA256 signatures over the method, key,
// expiry and (for uploads) content type, size and checksum. Its HTTP handler
// verifies them.
//
// Each object is one file: a JSON metadata line, then the data. It is written to
// a temporary file and renamed into place once, so metadata and data change
// together (CX-P17-H2). No path component under the root may be a symlink
// (CX-P17-H1); a process that can write under the root can still race the check,
// which is acceptable for a development adapter and is why it is not for
// production. It also has no encryption at rest, replication or lifecycle rules.
package storagelocal

import (
	"bufio"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// Store is the adapter.
type Store struct {
	root    string
	baseURL string
	key     []byte
	now     func() time.Time
}

// New returns a store rooted at an absolute directory. baseURL is where Handler
// is mounted; signingKey is at least 32 random bytes.
func New(root, baseURL string, signingKey []byte, now func() time.Time) (*Store, error) {
	if !filepath.IsAbs(root) {
		return nil, errors.New("storagelocal: root must be an absolute path")
	}
	if err := os.MkdirAll(root, 0o700); err != nil {
		return nil, fmt.Errorf("storagelocal: root: %w", err)
	}
	// The root itself may sit behind a symlink (a temporary directory on macOS, for
	// example); it is resolved once, and nothing below it may be a symlink.
	resolved, err := filepath.EvalSymlinks(root)
	if err != nil {
		return nil, fmt.Errorf("storagelocal: root: %w", err)
	}
	root = resolved
	if len(signingKey) < 32 {
		return nil, errors.New("storagelocal: signing key must be at least 32 bytes")
	}
	if u, err := url.Parse(baseURL); err != nil || !u.IsAbs() || u.RawQuery != "" {
		return nil, errors.New("storagelocal: base URL must be absolute, without a query")
	}
	return &Store{root: root, baseURL: baseURL, key: append([]byte(nil), signingKey...), now: now}, nil
}

type meta struct {
	ContentType string `json:"content_type"`
	Size        int64  `json:"size"`
	SHA256      string `json:"sha256"`
}

func (s *Store) path(k storage.Key) string {
	return filepath.Join(s.root, filepath.FromSlash(k.String()))
}

var errSymlink = errors.New("storagelocal: symlink under the storage root")

// checkPath refuses a path whose components below the root include a symlink.
// Components that do not exist yet are fine: they are created as directories.
func (s *Store) checkPath(p string) error {
	rel, err := filepath.Rel(s.root, p)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return errSymlink
	}
	cur := s.root
	for _, part := range strings.Split(rel, string(filepath.Separator)) {
		cur = filepath.Join(cur, part)
		info, err := os.Lstat(cur)
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("%w: %v", storage.ErrUnavailable, err)
		}
		// ModeIrregular covers Windows junctions and other reparse points, which
		// redirect like symlinks but are not reported as ModeSymlink.
		if info.Mode()&(os.ModeSymlink|os.ModeIrregular) != 0 {
			return errSymlink
		}
	}
	return nil
}

const maxHeader = 4096

// readObject opens an object and parses its metadata line. The caller closes the
// file; the returned reader yields the data.
func (s *Store) readObject(k storage.Key) (*os.File, *bufio.Reader, meta, error) {
	if !k.Valid() {
		return nil, nil, meta{}, storage.ErrNotFound
	}
	p := s.path(k)
	if err := s.checkPath(p); err != nil {
		return nil, nil, meta{}, storage.ErrNotFound
	}
	f, err := os.Open(p)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil, meta{}, storage.ErrNotFound
	} else if err != nil {
		return nil, nil, meta{}, fmt.Errorf("%w: %v", storage.ErrUnavailable, err)
	}
	br := bufio.NewReaderSize(f, maxHeader)
	line, err := br.ReadSlice('\n')
	var m meta
	if err != nil || json.Unmarshal(line, &m) != nil {
		f.Close()
		return nil, nil, meta{}, fmt.Errorf("%w: corrupt object header", storage.ErrUnavailable)
	}
	if st, err := f.Stat(); err != nil || st.Size()-int64(len(line)) != m.Size {
		f.Close()
		return nil, nil, meta{}, fmt.Errorf("%w: object size differs from its header", storage.ErrUnavailable)
	}
	return f, br, m, nil
}

func (s *Store) sign(parts ...string) string {
	m := hmac.New(sha256.New, s.key)
	for _, p := range parts {
		m.Write([]byte(p))
		m.Write([]byte{0})
	}
	return hex.EncodeToString(m.Sum(nil))
}

func unavailable(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return fmt.Errorf("%w: %v", storage.ErrUnavailable, err)
	}
	return nil
}

// PresignPut implements storage.Storage.
func (s *Store) PresignPut(ctx context.Context, r storage.PutRequest) (storage.Presigned, error) {
	if err := unavailable(ctx); err != nil {
		return storage.Presigned{}, err
	}
	if err := r.Validate(); err != nil {
		return storage.Presigned{}, err
	}
	exp := s.now().Add(r.TTL).Truncate(time.Second)
	e, n, h := strconv.FormatInt(exp.Unix(), 10), strconv.FormatInt(r.Size, 10), hex.EncodeToString(r.SHA256[:])
	q := url.Values{"op": {"put"}, "k": {r.Key.String()}, "ct": {r.ContentType}, "n": {n}, "h": {h}, "e": {e},
		"s": {s.sign("put", r.Key.String(), r.ContentType, n, h, e)}}
	return storage.Presigned{Method: http.MethodPut, URL: s.baseURL + "?" + q.Encode(),
		Headers: map[string]string{"Content-Type": r.ContentType}, ExpiresAt: exp}, nil
}

// PresignGet implements storage.Storage.
func (s *Store) PresignGet(ctx context.Context, k storage.Key, ttl time.Duration, downloadName string) (storage.Presigned, error) {
	if err := unavailable(ctx); err != nil {
		return storage.Presigned{}, err
	}
	if !k.Valid() || ttl <= 0 {
		return storage.Presigned{}, fmt.Errorf("%w: key or TTL", storage.ErrInvalidRequest)
	}
	if _, err := s.Head(ctx, k); err != nil {
		return storage.Presigned{}, err
	}
	exp := s.now().Add(ttl).Truncate(time.Second)
	e := strconv.FormatInt(exp.Unix(), 10)
	q := url.Values{"op": {"get"}, "k": {k.String()}, "d": {downloadName}, "e": {e}, "s": {s.sign("get", k.String(), downloadName, e)}}
	return storage.Presigned{Method: http.MethodGet, URL: s.baseURL + "?" + q.Encode(), ExpiresAt: exp}, nil
}

// Head implements storage.Storage.
func (s *Store) Head(ctx context.Context, k storage.Key) (storage.ObjectInfo, error) {
	if err := unavailable(ctx); err != nil {
		return storage.ObjectInfo{}, err
	}
	f, _, m, err := s.readObject(k)
	if err != nil {
		return storage.ObjectInfo{}, err
	}
	f.Close()
	info := storage.ObjectInfo{Key: k, Size: m.Size, ContentType: m.ContentType}
	h, err := hex.DecodeString(m.SHA256)
	if err != nil || len(h) != 32 {
		return storage.ObjectInfo{}, fmt.Errorf("%w: metadata checksum", storage.ErrUnavailable)
	}
	copy(info.SHA256[:], h)
	return info, nil
}

type object struct {
	io.Reader
	io.Closer
}

// Open implements storage.Storage.
func (s *Store) Open(ctx context.Context, k storage.Key) (io.ReadCloser, error) {
	if err := unavailable(ctx); err != nil {
		return nil, err
	}
	f, br, _, err := s.readObject(k)
	if err != nil {
		return nil, err
	}
	return object{Reader: br, Closer: f}, nil
}

// Copy implements storage.Storage.
func (s *Store) Copy(ctx context.Context, src, dst storage.Key) error {
	if err := unavailable(ctx); err != nil {
		return err
	}
	if err := storage.CheckCopy(src, dst); err != nil {
		return err
	}
	info, err := s.Head(ctx, src)
	if err != nil {
		return err
	}
	r, err := s.Open(ctx, src)
	if err != nil {
		return err
	}
	defer r.Close()
	return s.write(dst, info.ContentType, info.Size, info.SHA256, r)
}

// Delete implements storage.Storage.
func (s *Store) Delete(ctx context.Context, k storage.Key) error {
	if err := unavailable(ctx); err != nil {
		return err
	}
	if !k.Valid() {
		return fmt.Errorf("%w: key", storage.ErrInvalidRequest)
	}
	p := s.path(k)
	if err := s.checkPath(p); err != nil {
		return err
	}
	if err := os.Remove(p); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("%w: %v", storage.ErrUnavailable, err)
	}
	return nil
}

// Put implements storage.Storage.
func (s *Store) Put(ctx context.Context, k storage.Key, contentType string, size int64, sum [32]byte, body io.Reader) error {
	if err := unavailable(ctx); err != nil {
		return err
	}
	if !k.Valid() || size < 1 || len(contentType) < 3 || len(contentType) > 255 {
		return fmt.Errorf("%w: key, size or content type", storage.ErrInvalidRequest)
	}
	return s.write(k, contentType, size, sum, body)
}

var errMismatch = errors.New("storagelocal: body differs from the signed size or checksum")

// write stores exactly size bytes with the checksum, atomically: the metadata
// line and the data go to one temporary file, which is renamed into place only
// when the body matches.
func (s *Store) write(k storage.Key, contentType string, size int64, sum [32]byte, body io.Reader) (err error) {
	dst := s.path(k)
	if err := s.checkPath(dst); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o700); err != nil {
		return fmt.Errorf("%w: %v", storage.ErrUnavailable, err)
	}
	if err := s.checkPath(dst); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(dst), ".upload-*.tmp")
	if err != nil {
		return fmt.Errorf("%w: %v", storage.ErrUnavailable, err)
	}
	defer func() {
		tmp.Close()
		if err != nil {
			os.Remove(tmp.Name())
		}
	}()
	mb, _ := json.Marshal(meta{ContentType: contentType, Size: size, SHA256: hex.EncodeToString(sum[:])})
	if _, err = tmp.Write(append(mb, '\n')); err != nil {
		return fmt.Errorf("%w: %v", storage.ErrUnavailable, err)
	}
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(tmp, h), io.LimitReader(body, size+1))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			return errMismatch
		}
		return fmt.Errorf("%w: %v", storage.ErrUnavailable, err)
	}
	var got [32]byte
	copy(got[:], h.Sum(nil))
	if n != size || !hmac.Equal(got[:], sum[:]) {
		return errMismatch
	}
	if err = tmp.Close(); err != nil {
		return fmt.Errorf("%w: %v", storage.ErrUnavailable, err)
	}
	if err = os.Rename(tmp.Name(), dst); err != nil {
		return fmt.Errorf("%w: %v", storage.ErrUnavailable, err)
	}
	return nil
}

// Handler serves the pre-signed URLs.
func (s *Store) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		k, err := storage.ParseKey(q.Get("k"))
		if err != nil {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		exp, err := strconv.ParseInt(q.Get("e"), 10, 64)
		if err != nil || !s.now().Before(time.Unix(exp, 0)) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		valid := func(parts ...string) bool {
			return hmac.Equal([]byte(q.Get("s")), []byte(s.sign(parts...)))
		}
		switch {
		case q.Get("op") == "put" && r.Method == http.MethodPut:
			ct, n, h := q.Get("ct"), q.Get("n"), q.Get("h")
			if !valid("put", k.String(), ct, n, h, q.Get("e")) || r.Header.Get("Content-Type") != ct {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			size, err1 := strconv.ParseInt(n, 10, 64)
			hb, err2 := hex.DecodeString(h)
			if err1 != nil || err2 != nil || len(hb) != 32 {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			var sum [32]byte
			copy(sum[:], hb)
			// Read no more than the signed size plus one byte (CX-P17-M5).
			r.Body = http.MaxBytesReader(w, r.Body, size+1)
			switch err := s.write(k, ct, size, sum, r.Body); {
			case errors.Is(err, errSymlink):
				http.Error(w, "forbidden", http.StatusForbidden)
			case errors.Is(err, errMismatch):
				http.Error(w, "body does not match the signed upload", http.StatusBadRequest)
			case err != nil:
				http.Error(w, "storage unavailable", http.StatusServiceUnavailable)
			default:
				w.WriteHeader(http.StatusNoContent)
			}
		case q.Get("op") == "get" && r.Method == http.MethodGet:
			d := q.Get("d")
			if !valid("get", k.String(), d, q.Get("e")) {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			info, err := s.Head(r.Context(), k)
			if err != nil {
				http.Error(w, "not found", http.StatusNotFound)
				return
			}
			f, err := s.Open(r.Context(), k)
			if err != nil {
				http.Error(w, "not found", http.StatusNotFound)
				return
			}
			defer f.Close()
			w.Header().Set("Content-Type", info.ContentType)
			w.Header().Set("Content-Disposition", storage.ContentDisposition(d))
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Cache-Control", "private, no-store")
			w.Header().Set("Content-Length", strconv.FormatInt(info.Size, 10))
			_, _ = io.Copy(w, f)
		default:
			http.Error(w, "forbidden", http.StatusForbidden)
		}
	})
}
