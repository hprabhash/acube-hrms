package storage_test

import (
	"errors"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

const (
	tenant = "0193a1b2-0000-7000-8000-000000000001"
	file   = "0193a1b2-0000-7000-8000-0000000000f1"
)

func TestKeysAreTenantScopedAndBuiltOnlyFromIDs(t *testing.T) {
	k, err := storage.FileKey(tenant, "employee_document", file)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := k.String(), "tenants/"+tenant+"/employee_document/"+file; got != want {
		t.Fatalf("FileKey = %q, want %q", got, want)
	}
	q, err := storage.QuarantineKey(tenant, "employee_document", file)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := q.String(), "quarantine/tenants/"+tenant+"/employee_document/"+file; got != want {
		t.Fatalf("QuarantineKey = %q, want %q", got, want)
	}
	if k.TenantID() != tenant || q.TenantID() != tenant {
		t.Fatalf("TenantID = %q / %q", k.TenantID(), q.TenantID())
	}
}

func TestKeysRefuseAnythingButCanonicalIDs(t *testing.T) {
	for _, c := range [][3]string{
		{"", "doc", file},
		{tenant, "doc", ""},
		{"../" + tenant, "doc", file},
		{tenant, "doc", file + "/../x"},
		{"0193A1B2-0000-7000-8000-000000000001", "doc", file},
		{tenant, "doc", "report.pdf"},
		{tenant + " ", "doc", file},
		{tenant, "", file},
		{tenant, "../doc", file},
		{tenant, "Doc", file},
		{tenant, "a/b", file},
	} {
		if _, err := storage.FileKey(c[0], c[1], c[2]); !errors.Is(err, storage.ErrInvalidRequest) {
			t.Errorf("FileKey(%q, %q, %q) = %v, want ErrInvalidRequest", c[0], c[1], c[2], err)
		}
	}
}

func TestParseKeyRoundTripsAndRefusesEverythingElse(t *testing.T) {
	for _, mk := range []func(string, string, string) (storage.Key, error){storage.FileKey, storage.QuarantineKey} {
		k, err := mk(tenant, "tax_proof", file)
		if err != nil {
			t.Fatal(err)
		}
		p, err := storage.ParseKey(k.String())
		if err != nil || p != k {
			t.Fatalf("ParseKey(%q) = %v, %v", k.String(), p, err)
		}
	}
	for _, bad := range []string{
		"",
		"tenants/" + tenant + "/doc/" + file + "/",
		"/tenants/" + tenant + "/doc/" + file,
		"tenants/" + tenant + "/doc/../" + file,
		"tenants/" + tenant + "/doc/" + file + "\x00",
		"other/tenants/" + tenant + "/doc/" + file,
		"tenants/" + tenant + "/" + file,
		"tenants/" + tenant + "/doc/" + file + ".pdf",
		"quarantine/quarantine/tenants/" + tenant + "/doc/" + file,
	} {
		if _, err := storage.ParseKey(bad); !errors.Is(err, storage.ErrInvalidRequest) {
			t.Errorf("ParseKey(%q) = %v, want ErrInvalidRequest", bad, err)
		}
	}
}

func TestZeroKeyIsInvalid(t *testing.T) {
	var k storage.Key
	if k.Valid() {
		t.Fatal("the zero key must be invalid")
	}
}
