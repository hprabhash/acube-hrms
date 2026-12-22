//go:build integration

package activity_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-40e1 (owner decision D-30 (2)): the org admin's switch for scheduled report attachments, off by
// default, saved with the notification settings (so versioned, audited and lockable with them), and
// leaving the category switches as they were.
func TestReportAttachmentSwitch(t *testing.T) {
	e := apitest.New(t)
	e.Grant(e.User(apitest.TenantA, "att40e@tenant-a.example", "Settings admin"), "organization.settings.manage")
	s := e.SignIn("att40e@tenant-a.example")
	a := e.SignIn("Asha@tenant-a.example")
	const path = "/api/v1/notification-settings"
	type got struct {
		ReportAttachments bool
		Categories        []struct {
			Category string
			Enabled  bool
		}
	}
	if g := apitest.JSON[got](t, e.Do(http.MethodGet, path, s, nil), 200); g.ReportAttachments {
		t.Fatal("off by default")
	}
	apitest.Status(t, e.Do(http.MethodPut, path, a, map[string]any{"reportAttachments": true}), 403, "an employee changes nothing")
	g := apitest.JSON[got](t, e.Do(http.MethodPut, path, s, map[string]any{"reportAttachments": true}), 200)
	if !g.ReportAttachments {
		t.Fatal("switched on")
	}
	for _, c := range g.Categories {
		if !c.Enabled {
			t.Fatalf("the categories are untouched: %+v", g.Categories)
		}
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'notification.settings_updated' AND details->>'changed' = 'report_attachments'`); n != 1 {
		t.Fatalf("audited: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'notifications' AND (value->>'report_attachments')::boolean`); n != 1 {
		t.Fatalf("a new version of the notifications area: %d", n)
	}
	// Switching a category keeps the switch.
	g = apitest.JSON[got](t, e.Do(http.MethodPut, path, s, map[string]any{"categories": []map[string]any{{"category": "payroll", "enabled": false}}}), 200)
	if !g.ReportAttachments {
		t.Fatal("a category change kept the switch")
	}
}
