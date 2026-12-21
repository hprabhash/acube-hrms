package storages3

import (
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

// The examples of the Amazon S3 API reference, "Authenticating Requests: Using Query Parameters"
// and "Using the Authorization Header" (Signature Version 4), with their published signatures.
var example = Credentials{AccessKeyID: "AKIAIOSFODNN7EXAMPLE", SecretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"}

func TestPresignedURLMatchesTheAWSExample(t *testing.T) {
	at := time.Date(2013, 5, 24, 0, 0, 0, 0, time.UTC)
	u, _ := url.Parse("https://examplebucket.s3.amazonaws.com/test.txt")
	got := presign(example, "us-east-1", http.MethodGet, u, map[string]string{"host": "examplebucket.s3.amazonaws.com"}, 86400*time.Second, at)
	const want = "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"
	if q := got.Query(); q.Get("X-Amz-Signature") != want || q.Get("X-Amz-Credential") != "AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request" || q.Get("X-Amz-SignedHeaders") != "host" {
		t.Fatalf("presigned %s", got)
	}
}

func TestAuthorizationHeaderMatchesTheAWSExample(t *testing.T) {
	at := time.Date(2013, 5, 24, 0, 0, 0, 0, time.UTC)
	r, _ := http.NewRequest(http.MethodGet, "https://examplebucket.s3.amazonaws.com/test.txt", nil)
	r.Header.Set("Range", "bytes=0-9")
	sign(example, "us-east-1", r, emptySHA256, at)
	const want = "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
	if a := r.Header.Get("Authorization"); !strings.HasSuffix(a, "Signature="+want) ||
		!strings.Contains(a, "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date") {
		t.Fatalf("Authorization = %s", a)
	}
}
