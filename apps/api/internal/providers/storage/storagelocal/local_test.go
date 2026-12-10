package storagelocal_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage/storagelocal"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage/storagetest"
)

type clock struct{ t time.Time }

func (c *clock) now() time.Time { return c.t }

func newStore(t *testing.T, c *clock) (*storagelocal.Store, *httptest.Server, string) {
	t.Helper()
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		t.Fatal(err)
	}
	var s *storagelocal.Store
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { s.Handler().ServeHTTP(w, r) }))
	t.Cleanup(srv.Close)
	root := t.TempDir()
	now := time.Now
	if c != nil {
		now = c.now
	}
	var err error
	if s, err = storagelocal.New(root, srv.URL+"/objects", key, now); err != nil {
		t.Fatal(err)
	}
	return s, srv, root
}

func upload(p storage.Presigned, body []byte) (int, error) {
	req, err := http.NewRequest(p.Method, p.URL, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	for k, v := range p.Headers {
		req.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, err
	}
	res.Body.Close()
	return res.StatusCode, nil
}

func TestLocalAdapterPassesTheContract(t *testing.T) {
	storagetest.Run(t, func(t *testing.T) (storage.Storage, storagetest.Uploader) {
		s, _, _ := newStore(t, nil)
		return s, func(t *testing.T, p storage.Presigned, body []byte) error {
			code, err := upload(p, body)
			if err != nil {
				return err
			}
			if code != http.StatusNoContent {
				return fmt.Errorf("upload status %d", code)
			}
			return nil
		}
	})
}

const tenant = "0193a1b2-0000-7000-8000-000000000001"

func put(t *testing.T, s *storagelocal.Store, body []byte, ttl time.Duration) (storage.Key, storage.Presigned) {
	t.Helper()
	k, err := storage.QuarantineKey(tenant, "employee_document", "0193a1b2-0000-7000-8000-0000000000f1")
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.PresignPut(context.Background(), storage.PutRequest{Key: k, ContentType: "application/pdf", Size: int64(len(body)), SHA256: sha256.Sum256(body), TTL: ttl})
	if err != nil {
		t.Fatal(err)
	}
	return k, p
}

func TestNewRefusesAShortSigningKeyAndARelativeRoot(t *testing.T) {
	if _, err := storagelocal.New(t.TempDir(), "http://127.0.0.1/objects", make([]byte, 31), time.Now); err == nil {
		t.Error("a 31-byte signing key was accepted")
	}
	if _, err := storagelocal.New("relative/dir", "http://127.0.0.1/objects", make([]byte, 32), time.Now); err == nil {
		t.Error("a relative root was accepted")
	}
}

func TestExpiredUploadURLIsRefused(t *testing.T) {
	c := &clock{t: time.Now()}
	s, _, _ := newStore(t, c)
	body := []byte("%PDF-1.7")
	k, p := put(t, s, body, time.Minute)
	c.t = c.t.Add(time.Minute + time.Second)
	if code, err := upload(p, body); err != nil || code != http.StatusForbidden {
		t.Fatalf("upload after expiry = %d, %v; want 403", code, err)
	}
	if _, err := s.Head(context.Background(), k); err == nil {
		t.Fatal("an expired upload created the object")
	}
}

func TestTamperedUploadURLIsRefused(t *testing.T) {
	s, _, _ := newStore(t, nil)
	body := []byte("%PDF-1.7")
	_, p := put(t, s, body, time.Minute)
	u, _ := url.Parse(p.URL)
	other, _ := storage.QuarantineKey("0193a1b2-0000-7000-8000-000000000002", "employee_document", "0193a1b2-0000-7000-8000-0000000000f1")
	for name, mutate := range map[string]func(q url.Values){
		"another company's key": func(q url.Values) { q.Set("k", other.String()) },
		"a larger size":         func(q url.Values) { q.Set("n", "999") },
		"another content type":  func(q url.Values) { q.Set("ct", "text/html") },
		"a later expiry":        func(q url.Values) { q.Set("e", fmt.Sprint(time.Now().Add(time.Hour).Unix())) },
		"no signature":          func(q url.Values) { q.Del("s") },
		"a path-traversal key":  func(q url.Values) { q.Set("k", "../../etc/passwd") },
	} {
		q := u.Query()
		mutate(q)
		forged := p
		forged.URL = u.Scheme + "://" + u.Host + u.Path + "?" + q.Encode()
		if code, err := upload(forged, body); err != nil || code != http.StatusForbidden {
			t.Errorf("%s: upload = %d, %v; want 403", name, code, err)
		}
	}
}

func TestUploadMustSendTheSignedContentType(t *testing.T) {
	s, _, _ := newStore(t, nil)
	body := []byte("%PDF-1.7")
	_, p := put(t, s, body, time.Minute)
	p.Headers = map[string]string{"Content-Type": "text/html"}
	if code, err := upload(p, body); err != nil || code != http.StatusForbidden {
		t.Fatalf("upload with another Content-Type = %d, %v; want 403", code, err)
	}
}

func TestDownloadServesTheObjectSafely(t *testing.T) {
	c := &clock{t: time.Now()}
	s, _, _ := newStore(t, c)
	body := []byte("%PDF-1.7 download")
	k, p := put(t, s, body, time.Minute)
	if code, err := upload(p, body); err != nil || code != http.StatusNoContent {
		t.Fatalf("upload = %d, %v", code, err)
	}
	g, err := s.PresignGet(context.Background(), k, time.Minute, "சம்பளச் சீட்டு \"final\".pdf")
	if err != nil {
		t.Fatal(err)
	}
	res, err := http.Get(g.URL)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if res.StatusCode != http.StatusOK || !bytes.Equal(got, body) {
		t.Fatalf("GET = %d %q", res.StatusCode, got)
	}
	if res.Header.Get("Content-Type") != "application/pdf" || res.Header.Get("X-Content-Type-Options") != "nosniff" ||
		!strings.Contains(res.Header.Get("Cache-Control"), "no-store") {
		t.Fatalf("headers = %v", res.Header)
	}
	_, params, err := mime.ParseMediaType(res.Header.Get("Content-Disposition"))
	if err != nil || params["filename"] != "சம்பளச் சீட்டு _final_.pdf" {
		t.Fatalf("Content-Disposition = %q (%v)", res.Header.Get("Content-Disposition"), err)
	}

	// A tampered download name, a PUT to a GET URL, and an expired GET URL are refused.
	u, _ := url.Parse(g.URL)
	q := u.Query()
	q.Set("d", "evil.html")
	if r2, err := http.Get(u.Scheme + "://" + u.Host + u.Path + "?" + q.Encode()); err != nil || r2.StatusCode != http.StatusForbidden {
		t.Fatalf("tampered GET = %v, %v", r2, err)
	} else {
		r2.Body.Close()
	}
	if code, err := upload(storage.Presigned{Method: "PUT", URL: g.URL}, body); err != nil || code == http.StatusNoContent {
		t.Fatalf("PUT to a GET URL = %d, %v", code, err)
	}
	c.t = c.t.Add(time.Minute + time.Second)
	if r3, err := http.Get(g.URL); err != nil || r3.StatusCode != http.StatusForbidden {
		t.Fatalf("expired GET = %v, %v", r3, err)
	} else {
		r3.Body.Close()
	}
}

func TestObjectsStayUnderTheRootWithNoTemporaryFiles(t *testing.T) {
	s, _, root := newStore(t, nil)
	body := []byte("%PDF-1.7")
	k, p := put(t, s, body, time.Minute)
	if code, err := upload(p, body); err != nil || code != http.StatusNoContent {
		t.Fatalf("upload = %d, %v", code, err)
	}
	path := filepath.Join(root, filepath.FromSlash(k.String()))
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("object not at %s: %v", path, err)
	}
	entries := 0
	_ = filepath.Walk(root, func(p string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			entries++
			if strings.Contains(filepath.Base(p), ".tmp") {
				t.Errorf("temporary file left behind: %s", p)
			}
		}
		return nil
	})
	if entries != 1 { // one container file: metadata header and data, renamed into place once (CX-P17-H2)
		t.Fatalf("%d files under the root, want 1", entries)
	}
}

// CX-P17-H1: a symlink under the root must never lead a write or read outside it.
func TestSymlinkUnderTheRootIsRefused(t *testing.T) {
	s, _, root := newStore(t, nil)
	outside := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "quarantine", "tenants"), 0o700); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(root, "quarantine", "tenants", tenant)
	if err := os.Symlink(outside, link); err != nil {
		// Windows needs a privilege for symlinks; a directory junction needs none
		// and redirects the same way.
		if runtime.GOOS != "windows" {
			t.Fatalf("symlink: %v", err)
		}
		if out, jerr := exec.Command("cmd", "/c", "mklink", "/J", link, outside).CombinedOutput(); jerr != nil {
			t.Fatalf("neither a symlink (%v) nor a junction could be created: %v %s", err, jerr, out)
		}
	}
	body := []byte("%PDF-1.7")
	k, p := put(t, s, body, time.Minute)
	if code, err := upload(p, body); err != nil || code == http.StatusNoContent {
		t.Fatalf("upload through a symlink = %d, %v; want refusal", code, err)
	}
	_ = filepath.Walk(outside, func(p string, info os.FileInfo, err error) error {
		if err == nil && !info.IsDir() {
			t.Errorf("file written outside the root: %s", p)
		}
		return nil
	})
	if _, err := s.Head(context.Background(), k); err == nil {
		t.Fatal("Head followed a symlink")
	}
}

// A damaged object is reported as unavailable, never served as if whole.
func TestTruncatedObjectIsNotServed(t *testing.T) {
	s, _, root := newStore(t, nil)
	body := []byte("%PDF-1.7 truncated")
	k, p := put(t, s, body, time.Minute)
	if code, err := upload(p, body); err != nil || code != http.StatusNoContent {
		t.Fatalf("upload = %d, %v", code, err)
	}
	path := filepath.Join(root, filepath.FromSlash(k.String()))
	st, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Truncate(path, st.Size()-1); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Head(context.Background(), k); !errors.Is(err, storage.ErrUnavailable) {
		t.Fatalf("Head on a truncated object = %v, want ErrUnavailable", err)
	}
	if _, err := s.Open(context.Background(), k); !errors.Is(err, storage.ErrUnavailable) {
		t.Fatalf("Open on a truncated object = %v, want ErrUnavailable", err)
	}
}

// CX-P17-M5: the handler stops reading at the signed size.
func TestUploadBodyIsCappedAtTheSignedSize(t *testing.T) {
	s, _, _ := newStore(t, nil)
	body := []byte("%PDF-1.7")
	k, p := put(t, s, body, time.Minute)
	big := append(append([]byte(nil), body...), bytes.Repeat([]byte("x"), 1<<20)...)
	if code, err := upload(p, big); err != nil || code == http.StatusNoContent {
		t.Fatalf("oversized upload = %d, %v", code, err)
	}
	if _, err := s.Head(context.Background(), k); err == nil {
		t.Fatal("an oversized upload created the object")
	}
}
