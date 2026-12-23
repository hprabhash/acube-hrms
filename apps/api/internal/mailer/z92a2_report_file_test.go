package mailer

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"testing"
)

// Z-92a2 (owner decision D-40; ADR-014): app.queue_report_file puts a scheduled report's file in a
// notification row's payload (so the company's switches and the recipient's choice still hold when
// it is sent); the mailer sends it as the report_file email, the file its one attachment and not
// left in the template data. Only a notification row attaches.
func TestAReportFilePayloadBecomesItsAttachment(t *testing.T) {
	file := []byte("Branch,People\r\nHead office,12\r\n")
	plain, _ := json.Marshal(map[string]string{"subject": "Your scheduled report", "intro": "Hi Asha", "title": "Headcount", "link": "/reports/saved/x",
		"file_name": "Headcount.csv", "file_type": "text/csv", "file_base64": base64.StdEncoding.EncodeToString(file)})
	m := message(&Claim{ID: "0193a1b2-0000-7000-8000-00000000d003", Kind: "notification", Recipient: "asha@tenant-a.example"}, plain)
	if m.Template != "report_file" || len(m.Attachments) != 1 {
		t.Fatalf("message %+v", m)
	}
	a := m.Attachments[0]
	if a.Name != "Headcount.csv" || a.ContentType != "text/csv" || !bytes.Equal(a.Data, file) {
		t.Fatalf("attachment %+v", a)
	}
	for _, k := range []string{"file_name", "file_type", "file_base64"} {
		if _, ok := m.Data[k]; ok {
			t.Fatalf("%s left in the data", k)
		}
	}
	if err := m.Validate(); err != nil {
		t.Fatal(err)
	}
	// A plain notification is unchanged; another kind never attaches.
	plain2, _ := json.Marshal(map[string]string{"subject": "s", "intro": "i", "title": "t", "link": "/x"})
	if n := message(&Claim{ID: "0193a1b2-0000-7000-8000-00000000d004", Kind: "notification"}, plain2); n.Template != "notification" || len(n.Attachments) != 0 {
		t.Fatalf("a plain notification %+v", n)
	}
	if n := message(&Claim{ID: "0193a1b2-0000-7000-8000-00000000d005", Kind: "invitation"}, plain); len(n.Attachments) != 0 || n.Template != "invitation" {
		t.Fatalf("an invitation attached %+v", n)
	}
}
