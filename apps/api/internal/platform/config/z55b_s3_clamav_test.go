package config

import (
	"errors"
	"testing"
)

// Z-55b (KL-28, D-35): the S3 storage adapter needs its bucket and region; the ClamAV scanner its
// host:port, required in production. An endpoint (for a local S3-compatible server) is development
// only.
func TestS3AndClamAVSettings(t *testing.T) {
	c, err := Load(production(nil))
	if err != nil {
		t.Fatal(err)
	}
	if c.S3Bucket != "acube-files-test" || c.S3Region != "ap-south-1" || c.S3Endpoint != "" || c.ClamAVAddr != "clamav.internal:3310" {
		t.Fatalf("production: %+v", c)
	}
	dev, err := Load(env(map[string]string{"ACUBE_STORAGE_PROVIDER": "s3", "ACUBE_S3_BUCKET": "dev-files", "ACUBE_S3_REGION": "ap-south-1",
		"ACUBE_S3_ENDPOINT": "http://127.0.0.1:9000", "ACUBE_STORAGE_LOCAL_ROOT": "<unset>", "ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX": "<unset>"}))
	if err != nil || dev.S3Endpoint != "http://127.0.0.1:9000" || dev.ClamAVAddr != "" {
		t.Fatalf("development s3: %+v %v", dev, err)
	}
	for name, over := range map[string]map[string]string{
		"no bucket":            {"ACUBE_S3_BUCKET": "<unset>"},
		"bad bucket":           {"ACUBE_S3_BUCKET": "Files_Bucket"},
		"no region":            {"ACUBE_S3_REGION": "<unset>"},
		"bad region":           {"ACUBE_S3_REGION": "mumbai"},
		"endpoint":             {"ACUBE_S3_ENDPOINT": "https://minio.internal"},
		"no scanner":           {"ACUBE_CLAMAV_ADDR": "<unset>"},
		"scanner without port": {"ACUBE_CLAMAV_ADDR": "clamav.internal"},
		"bucket with local":    {"ACUBE_STORAGE_PROVIDER": "local"},
	} {
		if _, err := Load(production(over)); !errors.Is(err, ErrInvalid) {
			t.Errorf("production with %s: %v, want ErrInvalid", name, err)
		}
	}
	if _, err := Load(env(map[string]string{"ACUBE_S3_BUCKET": "dev-files"})); !errors.Is(err, ErrInvalid) {
		t.Errorf("an S3 bucket with the local adapter: %v, want ErrInvalid", err)
	}
}

func TestTheWorkerTakesS3(t *testing.T) {
	c, err := LoadWorker(workerEnv(map[string]string{"ACUBE_STORAGE_PROVIDER": "s3", "ACUBE_S3_BUCKET": "acube-files-test", "ACUBE_S3_REGION": "ap-south-1"}))
	if err != nil || c.StorageProvider != "s3" || c.S3Bucket != "acube-files-test" || c.S3Region != "ap-south-1" {
		t.Fatalf("%+v %v", c, err)
	}
	if _, err := LoadWorker(workerEnv(map[string]string{"ACUBE_STORAGE_PROVIDER": "s3"})); !errors.Is(err, ErrInvalid) {
		t.Errorf("s3 without a bucket: %v, want ErrInvalid", err)
	}
}
