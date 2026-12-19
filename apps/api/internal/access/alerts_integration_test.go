//go:build integration

package access_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-09c (D-08): 20 refused requests by one signed-in person within 10 minutes alert the
// company's org admins, once, naming no one. Another company hears nothing.
func TestRepeatedDenialsAlertTheCompanysAdmins(t *testing.T) {
	e := apitest.New(t)
	admin(e)
	other := e.User(apitest.TenantA, "nobody@tenant-a.example", "Nobody")
	e.GrantRoleKey(other, "employee")
	n := e.SignIn("nobody@tenant-a.example")
	alerts := func() int {
		return e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'security.denials_alert' AND recipient_user_id = $1`, apitest.UserA1)
	}
	for i := 0; i < 19; i++ {
		apitest.Status(t, e.Do(http.MethodGet, "/api/v1/roles", n, nil), 403, "roles without access.roles.view")
	}
	if got := alerts(); got != 0 {
		t.Fatalf("%d alerts after 19 denials", got)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/roles", n, nil), 403, "the 20th")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/roles", n, nil), 403, "the 21st")
	if got := alerts(); got != 1 {
		t.Fatalf("%d alerts after 21 denials, want 1", got)
	}
	if got := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'security.denials_alert' AND (recipient_user_id = $1 OR tenant_id = $2)`, other, apitest.TenantB); got != 0 {
		t.Fatalf("%d alerts to the person refused or to another company", got)
	}
	if got := e.Count(`SELECT count(*) FROM notifications WHERE notification_type = 'security.denials_alert' AND title ~ 'Nobody|nobody@'`); got != 0 {
		t.Fatal("the alert names the person")
	}
}
