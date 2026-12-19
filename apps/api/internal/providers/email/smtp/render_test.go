package smtp_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/smtp"
)

const origin = "https://hrms.acube.example"

var token = strings.Repeat("ab", 32) // the shape of app.new_token, fictional

// Account emails carry their one link, with the token in the fragment (never sent to a server log).
func TestRenderAccountEmails(t *testing.T) {
	for tmpl, want := range map[email.TemplateID]string{
		"password_reset":          origin + "/reset-password#token=" + token,
		"invitation":              origin + "/invitation#token=" + token,
		"first_admin_invitation":  origin + "/invitation#token=" + token,
		"second_admin_invitation": origin + "/invitation#token=" + token,
	} {
		r, err := smtp.Render(email.Message{Template: tmpl, Data: map[string]string{"token": token}}, origin)
		if err != nil || r.Subject == "" || !strings.Contains(r.Body, want) {
			t.Fatalf("%s: %v %+v", tmpl, err, r)
		}
	}
	// Z-08 (D-07 (4)): the first-admin notice says the company is ready, gives the sign-in link,
	// asks for two-step set-up and a second administrator, and carries no token. A re-issue
	// adds that earlier links no longer work.
	for notice, reissued := range map[string]bool{"company_ready": false, "first_admin_invitation_reissued": true} {
		r, err := smtp.Render(email.Message{Template: "first_admin_notice", Data: map[string]string{"notice": notice}}, origin)
		if err != nil || !strings.Contains(r.Subject, "is ready") || !strings.Contains(r.Body, "is ready") ||
			!strings.Contains(r.Body, origin+"/sign-in\n") || !strings.Contains(r.Body, "two-step verification") ||
			!strings.Contains(r.Body, "second administrator") || strings.Contains(r.Body, "#token=") ||
			strings.Contains(r.Body, "no longer work") != reissued {
			t.Fatalf("notice %s: %v %+v", notice, err, r)
		}
	}
	if _, err := smtp.Render(email.Message{Template: "first_admin_notice", Data: map[string]string{"notice": "other"}}, origin); !errors.Is(err, email.ErrPermanent) {
		t.Fatalf("an unknown notice: %v", err)
	}
	r, err := smtp.Render(email.Message{Template: "first_admin_notice", Data: map[string]string{"notice": "company_ready"}}, origin)
	if err != nil {
		t.Fatal(err)
	}
	// Z-05 (D-03): the notice to the old address after an administrator changed the sign-in
	// email. It carries no link and never names the new address.
	r, err = smtp.Render(email.Message{Template: "email_changed_notice", Data: map[string]string{"notice": "email_changed"}}, origin)
	if err != nil || !strings.Contains(r.Body, "changed the email you use to sign in") || !strings.Contains(r.Body, "contact your administrator") ||
		strings.Contains(r.Body, "http") || !strings.Contains(r.Subject, "sign-in email was changed") {
		t.Fatalf("email change notice: %v %+v", err, r)
	}
	for _, tok := range []string{"", "short", "has space " + token, token + "\r\nX: y", strings.Repeat("a", 600)} {
		if _, err := smtp.Render(email.Message{Template: "password_reset", Data: map[string]string{"token": tok}}, origin); !errors.Is(err, email.ErrPermanent) {
			t.Fatalf("token %q: %v", tok, err)
		}
	}
}

// A notification email links only into the portal: a path, never another site.
func TestRenderNotificationLinksStayInThePortal(t *testing.T) {
	data := func(link string) map[string]string {
		return map[string]string{"subject": "S", "intro": "Hi.", "title": "T", "link": link}
	}
	r, err := smtp.Render(email.Message{Template: "notification", Data: data("/team/approvals")}, origin+"/")
	if err != nil || !strings.Contains(r.Body, "Sign in to see it: "+origin+"/team/approvals") || !strings.Contains(r.Body, "My profile") {
		t.Fatalf("%v %q", err, r.Body)
	}
	for _, link := range []string{"https://evil.example/", "//evil.example", "/x?y=1", "/x#y", "", "javascript:alert(1)", "/X"} {
		if _, err := smtp.Render(email.Message{Template: "notification", Data: data(link)}, origin); !errors.Is(err, email.ErrPermanent) {
			t.Fatalf("link %q: %v", link, err)
		}
	}
	for _, tmpl := range []email.TemplateID{"template_test", "email_test"} {
		r, err := smtp.Render(email.Message{Template: tmpl, Data: data("/admin/integrations")}, origin)
		if err != nil || strings.Contains(r.Body, "My profile") {
			t.Fatalf("%s: %v %q", tmpl, err, r.Body)
		}
	}
}

// Owner item 27: the payslip email says only that the payslip is ready, with the link; the data it
// is built from holds no amount, and nothing else is added.
func TestRenderPayslipReady(t *testing.T) {
	r, err := smtp.Render(email.Message{Template: "notification", Data: map[string]string{
		"subject": "Your payslip is ready", "intro": "Hi Asha, your new payslip is ready.",
		"title": "Your payslip for November 2026 is ready", "link": "/me/payroll"}}, origin)
	if err != nil {
		t.Fatal(err)
	}
	if strings.ContainsAny(r.Body, "₹") || strings.Contains(r.Body, "Rs") || strings.Contains(r.Body, "attach") {
		t.Fatalf("payslip email: %q", r.Body)
	}
}
