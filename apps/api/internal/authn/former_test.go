package authn

import (
	"encoding/json"
	"os"
	"testing"
)

// Z-27f (owner decision D-14 (3)): a former employee's session reaches only their own payslips,
// tax declaration and proofs, exit, letters and settlement statement, read-only, and the upkeep
// of their own sign-in. Every other operation is refused, an unknown one included.
func TestAFormerEmployeeReachesOnlyTheirOwnRecords(t *testing.T) {
	for _, op := range []string{"listMyPayslips", "getMyPayslipPdf", "getMyTaxDeclaration", "listMyTaxProofs", "getMyExit",
		"getMyExitLetterPdf", "getMyExitSettlementStatementPdf", "getMyExitSettlement", "getSession", "signOut", "changeMyPassword", "startTotpEnrolment"} {
		if !FormerAllowed(op) {
			t.Errorf("%s is refused to a former employee", op)
		}
	}
	for _, op := range []string{"", "listEmployees", "getMyProfile", "saveMyTaxDeclaration", "submitMyTaxProof", "resignMyExit",
		"withdrawMyExit", "listMyNotifications", "getExit", "listMyLeaveBalances", "listMyDocuments"} {
		if FormerAllowed(op) {
			t.Errorf("%s is open to a former employee", op)
		}
	}
}

// Every operation the list names is in the contract, and only the upkeep of one's own sign-in
// writes: a renamed operation fails here rather than locking a former employee out unnoticed.
func TestTheFormerEmployeeListMatchesTheContract(t *testing.T) {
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
	upkeep := map[string]bool{"signOut": true, "changeMyPassword": true, "revokeMyOtherSessions": true, "revokeMySession": true,
		"startTotpEnrolment": true, "confirmTotpEnrolment": true, "removeTotp": true, "regenerateRecoveryCodes": true, "forgetMyTrustedDevice": true}
	for op := range formerOperations {
		m, ok := method[op]
		switch {
		case !ok:
			t.Errorf("%s is not in the contract", op)
		case m != "get" && !upkeep[op]:
			t.Errorf("%s is a %s, not a read", op, m)
		}
	}
}
