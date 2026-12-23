package authn

import (
	"encoding/json"
	"os"
	"testing"
)

// Z-50b (owner decision D-33 (3); IMP-360): a read-only company still signs in and out, looks after
// its own sign-in, marks things read, downloads, and reduces access; every other change waits.
func TestAReadOnlyCompanyChangesOnlyWhatTheListNames(t *testing.T) {
	for _, op := range []string{"signOut", "changeMyPassword", "markMyNotificationRead", "exportReport", "exportPayrollBankAdvice",
		"startAuditExport", "disableUser", "revokeUserSessions"} {
		if !ReadOnlyAllowed(op) {
			t.Errorf("%s is refused to a read-only company", op)
		}
	}
	for _, op := range []string{"", "createEmployee", "importEmployees", "createJoiner", "approveLeaveRequest", "createPayrollRun",
		"updateOrganizationSettings", "createTicket", "createUpload"} {
		if ReadOnlyAllowed(op) {
			t.Errorf("%s is open to a read-only company", op)
		}
	}
	for _, m := range []string{"GET", "HEAD", "OPTIONS"} {
		if unsafeMethod(m) {
			t.Errorf("%s counted as a change", m)
		}
	}
	for _, m := range []string{"POST", "PUT", "PATCH", "DELETE"} {
		if !unsafeMethod(m) {
			t.Errorf("%s not counted as a change", m)
		}
	}
}

// Every operation the list names, and every export, is in the contract as a change: a renamed
// operation fails here rather than being refused to a read-only company unnoticed.
func TestTheReadOnlyListMatchesTheContract(t *testing.T) {
	raw, err := os.ReadFile("../contract/openapi.json")
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Paths map[string]map[string]json.RawMessage `json:"paths"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	method := map[string]string{}
	for _, ops := range doc.Paths {
		for m, x := range ops {
			var o struct {
				OperationID string `json:"operationId"`
			}
			if json.Unmarshal(x, &o) == nil && o.OperationID != "" {
				method[o.OperationID] = m
			}
		}
	}
	for op := range readOnlyOperations {
		if m, ok := method[op]; !ok || m == "get" {
			t.Errorf("%s: %q, want a change in the contract", op, m)
		}
	}
	exports := 0
	for op, m := range method {
		if ReadOnlyAllowed(op) && !readOnlyOperations[op] {
			exports++
			if m != "post" {
				t.Errorf("export %s is a %s", op, m)
			}
		}
	}
	if exports < 10 {
		t.Errorf("only %d exports allowed", exports)
	}
}
