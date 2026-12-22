package activity

// Notifications beyond the inbox (IMP-135): mark all read, a person's email choices per
// category, and the company's email switches and templates. In-app notifications are always on;
// mandatory emails (an exit decision; the sign-in emails, which do not pass through here) ignore
// every switch. Precedence for the rest: the company switch, then the template switch, then the
// person's choice (app.notify applies it).

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const settingsManage = "organization.settings.manage"

// Categories in display order.
var categories = []api.NotificationCategory{api.NotificationCategoryApprovals, api.NotificationCategoryPayroll, api.NotificationCategorySystem, api.NotificationCategoryAnnouncements, api.NotificationCategoryHelpdesk}

// categoryOf is a category filter, nil for none; an unknown one is a 422 at /category.
func categoryOf(c *api.NotificationCategory) (*string, error) {
	if c == nil {
		return nil, nil
	}
	if !c.Valid() {
		return nil, module.Invalid("/category", "unknown", "Choose approvals, payroll, system, announcements or helpdesk.")
	}
	return module.Ptr(string(*c)), nil
}

func (h *Handlers) MarkAllMyNotificationsRead(ctx context.Context, req api.MarkAllMyNotificationsReadRequestObject) (api.MarkAllMyNotificationsReadResponseObject, error) {
	var n int64
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		category, err := categoryOf(req.Params.Category)
		if err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE notifications SET read_at = now()
			WHERE recipient_user_id = $1 AND read_at IS NULL AND ($2::text IS NULL OR category = $2)`, b.UserID, category)
		n = tag.RowsAffected()
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.MarkAllMyNotificationsRead200JSONResponse{Body: api.ReadAllResult{Marked: int(n)}}, nil
}

// ---- A person's preferences ----

// preferences lists every notification type in the app (always on, so mandatory there) and the
// person's email choice per category.
func preferences(ctx context.Context, tx db.Tx, b db.Binding) (api.PreferenceList, error) {
	out := api.PreferenceList{Data: []api.Preference{}, Email: []api.EmailPreference{}}
	rows, err := tx.Query(ctx, `SELECT notification_type FROM app.security_notification_types
		UNION ALL SELECT notification_type FROM app.notification_types ORDER BY 1`)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var t string
		if err := rows.Scan(&t); err != nil {
			return out, err
		}
		out.Data = append(out.Data, api.Preference{NotificationType: t, Channel: api.PreferenceChannelInApp, Enabled: true, Mandatory: true})
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	off := map[string]bool{}
	prows, err := tx.Query(ctx, `SELECT category FROM notification_preferences WHERE user_id = $1 AND NOT email_enabled`, b.UserID)
	if err != nil {
		return out, err
	}
	defer prows.Close()
	for prows.Next() {
		var c string
		if err := prows.Scan(&c); err != nil {
			return out, err
		}
		off[c] = true
	}
	if err := prows.Err(); err != nil {
		return out, err
	}
	for _, c := range categories {
		out.Email = append(out.Email, api.EmailPreference{Category: c, Enabled: !off[string(c)]})
	}
	return out, nil
}

func (h *Handlers) GetMyNotificationPreferences(ctx context.Context, _ api.GetMyNotificationPreferencesRequestObject) (api.GetMyNotificationPreferencesResponseObject, error) {
	var out api.PreferenceList
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		out, err = preferences(ctx, tx, b)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyNotificationPreferences200JSONResponse{Body: out}, nil
}

func mandatoryProblem(pointer, message string) error {
	p := httpx.Validation(httpx.FieldError{Pointer: pointer, Code: "mandatory", Message: message})
	p.Code, p.Type, p.Title = "mandatory_notification", "/problems/mandatory-notification", "This notification cannot be turned off"
	return module.Refuse(p)
}

// UpdateMyNotificationPreferences stores the email choices per category. In-app entries may only
// stay on (422 mandatory_notification otherwise); an in-app entry changes nothing, so only email
// choices are stored and audited.
func (h *Handlers) UpdateMyNotificationPreferences(ctx context.Context, req api.UpdateMyNotificationPreferencesRequestObject) (api.UpdateMyNotificationPreferencesResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("activity: no body")
	}
	var out api.PreferenceList
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		cur, err := preferences(ctx, tx, b)
		if err != nil {
			return err
		}
		known := map[string]bool{}
		for _, p := range cur.Data {
			known[p.NotificationType] = true
		}
		if req.Body.Data != nil {
			for i, u := range *req.Body.Data {
				at := fmt.Sprintf("/data/%d", i)
				if !known[u.NotificationType] {
					return module.Invalid(at+"/notificationType", "unknown", "There is no such notification to set.")
				}
				if string(u.Channel) != string(api.PreferenceChannelInApp) {
					return module.Invalid(at+"/channel", "per_category", "Email is chosen per category, under email.")
				}
				if !u.Enabled {
					return mandatoryProblem(at+"/enabled", "In-app notifications cannot be turned off.")
				}
			}
		}
		if req.Body.Email == nil {
			out = cur
			return nil
		}
		for _, e := range *req.Body.Email {
			if _, err := tx.Exec(ctx, `INSERT INTO notification_preferences (tenant_id, user_id, category, email_enabled) VALUES ($1, $2, $3, $4)
				ON CONFLICT (tenant_id, user_id, category) DO UPDATE SET email_enabled = EXCLUDED.email_enabled`,
				b.TenantID, b.UserID, string(e.Category), e.Enabled); err != nil {
				return err
			}
		}
		if out, err = preferences(ctx, tx, b); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "notification.preferences_updated", "user", b.UserID, httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateMyNotificationPreferences200JSONResponse{Body: out}, nil
}

// ---- The company's settings ----

var (
	placeholderRE = regexp.MustCompile(`\{(first_name|company|link)\}`)
	allowedText   = []api.NotificationSettingsPlaceholders{api.NotificationSettingsPlaceholdersFirstName, api.NotificationSettingsPlaceholdersCompany, api.NotificationSettingsPlaceholdersLink}
)

// checkTemplateText refuses a placeholder outside the allow-list and, in a subject, a line break.
func checkTemplateText(pointer, s string, subject bool) error {
	if strings.TrimSpace(s) == "" {
		return module.Invalid(pointer, "required", "Enter some text.")
	}
	if strings.ContainsAny(placeholderRE.ReplaceAllString(s, ""), "{}") {
		return module.Invalid(pointer, "placeholder", "Use only {first_name}, {company} and {link}.")
	}
	if strings.ContainsAny(s, "\t") || (subject && strings.ContainsAny(s, "\r\n")) {
		return module.Invalid(pointer, "line_break", "A subject is one line.")
	}
	return nil
}

// settings reads the company's notification email settings; smtp is whether the operator set up
// SMTP (IMP-172), which outgoing email then reads.
func settings(ctx context.Context, tx db.Tx, smtp bool) (api.NotificationSettings, error) {
	out := api.NotificationSettings{Categories: []api.EmailPreference{}, Templates: []api.NotificationTemplate{}, Placeholders: allowedText}
	on := map[string]bool{}
	var a, p, s, an, hd bool
	err := tx.QueryRow(ctx, `SELECT coalesce(bool_and(approvals_email), true), coalesce(bool_and(payroll_email), true), coalesce(bool_and(system_email), true),
		coalesce(bool_and(announcements_email), true), coalesce(bool_and(helpdesk_email), true), coalesce(bool_and(report_attachments), false)
		FROM notification_settings`).Scan(&a, &p, &s, &an, &hd, &out.ReportAttachments)
	if err != nil {
		return out, err
	}
	on["approvals"], on["payroll"], on["system"], on["announcements"], on["helpdesk"] = a, p, s, an, hd
	for _, c := range categories {
		out.Categories = append(out.Categories, api.EmailPreference{Category: c, Enabled: on[string(c)]})
	}
	rows, err := tx.Query(ctx, `SELECT t.notification_type, t.category, t.template_group, t.template_name, t.trigger_text,
			coalesce(x.subject, t.default_subject), coalesce(x.intro, t.default_intro), t.default_subject, t.default_intro,
			coalesce(x.enabled, true), t.mandatory, x.notification_type IS NOT NULL
		  FROM app.notification_types t LEFT JOIN notification_templates x ON x.notification_type = t.notification_type
		 WHERE t.email ORDER BY t.position`)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var t api.NotificationTemplate
		if err := rows.Scan(&t.NotificationType, &t.Category, &t.Group, &t.Name, &t.Trigger, &t.Subject, &t.Intro, &t.DefaultSubject,
			&t.DefaultIntro, &t.Enabled, &t.Mandatory, &t.Edited); err != nil {
			return out, err
		}
		out.Templates = append(out.Templates, t)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	var key bool
	if err := tx.QueryRow(ctx, `SELECT app.notification_email_configured()`).Scan(&key); err != nil {
		return out, err
	}
	out.OutgoingEmail.Delivery = api.NotificationSettingsOutgoingEmailDeliveryNone
	switch {
	case key && smtp:
		out.OutgoingEmail.Delivery = api.NotificationSettingsOutgoingEmailDeliverySmtp
	case key:
		out.OutgoingEmail.Delivery = api.NotificationSettingsOutgoingEmailDeliveryConsole
	}
	return out, nil
}

func (h *Handlers) GetNotificationSettings(ctx context.Context, _ api.GetNotificationSettingsRequestObject) (api.GetNotificationSettingsResponseObject, error) {
	var out api.NotificationSettings
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAllSettings(ctx, tx); err != nil {
			return err
		}
		var err error
		out, err = settings(ctx, tx, h.Email.Configured())
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetNotificationSettings200JSONResponse{Body: out}, nil
}

func needAllSettings(ctx context.Context, tx db.Tx) error {
	if err := module.Need(ctx, tx, settingsManage); err != nil {
		return err
	}
	var all bool
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, settingsManage).Scan(&all); err != nil {
		return err
	}
	if !all {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

func (h *Handlers) UpdateNotificationSettings(ctx context.Context, req api.UpdateNotificationSettingsRequestObject) (api.UpdateNotificationSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("activity: no body")
	}
	in := *req.Body
	var out api.NotificationSettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAllSettings(ctx, tx); err != nil {
			return err
		}
		cur, err := settings(ctx, tx, h.Email.Configured())
		if err != nil {
			return err
		}
		known := map[string]api.NotificationTemplate{}
		for _, t := range cur.Templates {
			known[t.NotificationType] = t
		}
		var changed []string
		if in.Templates != nil {
			for i, t := range *in.Templates {
				at := fmt.Sprintf("/templates/%d", i)
				k, ok := known[t.NotificationType]
				if !ok {
					return module.Invalid(at+"/notificationType", "unknown", "There is no such email.")
				}
				if err := checkTemplateText(at+"/subject", t.Subject, true); err != nil {
					return err
				}
				if err := checkTemplateText(at+"/intro", t.Intro, false); err != nil {
					return err
				}
				if k.Mandatory && !t.Enabled {
					return mandatoryProblem(at+"/enabled", "This email is mandatory and cannot be turned off.")
				}
				if _, err := tx.Exec(ctx, `INSERT INTO notification_templates (tenant_id, notification_type, subject, intro, enabled) VALUES ($1, $2, $3, $4, $5)
					ON CONFLICT (tenant_id, notification_type) DO UPDATE SET subject = EXCLUDED.subject, intro = EXCLUDED.intro, enabled = EXCLUDED.enabled`,
					b.TenantID, t.NotificationType, strings.TrimSpace(t.Subject), strings.TrimSpace(t.Intro), t.Enabled); err != nil {
					return err
				}
				changed = append(changed, t.NotificationType)
			}
		}
		if in.Categories != nil {
			on := map[string]bool{}
			for _, c := range cur.Categories {
				on[string(c.Category)] = c.Enabled
			}
			for _, c := range *in.Categories {
				on[string(c.Category)] = c.Enabled
			}
			if _, err := tx.Exec(ctx, `INSERT INTO notification_settings (tenant_id, approvals_email, payroll_email, system_email, announcements_email, helpdesk_email)
				VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (tenant_id) DO UPDATE SET approvals_email = EXCLUDED.approvals_email,
				payroll_email = EXCLUDED.payroll_email, system_email = EXCLUDED.system_email, announcements_email = EXCLUDED.announcements_email,
				helpdesk_email = EXCLUDED.helpdesk_email`, b.TenantID, on["approvals"], on["payroll"], on["system"], on["announcements"], on["helpdesk"]); err != nil {
				return err
			}
			changed = append(changed, "categories")
		}
		// Z-40e1 (D-30 (2)): the company's switch for scheduled report attachments.
		if in.ReportAttachments != nil {
			if _, err := tx.Exec(ctx, `INSERT INTO notification_settings (tenant_id, report_attachments) VALUES ($1, $2)
				ON CONFLICT (tenant_id) DO UPDATE SET report_attachments = EXCLUDED.report_attachments`, b.TenantID, *in.ReportAttachments); err != nil {
				return err
			}
			changed = append(changed, "report_attachments")
		}
		if out, err = settings(ctx, tx, h.Email.Configured()); err != nil {
			return err
		}
		return db.RecordAuditDetails(ctx, tx, b, "notification.settings_updated", "organization", "", httpx.RequestIDFrom(ctx),
			map[string]string{"changed": strings.Join(changed, ",")})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateNotificationSettings200JSONResponse{Body: out}, nil
}
