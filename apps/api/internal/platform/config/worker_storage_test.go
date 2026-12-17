package config

import (
	"errors"
	"fmt"
	"strings"
	"testing"
)

// IMP-185: the worker's storage settings are optional. Without them there is no object sweeper;
// with the local adapter it needs an absolute root and the signing key, as the API does.
func TestTheWorkerStorageIsOptional(t *testing.T) {
	c, err := LoadWorker(workerEnv(nil))
	if err != nil {
		t.Fatal(err)
	}
	if c.StorageProvider != "" || c.StorageLocalRoot != "" {
		t.Fatalf("storage without settings: %+v", c)
	}
}

func TestTheWorkerTakesTheLocalStorage(t *testing.T) {
	c, err := LoadWorker(workerEnv(map[string]string{
		"ACUBE_STORAGE_PROVIDER":              "local",
		"ACUBE_STORAGE_LOCAL_ROOT":            "/var/lib/acube/objects",
		"ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX": strings.Repeat("ab", 32),
	}))
	if err != nil {
		t.Fatal(err)
	}
	if c.StorageProvider != "local" || c.StorageLocalRoot != "/var/lib/acube/objects" || len(c.StorageLocalSigningKey.Reveal()) != 32 {
		t.Fatalf("%+v", c)
	}
	if s := fmt.Sprintf("%v %+v %#v", c, c, c); strings.Contains(s, strings.Repeat("ab", 32)) {
		t.Fatalf("the signing key leaked: %s", s)
	}
}

func TestTheWorkerRefusesBadStorage(t *testing.T) {
	key := strings.Repeat("ab", 32)
	for name, over := range map[string]map[string]string{
		"unknown provider":  {"ACUBE_STORAGE_PROVIDER": "ftp"},
		"no root":           {"ACUBE_STORAGE_PROVIDER": "local", "ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX": key},
		"relative root":     {"ACUBE_STORAGE_PROVIDER": "local", "ACUBE_STORAGE_LOCAL_ROOT": "objects", "ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX": key},
		"no signing key":    {"ACUBE_STORAGE_PROVIDER": "local", "ACUBE_STORAGE_LOCAL_ROOT": "/var/lib/acube/objects"},
		"short signing key": {"ACUBE_STORAGE_PROVIDER": "local", "ACUBE_STORAGE_LOCAL_ROOT": "/var/lib/acube/objects", "ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX": "abcd"},
		"local in production": {"ACUBE_ENV": "production", "ACUBE_DB_WORKER_URL": "postgres://acube_worker:pw@db.internal:5432/acube?sslmode=verify-full",
			"ACUBE_STORAGE_PROVIDER": "local", "ACUBE_STORAGE_LOCAL_ROOT": "/var/lib/acube/objects", "ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX": key},
	} {
		_, err := LoadWorker(workerEnv(over))
		if !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: LoadWorker = %v, want ErrInvalid", name, err)
		}
		if err != nil && strings.Contains(err.Error(), key) {
			t.Errorf("%s: the error echoes the key", name)
		}
	}
}
