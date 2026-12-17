package jobs

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/riverqueue/river"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// deletes records what the sweeper asked the store to delete; the other methods are never called.
type deletes struct {
	storage.Storage
	keys []string
	fail error
}

func (d *deletes) Delete(_ context.Context, k storage.Key) error {
	d.keys = append(d.keys, k.String())
	return d.fail
}

const (
	sweepTenant = "0193a1b2-0000-7000-8000-00000000000a"
	sweepOther  = "0193a1b2-0000-7000-8000-00000000000b"
	sweepFile   = "0193a1b2-0000-7000-8000-0000000001f1"
)

// IMP-185: the sweeper deletes a file's object and its quarantine copy, only for a well-formed file
// key of the queue row's own company.
func TestTheSweeperDeletesTheObjectAndItsQuarantineCopy(t *testing.T) {
	d := &deletes{}
	key := "tenants/" + sweepTenant + "/employee_document/" + sweepFile
	if !deleteObject(t.Context(), d, sweepTenant, key) {
		t.Fatal("a good key was not removed")
	}
	if len(d.keys) != 2 || d.keys[0] != key || d.keys[1] != "quarantine/"+key {
		t.Fatalf("deleted %v", d.keys)
	}
}

func TestTheSweeperNeverDeletesAnotherCompanysOrAMalformedKey(t *testing.T) {
	for name, c := range map[string]struct{ tenant, key string }{
		"another company":  {sweepOther, "tenants/" + sweepTenant + "/employee_document/" + sweepFile},
		"quarantine key":   {sweepTenant, "quarantine/tenants/" + sweepTenant + "/employee_document/" + sweepFile},
		"path traversal":   {sweepTenant, "tenants/" + sweepTenant + "/../" + sweepFile},
		"not a key at all": {sweepTenant, "/etc/passwd"},
		"upper case":       {sweepTenant, "tenants/" + sweepTenant + "/Employee_document/" + sweepFile},
		"empty":            {sweepTenant, ""},
	} {
		d := &deletes{}
		if deleteObject(t.Context(), d, c.tenant, c.key) || len(d.keys) != 0 {
			t.Errorf("%s: deleted %v", name, d.keys)
		}
	}
}

func TestAStoreFailureLeavesTheRowForAnotherAttempt(t *testing.T) {
	d := &deletes{fail: storage.ErrUnavailable}
	if deleteObject(t.Context(), d, sweepTenant, "tenants/"+sweepTenant+"/employee_document/"+sweepFile) {
		t.Fatal("a failed delete counted as removed")
	}
	d = &deletes{fail: storage.ErrNotFound}
	if !deleteObject(t.Context(), d, sweepTenant, "tenants/"+sweepTenant+"/employee_document/"+sweepFile) {
		t.Fatal("an object already gone is removed")
	}
}

func TestTheSweeperNeedsAStore(t *testing.T) {
	if _, _, err := SweepObjects(t.Context(), nil, nil, 10); err == nil || errors.Is(err, context.Canceled) {
		t.Fatalf("no store: %v", err)
	}
}

// The retention pass walks every company: it has its own timeout, longer than the default minute.
func TestTheRetentionJobHasItsOwnTimeout(t *testing.T) {
	w := &retentionWorker{}
	if got := w.Timeout(&river.Job[retentionArgs]{}); got != 5*time.Minute {
		t.Fatalf("timeout %s", got)
	}
	if (retentionArgs{}).InsertOpts().Queue != Maintenance || (sweepArgs{}).InsertOpts().Queue != Maintenance {
		t.Fatal("the retention jobs run on the maintenance queue")
	}
}
