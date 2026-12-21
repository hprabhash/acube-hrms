package storages3

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

// AWS Signature Version 4 for S3, written against the S3 API reference ("Signature Version 4
// signing process") so the adapter needs no SDK. sigv4_test.go checks it against the reference's
// published examples.

const (
	algorithm       = "AWS4-HMAC-SHA256"
	service         = "s3"
	unsignedPayload = "UNSIGNED-PAYLOAD"
	emptySHA256     = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
	amzDate         = "20060102T150405Z"
)

// Credentials are an access key, its secret and, for temporary credentials, a session token.
type Credentials struct {
	AccessKeyID     string
	SecretAccessKey string
	SessionToken    string
	Expires         time.Time
}

func hmacSHA256(key []byte, s string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(s))
	return h.Sum(nil)
}

func hexSHA256(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func signingKey(secret, day, region string) []byte {
	k := hmacSHA256([]byte("AWS4"+secret), day)
	k = hmacSHA256(k, region)
	k = hmacSHA256(k, service)
	return hmacSHA256(k, "aws4_request")
}

// uriEncode is S3's URI encoding: every byte but A-Z a-z 0-9 - _ . ~ is %XX; "/" is kept in a path.
func uriEncode(s string, path bool) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch {
		case 'A' <= c && c <= 'Z', 'a' <= c && c <= 'z', '0' <= c && c <= '9', c == '-', c == '_', c == '.', c == '~':
			b.WriteByte(c)
		case c == '/' && path:
			b.WriteByte(c)
		default:
			b.WriteString("%" + strings.ToUpper(hex.EncodeToString([]byte{c})))
		}
	}
	return b.String()
}

func canonicalQuery(q url.Values) string {
	keys := make([]string, 0, len(q))
	for k := range q {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var parts []string
	for _, k := range keys {
		vs := append([]string(nil), q[k]...)
		sort.Strings(vs)
		for _, v := range vs {
			parts = append(parts, uriEncode(k, false)+"="+uriEncode(v, false))
		}
	}
	return strings.Join(parts, "&")
}

// canonical returns the signed header list and the canonical request.
func canonical(method string, u *url.URL, headers map[string]string, query url.Values, payload string) (string, string) {
	names := make([]string, 0, len(headers))
	for k := range headers {
		names = append(names, strings.ToLower(k))
	}
	sort.Strings(names)
	lower := make(map[string]string, len(headers))
	for k, v := range headers {
		lower[strings.ToLower(k)] = strings.Join(strings.Fields(v), " ")
	}
	var ch strings.Builder
	for _, n := range names {
		ch.WriteString(n + ":" + lower[n] + "\n")
	}
	signed := strings.Join(names, ";")
	path := u.EscapedPath()
	if p, err := url.PathUnescape(path); err == nil {
		path = uriEncode(p, true)
	}
	if path == "" {
		path = "/"
	}
	return signed, strings.Join([]string{method, path, canonicalQuery(query), ch.String(), signed, payload}, "\n")
}

func stringToSign(at time.Time, scope, canonicalRequest string) string {
	return strings.Join([]string{algorithm, at.Format(amzDate), scope, hexSHA256(canonicalRequest)}, "\n")
}

// presign returns u with the query-string authentication of a request signed for expires; headers
// are the headers the client must send (host included), all of them signed.
func presign(c Credentials, region, method string, u *url.URL, headers map[string]string, expires time.Duration, at time.Time) *url.URL {
	at = at.UTC()
	day := at.Format("20060102")
	scope := day + "/" + region + "/" + service + "/aws4_request"
	names := make([]string, 0, len(headers))
	for k := range headers {
		names = append(names, strings.ToLower(k))
	}
	sort.Strings(names)
	q := u.Query()
	q.Set("X-Amz-Algorithm", algorithm)
	q.Set("X-Amz-Credential", c.AccessKeyID+"/"+scope)
	q.Set("X-Amz-Date", at.Format(amzDate))
	q.Set("X-Amz-Expires", strconv.Itoa(int(expires/time.Second)))
	q.Set("X-Amz-SignedHeaders", strings.Join(names, ";"))
	if c.SessionToken != "" {
		q.Set("X-Amz-Security-Token", c.SessionToken)
	}
	_, req := canonical(method, u, headers, q, unsignedPayload)
	sig := hex.EncodeToString(hmacSHA256(signingKey(c.SecretAccessKey, day, region), stringToSign(at, scope, req)))
	q.Set("X-Amz-Signature", sig)
	out := *u
	out.RawQuery = canonicalQuery(q)
	return &out
}

// sign adds the Authorization header (and x-amz-date, x-amz-content-sha256, the session token) to
// r, signing every header r carries and its host; payload is the body's hex SHA-256 or UNSIGNED-PAYLOAD.
func sign(c Credentials, region string, r *http.Request, payload string, at time.Time) {
	at = at.UTC()
	day := at.Format("20060102")
	scope := day + "/" + region + "/" + service + "/aws4_request"
	r.Header.Set("X-Amz-Date", at.Format(amzDate))
	r.Header.Set("X-Amz-Content-Sha256", payload)
	if c.SessionToken != "" {
		r.Header.Set("X-Amz-Security-Token", c.SessionToken)
	}
	headers := map[string]string{"host": r.URL.Host}
	for k, v := range r.Header {
		headers[k] = strings.Join(v, ",")
	}
	if r.ContentLength > 0 {
		headers["content-length"] = strconv.FormatInt(r.ContentLength, 10)
	}
	signed, req := canonical(r.Method, r.URL, headers, r.URL.Query(), payload)
	sig := hex.EncodeToString(hmacSHA256(signingKey(c.SecretAccessKey, day, region), stringToSign(at, scope, req)))
	r.Header.Set("Authorization", algorithm+" Credential="+c.AccessKeyID+"/"+scope+", SignedHeaders="+signed+", Signature="+sig)
}
