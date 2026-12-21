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
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage/storagetest"
)

// fakeS3 is a path-style S3 for one bucket that does what the adapter relies on: it verifies
// every Signature Version 4 signature (query or header), refuses an expired URL, a body whose
// length differs from the signed one and a checksum that differs from the body, and keeps each
// object's content type and SHA-256. The real bucket runs the same contract (runbook).
type fakeS3 struct {
	t      *testing.T
	creds  Credentials
	region string
	bucket string
	now    func() time.Time

	mu      sync.Mutex
	objects map[string]object
}

type object struct {
	body        []byte
	contentType string
	sum         string
}

func (f *fakeS3) verify(r *http.Request) error {
	q := r.URL.Query()
	header := func(name string) string {
		switch name {
		case "host":
			return r.Host
		case "content-length":
			return strconv.FormatInt(r.ContentLength, 10)
		}
		return strings.Join(r.Header.Values(name), ",")
	}
	var signedList, sig, date, payload, credential string
	var expires time.Duration
	if q.Get("X-Amz-Signature") != "" {
		signedList, sig, date, credential = q.Get("X-Amz-SignedHeaders"), q.Get("X-Amz-Signature"), q.Get("X-Amz-Date"), q.Get("X-Amz-Credential")
		n, _ := strconv.Atoi(q.Get("X-Amz-Expires"))
		expires = time.Duration(n) * time.Second
		payload = unsignedPayload
		q.Del("X-Amz-Signature")
	} else {
		auth := r.Header.Get("Authorization")
		for _, part := range strings.Split(strings.TrimPrefix(auth, algorithm+" "), ", ") {
			k, v, _ := strings.Cut(part, "=")
			switch k {
			case "Credential":
				credential = v
			case "SignedHeaders":
				signedList = v
			case "Signature":
				sig = v
			}
		}
		date, payload = r.Header.Get("X-Amz-Date"), r.Header.Get("X-Amz-Content-Sha256")
	}
	at, err := time.Parse(amzDate, date)
	if err != nil || sig == "" || !strings.HasPrefix(credential, f.creds.AccessKeyID+"/") {
		return errors.New("unsigned")
	}
	if expires > 0 && f.now().After(at.Add(expires)) {
		return errors.New("expired")
	}
	headers := map[string]string{}
	for _, n := range strings.Split(signedList, ";") {
		headers[n] = header(n)
	}
	_, req := canonical(r.Method, r.URL, headers, q, payload)
	day := at.Format("20060102")
	scope := day + "/" + f.region + "/" + service + "/aws4_request"
	want := hex.EncodeToString(hmacSHA256(signingKey(f.creds.SecretAccessKey, day, f.region), stringToSign(at, scope, req)))
	if want != sig {
		return errors.New("SignatureDoesNotMatch")
	}
	return nil
}

func (f *fakeS3) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if err := f.verify(r); err != nil {
		http.Error(w, "<Error><Code>AccessDenied</Code></Error>", http.StatusForbidden)
		return
	}
	key, ok := strings.CutPrefix(r.URL.Path, "/"+f.bucket+"/")
	if !ok {
		http.Error(w, "NoSuchBucket", http.StatusNotFound)
		return
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	switch r.Method {
	case http.MethodPut:
		if src := r.Header.Get("x-amz-copy-source"); src != "" {
			from, err := url.PathUnescape(strings.TrimPrefix(src, "/"+f.bucket+"/"))
			o, ok := f.objects[from]
			if err != nil || !ok {
				http.Error(w, "<Error><Code>NoSuchKey</Code></Error>", http.StatusNotFound)
				return
			}
			f.objects[key] = o
			_, _ = w.Write([]byte("<CopyObjectResult></CopyObjectResult>"))
			return
		}
		body, _ := io.ReadAll(r.Body)
		sum := sha256.Sum256(body)
		if r.Header.Get("x-amz-checksum-sha256") != base64.StdEncoding.EncodeToString(sum[:]) {
			http.Error(w, "<Error><Code>BadDigest</Code></Error>", http.StatusBadRequest)
			return
		}
		if p := r.Header.Get("X-Amz-Content-Sha256"); p != "" && p != unsignedPayload && p != hex.EncodeToString(sum[:]) {
			http.Error(w, "<Error><Code>XAmzContentSHA256Mismatch</Code></Error>", http.StatusBadRequest)
			return
		}
		f.objects[key] = object{body: body, contentType: r.Header.Get("Content-Type"), sum: base64.StdEncoding.EncodeToString(sum[:])}
	case http.MethodHead, http.MethodGet:
		o, ok := f.objects[key]
		if !ok {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", o.contentType)
		w.Header().Set("Content-Length", strconv.Itoa(len(o.body)))
		if r.Header.Get("x-amz-checksum-mode") == "ENABLED" {
			w.Header().Set("x-amz-checksum-sha256", o.sum)
		}
		if d := r.URL.Query().Get("response-content-disposition"); d != "" {
			w.Header().Set("Content-Disposition", d)
		}
		if r.Method == http.MethodGet {
			_, _ = w.Write(o.body)
		}
	case http.MethodDelete:
		delete(f.objects, key)
		w.WriteHeader(http.StatusNoContent)
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

var testCreds = Credentials{AccessKeyID: "AKIDTEST", SecretAccessKey: "test-secret", SessionToken: "session"}

func newFake(t *testing.T, now func() time.Time) (*Store, *httptest.Server) {
	t.Helper()
	f := &fakeS3{t: t, creds: testCreds, region: "ap-south-1", bucket: "files", now: now, objects: map[string]object{}}
	srv := httptest.NewServer(f)
	t.Cleanup(srv.Close)
	s, err := New(Config{Bucket: "files", Region: "ap-south-1", Endpoint: srv.URL, HTTP: srv.Client(), Credentials: Static(testCreds), Now: now})
	if err != nil {
		t.Fatal(err)
	}
	return s, srv
}

func upload(client *http.Client) storagetest.Uploader {
	return func(t *testing.T, p storage.Presigned, body []byte) error {
		req, err := http.NewRequest(p.Method, p.URL, bytes.NewReader(body))
		if err != nil {
			return err
		}
		for k, v := range p.Headers {
			req.Header.Set(k, v)
		}
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return fmt.Errorf("upload answered %d", resp.StatusCode)
		}
		return nil
	}
}

func TestS3AdapterPassesTheContract(t *testing.T) {
	storagetest.Run(t, func(t *testing.T) (storage.Storage, storagetest.Uploader) {
		s, srv := newFake(t, time.Now)
		return s, upload(srv.Client())
	})
}

func TestAnExpiredUploadURLIsRefused(t *testing.T) {
	clock := time.Now()
	s, srv := newFake(t, func() time.Time { return clock })
	body := []byte("%PDF-1.7")
	k, _ := storage.QuarantineKey("0193a1b2-0000-7000-8000-000000000001", "employee_document", "0193a1b2-0000-7000-8000-0000000000e1")
	p, err := s.PresignPut(context.Background(), storage.PutRequest{Key: k, ContentType: "application/pdf", Size: int64(len(body)), SHA256: sha256.Sum256(body), TTL: time.Minute})
	if err != nil {
		t.Fatal(err)
	}
	clock = clock.Add(2 * time.Minute)
	if err := upload(srv.Client())(t, p, body); err == nil {
		t.Fatal("an expired upload URL was accepted")
	}
}

func TestTheUploadMustSendTheSignedContentType(t *testing.T) {
	s, srv := newFake(t, time.Now)
	body := []byte("%PDF-1.7")
	k, _ := storage.QuarantineKey("0193a1b2-0000-7000-8000-000000000001", "employee_document", "0193a1b2-0000-7000-8000-0000000000e2")
	p, _ := s.PresignPut(context.Background(), storage.PutRequest{Key: k, ContentType: "application/pdf", Size: int64(len(body)), SHA256: sha256.Sum256(body), TTL: time.Minute})
	p.Headers["Content-Type"] = "text/html"
	if err := upload(srv.Client())(t, p, body); err == nil {
		t.Fatal("an upload with another content type was accepted")
	}
}

func TestTheDownloadNamesTheFileSafelyAndIsNotCached(t *testing.T) {
	s, srv := newFake(t, time.Now)
	body := []byte("%PDF-1.7")
	k, _ := storage.QuarantineKey("0193a1b2-0000-7000-8000-000000000001", "employee_document", "0193a1b2-0000-7000-8000-0000000000e3")
	p, _ := s.PresignPut(context.Background(), storage.PutRequest{Key: k, ContentType: "application/pdf", Size: int64(len(body)), SHA256: sha256.Sum256(body), TTL: time.Minute})
	if err := upload(srv.Client())(t, p, body); err != nil {
		t.Fatal(err)
	}
	g, err := s.PresignGet(context.Background(), k, time.Minute, "pay\r\nslip.pdf")
	if err != nil {
		t.Fatal(err)
	}
	resp, err := srv.Client().Get(g.URL)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	u, _ := url.Parse(g.URL)
	if resp.StatusCode != 200 || resp.Header.Get("Content-Disposition") != storage.ContentDisposition("pay\r\nslip.pdf") ||
		u.Query().Get("response-cache-control") != "private, no-store" || u.Query().Get("X-Amz-Security-Token") != "session" {
		t.Fatalf("download: %d %q %s", resp.StatusCode, resp.Header.Get("Content-Disposition"), g.URL)
	}
}

func TestATamperedDownloadURLIsRefused(t *testing.T) {
	s, srv := newFake(t, time.Now)
	body := []byte("%PDF-1.7")
	k, _ := storage.QuarantineKey("0193a1b2-0000-7000-8000-000000000001", "employee_document", "0193a1b2-0000-7000-8000-0000000000e4")
	p, _ := s.PresignPut(context.Background(), storage.PutRequest{Key: k, ContentType: "application/pdf", Size: int64(len(body)), SHA256: sha256.Sum256(body), TTL: time.Minute})
	_ = upload(srv.Client())(t, p, body)
	g, _ := s.PresignGet(context.Background(), k, time.Minute, "a.pdf")
	tampered := strings.Replace(g.URL, "0193a1b2-0000-7000-8000-0000000000e4", "0193a1b2-0000-7000-8000-0000000000e5", 1)
	resp, err := srv.Client().Get(tampered)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("a tampered URL answered %d", resp.StatusCode)
	}
}

func TestAnUnreachableBucketIsUnavailable(t *testing.T) {
	s, srv := newFake(t, time.Now)
	srv.Close()
	k, _ := storage.FileKey("0193a1b2-0000-7000-8000-000000000001", "export", "0193a1b2-0000-7000-8000-0000000000e6")
	if _, err := s.Head(context.Background(), k); !errors.Is(err, storage.ErrUnavailable) {
		t.Fatalf("Head = %v, want ErrUnavailable", err)
	}
}

func TestTaskRoleCredentialsAreCachedUntilNearExpiry(t *testing.T) {
	calls := 0
	clock := time.Date(2027, 1, 1, 10, 0, 0, 0, time.UTC)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		fmt.Fprintf(w, `{"AccessKeyId":"ASIA%d","SecretAccessKey":"s","Token":"t","Expiration":"%s"}`, calls, clock.Add(time.Hour).Format(time.RFC3339))
	}))
	defer srv.Close()
	c := &Container{URL: srv.URL, HTTP: srv.Client(), Now: func() time.Time { return clock }}
	a, _ := c.Retrieve(context.Background())
	b, _ := c.Retrieve(context.Background())
	clock = clock.Add(56 * time.Minute)
	d, err := c.Retrieve(context.Background())
	if err != nil || a.AccessKeyID != "ASIA1" || b.AccessKeyID != "ASIA1" || d.AccessKeyID != "ASIA2" || calls != 2 {
		t.Fatalf("%v %v %v %v, %d calls", a, b, d, err, calls)
	}
}
