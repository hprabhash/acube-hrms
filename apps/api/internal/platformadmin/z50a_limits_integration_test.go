//go:build integration

package platformadmin_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type limits struct {
	State                    string
	TrialEndsOn, GraceEndsOn *string
	SeatLimit                *int
	SeatsUsed                int
}

// Z-50a (D-33; PLAT-003; IMP-359): platform administrators read and set a company's trial and seat
// limit, with a reason, in the platform log; null clears either; the state follows the dates.
func TestZ50aTrialAndSeatLimits(t *testing.T) {
	e := apitest.New(t)
	a := e.NewPlatformAdmin("nila@platform.example", "Nila Platform")
	v, _, _ := e.PlatformEnrolled(a)
	path := base + "/tenants/" + apitest.TenantA + "/limits"

	l := apitest.JSON[limits](t, e.P(http.MethodGet, path, v, nil), http.StatusOK)
	used := e.Count(`SELECT count(*) FROM employees WHERE tenant_id = $1 AND status IN ('probation', 'active', 'on_notice')`, apitest.TenantA)
	if l.State != "none" || l.TrialEndsOn != nil || l.SeatLimit != nil || l.SeatsUsed != used {
		t.Fatalf("no limits at first: %+v (used %d)", l, used)
	}
	today := time.Now().In(time.FixedZone("IST", 5*3600+1800)).Format("2006-01-02")
	end := time.Now().In(time.FixedZone("IST", 5*3600+1800)).AddDate(0, 0, 30).Format("2006-01-02")
	for name, body := range map[string]map[string]any{
		"no reason":    {"trialEndsOn": end, "seatLimit": 50, "reason": "  "},
		"zero seats":   {"trialEndsOn": end, "seatLimit": 0, "reason": "Trial"},
		"far future":   {"trialEndsOn": "2040-01-01", "seatLimit": 50, "reason": "Trial"},
		"extra fields": {"trialEndsOn": end, "seatLimit": 50, "reason": "Trial", "billing": true},
	} {
		apitest.Status(t, e.P(http.MethodPut, path, v, body), http.StatusUnprocessableEntity, name)
	}
	l = apitest.JSON[limits](t, e.P(http.MethodPut, path, v, map[string]any{"trialEndsOn": end, "seatLimit": 50, "reason": "Thirty-day trial"}), http.StatusOK)
	if l.State != "trial" || l.TrialEndsOn == nil || *l.TrialEndsOn != end || l.GraceEndsOn == nil || l.SeatLimit == nil || *l.SeatLimit != 50 {
		t.Fatalf("set: %+v (today %s)", l, today)
	}
	if n := e.Count(`SELECT count(*) FROM platform_audit_events WHERE action = 'platform.tenant_limits_set' AND target_tenant_id = $1 AND details ->> 'reason' = 'Thirty-day trial'`, apitest.TenantA); n != 1 {
		t.Fatalf("logged: %d", n)
	}
	// Past the trial and its grace, read-only; clearing the trial (converting it) ends that.
	e.Exec(`UPDATE tenants SET trial_ends_on = (now() AT TIME ZONE timezone)::date - 15 WHERE id = $1`, apitest.TenantA)
	if l = apitest.JSON[limits](t, e.P(http.MethodGet, path, v, nil), http.StatusOK); l.State != "read_only" {
		t.Fatalf("read-only: %+v", l)
	}
	l = apitest.JSON[limits](t, e.P(http.MethodPut, path, v, map[string]any{"trialEndsOn": nil, "seatLimit": nil, "reason": "Converted to a paid plan"}), http.StatusOK)
	if l.State != "none" || l.TrialEndsOn != nil || l.SeatLimit != nil {
		t.Fatalf("cleared: %+v", l)
	}
	apitest.Status(t, e.P(http.MethodGet, base+"/tenants/00000000-0000-7000-8000-0000000000ff/limits", v, nil), http.StatusNotFound, "unknown company")
	apitest.Status(t, e.P(http.MethodPut, base+"/tenants/00000000-0000-7000-8000-0000000000ff/limits", v, map[string]any{"trialEndsOn": nil, "seatLimit": nil, "reason": "x"}), http.StatusNotFound, "unknown company")
	// Only the platform: a tenant session is refused.
	if w := e.PlatformDo(http.MethodGet, path, nil, "", nil); w.Code != http.StatusUnauthorized {
		t.Fatalf("no platform session: %d", w.Code)
	}
}
