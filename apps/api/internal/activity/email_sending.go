package activity

// Email sending (IMP-172; owner decision 2026-12-16 item 20, KL-28): the company's switch and sender
// for notification email over the operator's SMTP server, area email of the policy settings
// framework (IMP-152: versioned at commit by the database, audited here, lockable by an org admin,
// ACB11 answered 409 setting_locked). Sending is off by default. Turning it on needs the operator's
// SMTP set-up and a test email the server in use accepted. The server and its credentials are the
// deployment's secrets: never stored by the company, never answered, never logged.

import (
	"context"
	"errors"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
)

func (x problem) VisitGetEmailSendingResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateEmailSendingResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitSendEmailTestResponse(w http.ResponseWriter) error      { return x.Write(w) }

// deployment is the operator's SMTP set-up, or an empty one (nothing configured).
func (h *Handlers) deployment() email.Deployment {
	if h.Email == nil {
		return email.Deployment{}
	}
	return *h.Email
}

func readEmailSending(ctx context.Context, tx db.Tx, d email.Deployment) (api.EmailSending, time.Time, error) {
	s := api.EmailSending{SmtpConfigured: d.Configured(), FromDomains: []string{}}
	var v time.Time
	// The company filter is explicit as well as row-level security's.
	err := tx.QueryRow(ctx, `SELECT s.sending_enabled, s.from_name, s.from_address, s.reply_to, s.updated_at,
		(SELECT t.name FROM tenants t WHERE t.id = s.tenant_id),
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'email' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'email')),
		coalesce((SELECT max(x.version) FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'email'), 0)
		FROM email_sender_settings s WHERE s.tenant_id = app.current_tenant_id()`).
		Scan(&s.SendingEnabled, &s.FromName, &s.FromAddress, &s.ReplyTo, &v, &s.CompanyName, &s.Source, &s.SettingsVersion)
	if err != nil {
		return s, v, err
	}
	if s.SmtpConfigured {
		s.DeploymentFrom = module.Ptr(d.DefaultFrom)
		s.FromDomains = append(s.FromDomains, d.FromDomains...)
		var created time.Time
		var accepted, failed *time.Time
		err := tx.QueryRow(ctx, `SELECT created_at, accepted_at, failed_at FROM email_test_sends
			WHERE tenant_id = app.current_tenant_id() AND server = $1 ORDER BY created_at DESC LIMIT 1`, d.Server).Scan(&created, &accepted, &failed)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			return s, v, err
		default:
			t := api.EmailTestStatus{RequestedAt: created, Status: api.EmailTestStatusStatus("queued")}
			if accepted != nil {
				t.Status = api.EmailTestStatusStatus("accepted")
			} else if failed != nil {
				t.Status = api.EmailTestStatusStatus("failed")
			}
			s.LastTest = &t
		}
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM email_test_sends WHERE tenant_id = app.current_tenant_id()
			AND server = $1 AND accepted_at IS NOT NULL)`, d.Server).Scan(&s.Verified); err != nil {
			return s, v, err
		}
	}
	s.Version = module.ETag(v)
	return s, v, nil
}

func (h *Handlers) GetEmailSending(ctx context.Context, _ api.GetEmailSendingRequestObject) (api.GetEmailSendingResponseObject, error) {
	var s api.EmailSending
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAllSettings(ctx, tx); err != nil {
			return err
		}
		var err error
		s, v, err = readEmailSending(ctx, tx, h.deployment())
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetEmailSending200JSONResponse{Body: s, Headers: api.GetEmailSending200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// senderName is the From name as given: blank is none; no control character, angle bracket, quote
// or backslash (the database checks again), at most 80 characters.
func senderName(p *string) (*string, error) {
	if p == nil || strings.TrimSpace(*p) == "" {
		return nil, nil
	}
	n := strings.TrimSpace(*p)
	if utf8.RuneCountInString(n) > 80 {
		return nil, module.Invalid("/fromName", "length", "Use at most 80 characters.")
	}
	for _, r := range n {
		if unicode.IsControl(r) || strings.ContainsRune(`<>"\`, r) {
			return nil, module.Invalid("/fromName", "character", "Use letters, digits, spaces and simple punctuation only.")
		}
	}
	return &n, nil
}

func plainAddress(p *string, pointer string) (*string, error) {
	if p == nil || strings.TrimSpace(*p) == "" {
		return nil, nil
	}
	a := strings.TrimSpace(*p)
	if !email.ValidAddress(a) {
		return nil, module.Invalid(pointer, "format", "Enter one email address, such as people@example.com.")
	}
	return &a, nil
}

func sameText(a, b *string) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}

func (h *Handlers) UpdateEmailSending(ctx context.Context, req api.UpdateEmailSendingRequestObject) (api.UpdateEmailSendingResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("activity: no body")
	}
	d := h.deployment()
	var s api.EmailSending
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAllSettings(ctx, tx); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		name, err := senderName(req.Body.FromName)
		if err != nil {
			return err
		}
		from, err := plainAddress(req.Body.FromAddress, "/fromAddress")
		if err != nil {
			return err
		}
		if from != nil && d.Configured() && !d.FromAllowed(*from) {
			return module.Invalid("/fromAddress", "from_domain", "Use an address at "+strings.Join(d.FromDomains, " or ")+".")
		}
		reply, err := plainAddress(req.Body.ReplyTo, "/replyTo")
		if err != nil {
			return err
		}
		current, _, err := readEmailSending(ctx, tx, d)
		if err != nil {
			return err
		}
		on := req.Body.SendingEnabled
		if on && !current.SendingEnabled {
			if !d.Configured() {
				return module.Refuse(emailNotConfigured())
			}
			if !current.Verified {
				return module.Conflict("email_not_verified", "Send a test email and check it arrives before turning sending on")
			}
		}
		var changed []string
		if on != current.SendingEnabled {
			changed = append(changed, "sendingEnabled")
		}
		if !sameText(name, current.FromName) {
			changed = append(changed, "fromName")
		}
		if !sameText(from, current.FromAddress) {
			changed = append(changed, "fromAddress")
		}
		if !sameText(reply, current.ReplyTo) {
			changed = append(changed, "replyTo")
		}
		if len(changed) == 0 {
			// Nothing changed: no new version, nothing to audit.
			if current.Version != module.ETag(version) {
				return module.Refuse(httpx.StaleVersion())
			}
			s, v, err = readEmailSending(ctx, tx, d)
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE email_sender_settings SET sending_enabled = $2, from_name = $3, from_address = $4, reply_to = $5
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`, version, on, name, from, reply)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, v, err = readEmailSending(ctx, tx, d); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger).
		s.Source = "Company setting"
		s.SettingsVersion++
		sort.Strings(changed)
		// The details name the fields only, never an address.
		return db.RecordAuditDetails(ctx, tx, b, "email.sending_updated", "email_sender_settings", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"sendingEnabled": strconv.FormatBool(on), "changed": strings.Join(changed, ","), "settingsVersion": strconv.Itoa(s.SettingsVersion)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateEmailSending200JSONResponse{Body: s, Headers: api.UpdateEmailSending200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// SendEmailTest queues one test email to the caller alone for the SMTP server in use. Every attempt
// by an allowed caller counts toward 5 an hour per user.
func (h *Handlers) SendEmailTest(ctx context.Context, _ api.SendEmailTestRequestObject) (api.SendEmailTestResponseObject, error) {
	d := h.deployment()
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAllSettings(ctx, tx); err != nil {
			return err
		}
		if err := h.Auth.Limit(ctx, ratelimit.EmailTestPerUser, b.UserID); err != nil {
			return err
		}
		if !d.Configured() {
			return module.Refuse(emailNotConfigured())
		}
		var outcome string
		if err := tx.QueryRow(ctx, `SELECT app.app_send_email_test($1)`, d.Server).Scan(&outcome); err != nil {
			return err
		}
		if outcome != "queued" {
			return module.Refuse(emailNotConfigured())
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SendEmailTest200JSONResponse{Body: api.EmailTestSent{Status: api.EmailTestSentStatus("queued")}}, nil
}
