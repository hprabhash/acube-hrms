package email_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
)

func valid() email.Message {
	return email.Message{
		IdempotencyKey: "outbox-0193a1b2",
		To:             email.Address{Email: "asha@example.com", Name: "Asha"},
		Template:       "invitation",
		Locale:         "en",
		Data:           map[string]string{"link": "https://hr.example/invite#t"},
		Correlation:    map[string]string{"outbox_id": "0193a1b2"},
	}
}

func TestValidMessage(t *testing.T) {
	if err := valid().Validate(); err != nil {
		t.Fatal(err)
	}
	for _, a := range []string{"a.b+tag@mail.example.co.in", "x@xn--80ak6aa92e.example", "o'neil@example.com"} {
		m := valid()
		m.To.Email = a
		if err := m.Validate(); err != nil {
			t.Errorf("%s refused: %v", a, err)
		}
	}
	m := valid()
	m.Locale = "ta"
	if err := m.Validate(); err != nil {
		t.Fatalf("Tamil locale refused: %v", err)
	}
}

func TestInvalidMessages(t *testing.T) {
	cases := map[string]func(*email.Message){
		"no idempotency key":       func(m *email.Message) { m.IdempotencyKey = "" },
		"idempotency key spaces":   func(m *email.Message) { m.IdempotencyKey = "a b" },
		"idempotency key too long": func(m *email.Message) { m.IdempotencyKey = strings.Repeat("k", 129) },
		"no recipient":             func(m *email.Message) { m.To.Email = "" },
		"recipient without @":      func(m *email.Message) { m.To.Email = "asha.example.com" },
		"empty domain label":       func(m *email.Message) { m.To.Email = "x@a..b" },
		"leading dot in domain":    func(m *email.Message) { m.To.Email = "x@.example.com" },
		"trailing dot in domain":   func(m *email.Message) { m.To.Email = "x@example.com." },
		"hyphen-led label":         func(m *email.Message) { m.To.Email = "x@-a.example.com" },
		"underscore in domain":     func(m *email.Message) { m.To.Email = "x@a_b.example.com" },
		"dot-led local part":       func(m *email.Message) { m.To.Email = ".x@example.com" },
		"double dot in local part": func(m *email.Message) { m.To.Email = "x..y@example.com" },
		"header injection in name": func(m *email.Message) { m.To.Name = "Asha\r\nBcc: x@evil.example" },
		"header injection in addr": func(m *email.Message) { m.To.Email = "a@example.com\nBcc:x@evil.example" },
		"no template":              func(m *email.Message) { m.Template = "" },
		"template path":            func(m *email.Message) { m.Template = "../invitation" },
		"bad locale":               func(m *email.Message) { m.Locale = "english" },
		"personal data correlated": func(m *email.Message) { m.Correlation = map[string]string{"email": "asha@example.com"} },
		"phone number correlated":  func(m *email.Message) { m.Correlation = map[string]string{"phone": "9000000000"} },
		// Z-92a2 (D-40, ADR-014): only a scheduled report's email carries a file (owner item 27: never a payslip).
		"attachment on another template": func(m *email.Message) { m.Attachments = []email.Attachment{csvFile("a.csv")} },
		"two attachments": func(m *email.Message) {
			m.Template, m.Attachments = "report_file", []email.Attachment{csvFile("a.csv"), csvFile("b.csv")}
		},
		"attachment name with a path": func(m *email.Message) {
			m.Template, m.Attachments = "report_file", []email.Attachment{csvFile("../a.csv")}
		},
		"attachment name header injection": func(m *email.Message) {
			m.Template, m.Attachments = "report_file", []email.Attachment{csvFile("a\r\nBcc: x.csv")}
		},
		"attachment type unlike its name": func(m *email.Message) {
			m.Template, m.Attachments = "report_file", []email.Attachment{{Name: "a.pdf", ContentType: "text/csv", Data: []byte("x")}}
		},
		"empty attachment": func(m *email.Message) {
			m.Template, m.Attachments = "report_file", []email.Attachment{{Name: "a.csv", ContentType: "text/csv"}}
		},
		"attachment over 5 MiB": func(m *email.Message) {
			m.Template, m.Attachments = "report_file", []email.Attachment{{Name: "a.csv", ContentType: "text/csv", Data: make([]byte, 5<<20+1)}}
		},
	}
	for name, mutate := range cases {
		m := valid()
		mutate(&m)
		if err := m.Validate(); !errors.Is(err, email.ErrInvalidMessage) {
			t.Errorf("%s: Validate = %v, want ErrInvalidMessage", name, err)
		}
	}
}

func TestRetryability(t *testing.T) {
	if !email.IsRetryable(email.ErrTransient) {
		t.Error("transient errors must be retryable")
	}
	for _, e := range []error{email.ErrPermanent, email.ErrSuppressed, email.ErrInvalidMessage, errors.New("other")} {
		if email.IsRetryable(e) {
			t.Errorf("%v must not be retryable", e)
		}
	}
	if !email.IsRetryable(errors.Join(errors.New("timeout"), email.ErrTransient)) {
		t.Error("a wrapped transient error must be retryable")
	}
}

func TestMessageStringHidesData(t *testing.T) {
	s := valid().String()
	if strings.Contains(s, "https://hr.example/invite#t") || strings.Contains(s, "asha@example.com") {
		t.Fatalf("String() exposes template data or the address: %s", s)
	}
}

func csvFile(name string) email.Attachment {
	return email.Attachment{Name: name, ContentType: "text/csv", Data: []byte("a,b\r\n")}
}

// A scheduled report's email may carry one CSV, Excel or PDF file (Z-92a2, D-40).
func TestReportFileAttachment(t *testing.T) {
	for _, a := range []email.Attachment{
		{Name: "Headcount 2026-12-24.csv", ContentType: "text/csv", Data: []byte("x")},
		{Name: "Leave (Dec).xlsx", ContentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", Data: []byte("x")},
		{Name: "Attendance.pdf", ContentType: "application/pdf", Data: []byte("x")},
	} {
		m := valid()
		m.Template, m.Attachments = "report_file", []email.Attachment{a}
		if err := m.Validate(); err != nil {
			t.Errorf("%s: %v", a.Name, err)
		}
	}
}
