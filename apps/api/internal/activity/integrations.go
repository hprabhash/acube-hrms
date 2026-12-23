package activity

// The Integrations page (IMP-150; ADM-001): a fixed catalogue in code, each entry in its true
// state. Nothing is shown as connected that is not: Google needs the operator's client and the
// company switch, email shows SMTP (IMP-172), the demo console or "not set up", and the rest are not available,
// each with its reason and the requirement or decision behind it (BR-INT-001).

import (
	"context"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
)

// deliveryDays is the window of the email card's counts.
const deliveryDays = 7

// firstRelease is the source of what the owner left out of the first release (IMP-153): eSSL,
// the HDFC file, Teams and Slack. TRACES keeps BR-INT-001.
const firstRelease = "Owner decision 2026-12-16 (item 20)"

// unavailable lists what this release does not offer, with the reason and its source.
var unavailable = []api.Integration{
	{Key: api.IntegrationKeyMicrosoftSignIn, Name: "Microsoft 365 sign-in", Category: api.IntegrationCategorySignIn, Reason: api.IntegrationReasonDeferred, Source: "AUTH-015"},
	{Key: api.IntegrationKeyMicrosoftTeams, Name: "Microsoft Teams", Category: api.IntegrationCategoryNotifications, Reason: api.IntegrationReasonNotInFirstRelease, Source: firstRelease},
	{Key: api.IntegrationKeySlack, Name: "Slack", Category: api.IntegrationCategoryNotifications, Reason: api.IntegrationReasonNotInFirstRelease, Source: firstRelease},
	{Key: api.IntegrationKeyEsslBiometric, Name: "eSSL biometric devices", Category: api.IntegrationCategoryAttendance, Reason: api.IntegrationReasonNotInFirstRelease, Source: firstRelease},
	{Key: api.IntegrationKeyHdfcSalaryFile, Name: "HDFC salary file", Category: api.IntegrationCategoryPayroll, Reason: api.IntegrationReasonNotInFirstRelease, Source: firstRelease},
	{Key: api.IntegrationKeyTraces, Name: "TRACES", Category: api.IntegrationCategoryCompliance, Reason: api.IntegrationReasonBlocked, Source: "BR-INT-001"},
	{Key: api.IntegrationKeyJiraCloud, Name: "Jira Cloud", Category: api.IntegrationCategoryWork, Reason: api.IntegrationReasonNotPlanned, Source: "TIME-002"},
}

func (h *Handlers) ListIntegrations(ctx context.Context, _ api.ListIntegrationsRequestObject) (api.ListIntegrationsResponseObject, error) {
	out := api.IntegrationList{Data: []api.Integration{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAllSettings(ctx, tx); err != nil {
			return err
		}
		g, err := h.googleCard(ctx, tx)
		if err != nil {
			return err
		}
		m, err := emailCard(ctx, tx, h.deployment())
		if err != nil {
			return err
		}
		b, err := bankAdviceCard(ctx, tx)
		if err != nil {
			return err
		}
		out.Data = append(out.Data, g, m, b)
		for _, u := range unavailable {
			u.Status = api.NotAvailable
			out.Data = append(out.Data, u)
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListIntegrations200JSONResponse{Body: out}, nil
}

// googleCard: available only when the operator has set up the Google client, the company allows
// it and lists at least one of its own domains (D-36b); the linked-user count is a count only.
func (h *Handlers) googleCard(ctx context.Context, tx db.Tx) (api.Integration, error) {
	c := api.Integration{Key: api.IntegrationKeyGoogleSignIn, Name: "Google sign-in", Category: api.IntegrationCategorySignIn, Source: "AUTH-002"}
	g := api.GoogleIntegration{Configured: h.Auth.Google != nil}
	if err := tx.QueryRow(ctx, `SELECT coalesce((SELECT google_sign_in_allowed FROM organization_settings), true),
		coalesce((SELECT google_sign_in_domains FROM organization_settings), '{}'), app.google_linked_user_count()`).
		Scan(&g.Allowed, &g.Domains, &g.LinkedUsers); err != nil {
		return c, err
	}
	switch {
	case !g.Configured:
		c.Status, c.Reason = api.NotConfigured, api.IntegrationReasonOperatorSetup
	case !g.Allowed:
		c.Status, c.Reason = api.NotConfigured, api.IntegrationReasonCompanyOff
	case len(g.Domains) == 0: // D-36b: no company domain listed, so nobody signs in with Google
		c.Status, c.Reason = api.NotConfigured, api.IntegrationReasonNoDomains
	default:
		c.Status, c.Reason = api.Available, api.IntegrationReasonInUse
	}
	c.Google = &g
	return c, nil
}

// emailCard (IMP-172): with the operator's SMTP set up, "set up" only after a test email the server in
// use accepted, and "on" only when the company also turned sending on; without SMTP, the demo console
// when a mailer key is installed, otherwise not set up. With the last days' delivery counts by state
// (no recipient, subject or body).
func emailCard(ctx context.Context, tx db.Tx, dep email.Deployment) (api.Integration, error) {
	c := api.Integration{Key: api.IntegrationKeyEmailDelivery, Name: "Email delivery", Category: api.IntegrationCategoryNotifications, Source: "KL-28"}
	m := api.EmailIntegration{Delivery: api.EmailIntegrationDeliveryNone, Days: deliveryDays}
	var key, sending, verified bool
	if err := tx.QueryRow(ctx, `SELECT app.notification_email_configured(),
		coalesce((SELECT s.sending_enabled FROM email_sender_settings s WHERE s.tenant_id = app.current_tenant_id()), false),
		EXISTS (SELECT 1 FROM email_test_sends x WHERE x.tenant_id = app.current_tenant_id() AND x.server = $1 AND x.accepted_at IS NOT NULL)`, dep.Server).
		Scan(&key, &sending, &verified); err != nil {
		return c, err
	}
	m.SendingEnabled = &sending
	c.Status, c.Reason = api.NotConfigured, api.IntegrationReasonOperatorSetup
	switch {
	case dep.Configured() && key:
		m.Delivery = api.EmailIntegrationDeliverySmtp
		c.Source = "IMP-172"
		switch {
		case !verified:
			c.Reason = api.IntegrationReasonAwaitingTest
		case !sending:
			c.Reason = api.IntegrationReasonCompanyOff
		default:
			c.Status, c.Reason = api.Available, api.IntegrationReasonSmtpConfigured
		}
	case key:
		m.Delivery = api.EmailIntegrationDeliveryConsole
		c.Status, c.Reason = api.Available, api.IntegrationReasonConsoleDemo
	}
	rows, err := tx.Query(ctx, `SELECT status, coalesce(reason, ''), deliveries FROM app.notification_delivery_summary($1)`, deliveryDays)
	if err != nil {
		return c, err
	}
	defer rows.Close()
	d := &m.Deliveries
	for rows.Next() {
		var status, reason string
		var n int
		if err := rows.Scan(&status, &reason, &n); err != nil {
			return c, err
		}
		switch status {
		case "queued":
			d.Queued += n
		case "accepted":
			d.Accepted += n
		case "delivered":
			d.Delivered += n
		case "bounced":
			d.Bounced += n
		case "failed":
			d.Failed += n
		case "suppressed":
			d.Suppressed += n
			switch reason {
			case "company_switch":
				d.SuppressedBy.CompanySwitch += n
			case "template_switch":
				d.SuppressedBy.TemplateSwitch += n
			case "preference":
				d.SuppressedBy.Preference += n
			case "not_configured":
				d.SuppressedBy.NotConfigured += n
			case "sending_off":
				d.SuppressedBy.SendingOff += n
			case "user_disabled": // D-09 (Z-10)
				d.SuppressedBy.UserDisabled += n
			case "company_suspended":
				d.SuppressedBy.CompanySuspended += n
			}
		}
	}
	if err := rows.Err(); err != nil {
		return c, err
	}
	c.Email = &m
	return c, nil
}

// bankAdviceCard: the generic bank advice of a payroll run; the runs are linked only for those
// who may open them (all-branch payroll.runs.view, manage or approve, as the runs pages need).
func bankAdviceCard(ctx context.Context, tx db.Tx) (api.Integration, error) {
	c := api.Integration{Key: api.IntegrationKeyBankAdvice, Name: "Bank advice file", Category: api.IntegrationCategoryPayroll,
		Status: api.Available, Reason: api.IntegrationReasonGenericExport, Source: "PAY-011"}
	b := api.BankAdviceIntegration{Format: api.Generic}
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope('payroll.runs.view') OR app.bound_user_all_scope('payroll.runs.manage')
		OR app.bound_user_all_scope('payroll.runs.approve')`).Scan(&b.CanOpenRuns); err != nil {
		return c, err
	}
	c.BankAdvice = &b
	return c, nil
}

func emailNotConfigured() httpx.Problem {
	p := httpx.Conflict("email_not_configured", "Outgoing email is not set up")
	return p
}

// SendNotificationTemplateTest queues one test email of a template to the caller alone (IMP-150).
// Every attempt by an allowed caller counts toward 5 an hour per user.
func (h *Handlers) SendNotificationTemplateTest(ctx context.Context, req api.SendNotificationTemplateTestRequestObject) (api.SendNotificationTemplateTestResponseObject, error) {
	var outcome string
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAllSettings(ctx, tx); err != nil {
			return err
		}
		if err := h.Auth.Limit(ctx, ratelimit.TemplateTestPerUser, b.UserID); err != nil {
			return err
		}
		var known bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM app.notification_types WHERE notification_type = $1 AND email)`, req.NotificationType).Scan(&known); err != nil {
			return err
		}
		if !known {
			return module.NotFound()
		}
		if err := tx.QueryRow(ctx, `SELECT app.app_send_template_test($1)`, req.NotificationType).Scan(&outcome); err != nil {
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
	delivery := api.TemplateTestDeliveryConsole
	if h.Email.Configured() {
		delivery = api.TemplateTestDeliverySmtp
	}
	return api.SendNotificationTemplateTest200JSONResponse{Body: api.TemplateTest{Delivery: delivery}}, nil
}
