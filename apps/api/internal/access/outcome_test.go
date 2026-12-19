package access

import "testing"

// Z-08 (owner decision D-07 (9); KL-20, KL-22): the words of a refused or conflicting outcome.
func TestOutcomeWords(t *testing.T) {
	str := func(s string) *string { return &s }
	for _, c := range []struct {
		o           outcome
		status      int
		code, title string
	}{
		{outcome{Kind: "conflict", Reason: str("clearance_pending")}, 409, "clearance_pending", "A security check is in progress for this account"},
		{outcome{Kind: "refused", Reason: str("no_eligible_approver")}, 403, "no_eligible_approver", "No other administrator can approve this"},
		{outcome{Kind: "conflict", Reason: str("no_change")}, 409, "no_change", "Nothing to change"},
		{outcome{Kind: "conflict", Reason: str("already_decided")}, 409, "already_decided", "This can't be done in the record's current state"},
		{outcome{Kind: "refused", Reason: str("unknown_reason")}, 403, "unknown_reason", "You may not do this"},
	} {
		p := c.o.refusal()
		if p == nil || p.Status != c.status || p.Code != c.code || p.Title != c.title {
			t.Errorf("%+v: %+v", c.o, p)
		}
	}
	if (outcome{Kind: "done"}).refusal() != nil {
		t.Error("a done outcome is not a problem")
	}
}
