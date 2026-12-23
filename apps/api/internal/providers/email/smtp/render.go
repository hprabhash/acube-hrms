package smtp

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
)

// Rendered is a message's subject and plain-text body.
type Rendered struct {
	Subject string
	Body    string
}

// The outbox kinds the adapter renders (IMP-172). Every email carries a link into the portal and
// nothing else: no amounts, no documents and no attachments (a payslip email only says the payslip
// is ready, owner item 27). A kind without a screen to use it (the email confirmations of the
// clearance flow) is refused as permanent rather than sent with a link that leads nowhere.
var (
	linkRE  = regexp.MustCompile(`^/[a-z0-9/_-]{0,99}$`)
	tokenRE = regexp.MustCompile(`^[A-Za-z0-9._~-]{16,512}$`)
	spaceRE = regexp.MustCompile(`[\r\n\t]+`)
	codeRE  = regexp.MustCompile(`^[0-9]{1,12}$`)
)

const footer = "\n\n--\nSent by your company's HR portal. This is an automatic email; replies to it are not read unless your company set a reply-to address.\n"

// unsupported is a kind the adapter does not send.
type unsupported struct{ template string }

func (u unsupported) Error() string  { return "smtp: no email for " + u.template }
func (u unsupported) Unwrap() error  { return email.ErrPermanent }
func (u unsupported) Reason() string { return "unsupported_kind" }

// bad is data the adapter refuses to render.
type bad struct{ field string }

func (b bad) Error() string  { return "smtp: unusable " + b.field }
func (b bad) Unwrap() error  { return email.ErrPermanent }
func (b bad) Reason() string { return "bad_payload" }

// Render turns a message's template and data into a subject and a text body.
func Render(m email.Message, origin string) (Rendered, error) {
	origin = strings.TrimRight(origin, "/")
	tokenLink := func(path string) (string, error) {
		t := m.Data["token"]
		if !tokenRE.MatchString(t) {
			return "", bad{"token"}
		}
		return origin + path + "#token=" + url.QueryEscape(t), nil
	}
	switch m.Template {
	case "password_reset":
		link, err := tokenLink("/reset-password")
		if err != nil {
			return Rendered{}, err
		}
		return Rendered{
			Subject: "Reset your HR portal password",
			Body: "Someone asked to reset the password of your HR portal account.\n\n" +
				"To choose a new password, open this link:\n" + link + "\n\n" +
				"The link works once and expires soon. If you did not ask for this, ignore this email: your password stays the same." + footer,
		}, nil
	case "invitation", "first_admin_invitation", "second_admin_invitation":
		link, err := tokenLink("/invitation")
		if err != nil {
			return Rendered{}, err
		}
		what := "You are invited to your company's HR portal."
		if m.Template != "invitation" {
			what = "You are invited to be an administrator of your company's HR portal."
		}
		return Rendered{
			Subject: "You are invited to your company's HR portal",
			Body: what + "\n\nTo accept, open this link:\n" + link + "\n\n" +
				"The link works once and expires. If it has expired, ask your administrator to send a new one." + footer,
		}, nil
	case "first_admin_notice":
		// Z-08 (owner decision D-07 (4)): the company is ready, where to sign in, two-step
		// set-up and a second administrator. No token and no secret: the invitation, in its own
		// email, is the only link that sets a password.
		again := ""
		switch m.Data["notice"] {
		case "company_ready":
		case "first_admin_invitation_reissued":
			again = " It was sent again, so earlier invitation links no longer work."
		default:
			return Rendered{}, bad{"notice"}
		}
		return Rendered{
			Subject: "Your company's HR portal is ready",
			Body: "Your company's HR portal is ready, and you are its first administrator.\n\n" +
				"Your invitation is in a separate email: open it to set your password." + again + "\n\n" +
				"Then sign in at:\n" + origin + "/sign-in\n\n" +
				"Once you are in, please:\n" +
				"- set up two-step verification for your sign-in, and\n" +
				"- invite a second administrator, so your company always has someone who can manage access.\n\n" +
				"This email contains no password or sign-in link of its own." + footer,
		}, nil
	case "email_changed_notice":
		// Z-05 (D-03): sent to the old address when an administrator changed the sign-in email.
		// No link, and the new address is never named.
		return Rendered{
			Subject: "Your HR portal sign-in email was changed",
			Body: "An administrator of your company changed the email you use to sign in to the HR portal. " +
				"This address no longer signs in, and every session was signed out.\n\n" +
				"If you did not expect this, contact your administrator at once." + footer,
		}, nil
	case "notification", "template_test", "email_test", "report_file":
		subject := strings.TrimSpace(spaceRE.ReplaceAllString(m.Data["subject"], " "))
		intro := strings.TrimSpace(m.Data["intro"])
		title := strings.TrimSpace(spaceRE.ReplaceAllString(m.Data["title"], " "))
		link := m.Data["link"]
		switch {
		case subject == "" || len([]rune(subject)) > 160:
			return Rendered{}, bad{"subject"}
		case intro == "" || len([]rune(intro)) > 1000:
			return Rendered{}, bad{"intro"}
		case len([]rune(title)) > 200:
			return Rendered{}, bad{"title"}
		case !linkRE.MatchString(link):
			return Rendered{}, bad{"link"}
		}
		body := intro + "\n\n"
		if title != "" {
			body += title + "\n\n"
		}
		body += "Sign in to see it: " + origin + link
		if m.Template == "report_file" {
			// Z-92a2 (D-40, ADR-014): the file holds what the recipient could export themselves.
			if len(m.Attachments) != 1 {
				return Rendered{}, bad{"attachment"}
			}
			body += "\n\nThe report is attached: " + m.Attachments[0].Name + ". It holds what you could export yourself when it was sent; keep it within the company."
		}
		if m.Template == "notification" || m.Template == "report_file" {
			body += "\n\nYou can choose which emails you get under My profile in the portal."
		}
		return Rendered{Subject: subject, Body: body + footer}, nil
	case "contract_test":
		// The provider contract's own message (emailtest.Run); no outbox kind produces it.
		code := m.Data["code"]
		if !codeRE.MatchString(code) {
			return Rendered{}, bad{"code"}
		}
		return Rendered{Subject: "Email contract test", Body: "Email contract test " + code + footer}, nil
	}
	return Rendered{}, unsupported{string(m.Template)}
}

// String keeps rendered content out of logs.
func (r Rendered) String() string {
	return fmt.Sprintf("smtp.Rendered{subject %d chars}", len(r.Subject))
}
