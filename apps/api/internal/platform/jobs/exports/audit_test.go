package exports

import (
	"bytes"
	"strings"
	"testing"
	"time"
)

// An audit export's CSV: a byte order mark, a header, one line per event in UTC; a name a
// spreadsheet would run as a formula is neutralised; details stay one JSON field.
func TestAuditCSV(t *testing.T) {
	var buf bytes.Buffer
	c := newCounted(&buf)
	if err := auditHeader(c); err != nil {
		t.Fatal(err)
	}
	actor := "00000000-0000-7000-8000-0000000000a1"
	name := "=HYPERLINK(\"x\")"
	entity := "00000000-0000-7000-8000-0000000000a5"
	req := "01JEXAMPLE"
	at := time.Date(2026, 12, 1, 15, 30, 0, 0, time.FixedZone("IST", 5*3600+1800))
	if err := auditLine(c, auditRow{At: at, ActorType: "user", ActorID: &actor, ActorName: &name, Action: "employee.updated",
		EntityType: "employee", EntityID: &entity, RequestID: &req, Details: []byte(`{"fields": ["preferredName"]}`)}); err != nil {
		t.Fatal(err)
	}
	if err := auditLine(c, auditRow{At: at, ActorType: "database", Action: "clearance.superseded", EntityType: "user", Details: []byte(`{}`)}); err != nil {
		t.Fatal(err)
	}
	if err := c.Flush(); err != nil {
		t.Fatal(err)
	}
	want := "\ufeffTime (UTC),Actor type,Actor ID,Actor,Action,Entity type,Entity ID,Request ID,Details\r\n" +
		"2026-12-01T10:00:00Z,user," + actor + `,"'=HYPERLINK(""x"")",employee.updated,employee,` + entity + `,01JEXAMPLE,"{""fields"": [""preferredName""]}"` + "\r\n" +
		"2026-12-01T10:00:00Z,database,,,clearance.superseded,user,,,{}\r\n"
	if got := buf.String(); got != want {
		t.Fatalf("csv =\n%q\nwant\n%q", got, want)
	}
	if c.n != int64(buf.Len()) {
		t.Fatalf("counted %d bytes, wrote %d", c.n, buf.Len())
	}
	if !strings.HasPrefix(buf.String(), "\ufeff") {
		t.Fatal("no byte order mark")
	}
}
