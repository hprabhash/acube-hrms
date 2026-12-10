package config

import (
	"errors"
	"fmt"
	"strings"
	"testing"
)

func workerEnv(over map[string]string) Lookup {
	m := map[string]string{
		"ACUBE_ENV":           "development",
		"ACUBE_DB_WORKER_URL": "postgres://acube_worker:pw-worker@localhost:54329/acube?sslmode=disable",
	}
	for k, v := range over {
		if v == "<unset>" {
			delete(m, k)
		} else {
			m[k] = v
		}
	}
	return func(k string) (string, bool) { v, ok := m[k]; return v, ok }
}

// The worker needs only its own role (P09 D-1): none of the API's URLs or keys.
func TestTheWorkerConfigNeedsOnlyTheWorkerRole(t *testing.T) {
	c, err := LoadWorker(workerEnv(nil))
	if err != nil {
		t.Fatal(err)
	}
	if c.Env != Development || !strings.Contains(c.DBWorkerURL.Reveal(), "acube_worker") {
		t.Fatalf("%+v", c)
	}
}

func TestTheWorkerConfigRefusesOtherRolesAndWeakTLS(t *testing.T) {
	for name, over := range map[string]map[string]string{
		"missing URL":         {"ACUBE_DB_WORKER_URL": "<unset>"},
		"API role":            {"ACUBE_DB_WORKER_URL": "postgres://acube_app:pw@localhost:54329/acube"},
		"owner role":          {"ACUBE_DB_WORKER_URL": "postgres://acube_owner:pw@localhost:54329/acube"},
		"not postgres":        {"ACUBE_DB_WORKER_URL": "mysql://acube_worker:pw@localhost/acube"},
		"production, no TLS":  {"ACUBE_ENV": "production"},
		"production, require": {"ACUBE_ENV": "production", "ACUBE_DB_WORKER_URL": "postgres://acube_worker:pw@db.internal/acube?sslmode=require"},
		"unknown environment": {"ACUBE_ENV": "staging"},
	} {
		_, err := LoadWorker(workerEnv(over))
		if !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: LoadWorker = %v, want ErrInvalid", name, err)
		}
		if err != nil && strings.Contains(err.Error(), "pw") {
			t.Errorf("%s: the error echoes the password: %v", name, err)
		}
	}
	if _, err := LoadWorker(workerEnv(map[string]string{"ACUBE_ENV": "production",
		"ACUBE_DB_WORKER_URL": "postgres://acube_worker:pw@db.internal:5432/acube?sslmode=verify-full"})); err != nil {
		t.Fatalf("a verified production URL was refused: %v", err)
	}
}

func TestTheWorkerConfigNeverPrintsItsURL(t *testing.T) {
	c, err := LoadWorker(workerEnv(nil))
	if err != nil {
		t.Fatal(err)
	}
	if s := fmt.Sprintf("%v %+v %#v", c, c, c); strings.Contains(s, "pw-worker") {
		t.Fatalf("the URL leaked: %s", s)
	}
}
