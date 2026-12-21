package config

import (
	"net"
	"net/url"
	"regexp"
	"strconv"
)

// Z-55b (KL-28, D-35): the S3 storage adapter's settings and the ClamAV scanner's address.

var (
	s3BucketRE = regexp.MustCompile(`^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$`)
	s3RegionRE = regexp.MustCompile(`^[a-z]{2}(-[a-z]+)+-[0-9]$`)
)

// S3 is the bucket the s3 adapter stores in. Endpoint is a local S3-compatible server, for
// development only; production uses the bucket's own AWS address. Credentials come from the
// environment (the ECS task role, or AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY).
type S3 struct {
	S3Bucket   string
	S3Region   string
	S3Endpoint string
}

func loadS3(str func(string) string, provider string, prod bool, bad func(string, string)) S3 {
	names := []string{"ACUBE_S3_BUCKET", "ACUBE_S3_REGION", "ACUBE_S3_ENDPOINT"}
	if provider != "s3" {
		for _, n := range names {
			if str(n) != "" {
				bad(n, "set only with ACUBE_STORAGE_PROVIDER=s3")
			}
		}
		return S3{}
	}
	s := S3{S3Bucket: str("ACUBE_S3_BUCKET"), S3Region: str("ACUBE_S3_REGION"), S3Endpoint: str("ACUBE_S3_ENDPOINT")}
	switch {
	case s.S3Bucket == "":
		bad("ACUBE_S3_BUCKET", "required with ACUBE_STORAGE_PROVIDER=s3")
	case !s3BucketRE.MatchString(s.S3Bucket):
		bad("ACUBE_S3_BUCKET", "must be an S3 bucket name")
	}
	switch {
	case s.S3Region == "":
		bad("ACUBE_S3_REGION", "required with ACUBE_STORAGE_PROVIDER=s3")
	case !s3RegionRE.MatchString(s.S3Region):
		bad("ACUBE_S3_REGION", "must be an AWS region such as ap-south-1")
	}
	if s.S3Endpoint != "" {
		u, err := url.Parse(s.S3Endpoint)
		switch {
		case prod:
			bad("ACUBE_S3_ENDPOINT", "development only: production uses the bucket's AWS address")
		case err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || (u.Path != "" && u.Path != "/") || u.RawQuery != "" || u.User != nil:
			bad("ACUBE_S3_ENDPOINT", "must be an http(s) origin")
		}
	}
	return s
}

// loadClamAV reads the scanner's host:port. Production needs it (D-35 chose ClamAV); elsewhere,
// without it, uploads use the EICAR-only test scanner.
func loadClamAV(str func(string) string, prod bool, bad func(string, string)) string {
	v := str("ACUBE_CLAMAV_ADDR")
	if v == "" {
		if prod {
			bad("ACUBE_CLAMAV_ADDR", "required in production: uploads are scanned by ClamAV (D-35)")
		}
		return ""
	}
	host, port, err := net.SplitHostPort(v)
	if n, perr := strconv.Atoi(port); err != nil || host == "" || perr != nil || n < 1 || n > 65535 {
		bad("ACUBE_CLAMAV_ADDR", "must be host:port")
	}
	return v
}
