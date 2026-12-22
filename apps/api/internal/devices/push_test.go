package devices

import (
	"strings"
	"testing"
)

// ATTLOG lines (Z-33b): the user ID and local time are kept; malformed lines are skipped and counted;
// blank lines are not lines; at most MaxRecords are read.
func TestParseAttLog(t *testing.T) {
	body := "7\t2026-11-10 09:02:00\t0\t1\t0\t0\t0\r\n\n" +
		"bad id!\t2026-11-10 09:03:00\t0\n" +
		"8\t10/11/2026 09:04\t0\n" +
		"9\n" +
		"  12 \t 2026-11-10 18:00:00 \t1\t1\n"
	got, lines, skipped := ParseAttLog(strings.NewReader(body))
	if lines != 5 || skipped != 3 || len(got) != 2 || got[0].User != "7" || got[0].At != "2026-11-10 09:02:00" || got[1].User != "12" || got[1].At != "2026-11-10 18:00:00" {
		t.Fatalf("lines %d skipped %d records %+v", lines, skipped, got)
	}
	many := strings.Repeat("1\t2026-11-10 09:00:00\n", MaxRecords+5)
	if got, lines, _ := ParseAttLog(strings.NewReader(many)); len(got) != MaxRecords || lines != MaxRecords {
		t.Fatalf("capped: %d records, %d lines", len(got), lines)
	}
	if KeyHash("abc")[0] != 0xba || len(KeyHash("abc")) != 32 {
		t.Fatal("SHA-256 of the secret")
	}
}
