//go:build integration

package apitest

import (
	"strings"
	"testing"
)

// The log checks for amounts (SEC-005) must not fail on digits that happen to sit in a log line's
// time, request ID or record ID, and must still catch an amount however it is written.
func TestMentionsNumber(t *testing.T) {
	chance := []string{
		`{"time":"2026-12-15T22:39:51.951339+05:30","level":"INFO","msg":"request"}`,
		`{"time":"2026-12-15T22:39:51.1200001+05:30"}`,
		`{"request_id":"01JF95133ABC","entity":"0193a2b4-c5d6-7e8f-9a95-133bc4d5e6f7"}`,
		`{"id":"0193a2b4-c5d6-7e8f-9a0b-a95133bc4d5e"}`,
		`{"n":"2951330"}`,
	}
	for _, line := range chance {
		if MentionsNumber(line, "95133") || MentionsNumber(line, "1200000") {
			t.Errorf("a chance match counted as an amount: %s", line)
		}
	}
	// What the old substring check did with the first line: the flaky failure.
	if !strings.Contains(chance[0], "95133") {
		t.Fatal("the sample no longer shows the flaky match")
	}
	amounts := []string{
		`{"msg":"computed","net":95133}`,
		`{"net":"95133.00"}`,
		`net=95133 gross=98333`,
		`amount 95133`,
		`95133`,
		`{"ctc":"-95133"}`,
	}
	for _, line := range amounts {
		if !MentionsNumber(line, "95133") {
			t.Errorf("an amount was missed: %s", line)
		}
	}
	if !MentionsNumber(`{"basic":"40000.00"}`, "40000.00") {
		t.Error("a decimal amount was missed")
	}
}
