//go:build integration

package leave_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-30a1 (KL-91 part; owner decision D-20 (2), (3)): a leave type's notice and document rule, with the
// defaults (earned leave 3 days' notice, the policy's sick leave a document beyond 2 days); a request
// made at short notice or longer than the document rule is accepted and flagged, as made.
func TestLeaveNoticeAndDocuments(t *testing.T) {
	e, h, _, a, cl := setup(t)
	type rule struct {
		ID, Version       string
		NoticeDays        int
		DocumentAfterDays *string
	}
	create := func(code, name string, extra map[string]any) rule {
		t.Helper()
		body := map[string]any{"code": code, "name": name, "paid": true, "annualDays": "12"}
		for k, v := range extra {
			body[k] = v
		}
		return apitest.JSON[rule](t, e.Do(http.MethodPost, "/api/v1/leave-types", h, body, "Idempotency-Key", "k-"+code), 201)
	}
	el := create("EL", "Earned leave", nil)
	sl := create("SL", "Sick leave", nil)
	ml := create("ML", "Marriage leave", map[string]any{"noticeDays": 10, "documentAfterDays": nil})
	if el.NoticeDays != 3 || el.DocumentAfterDays != nil || sl.NoticeDays != 0 || sl.DocumentAfterDays == nil || *sl.DocumentAfterDays != "2" ||
		ml.NoticeDays != 10 || ml.DocumentAfterDays != nil {
		t.Fatalf("defaults: %+v %+v %+v", el, sl, ml)
	}
	c := apitest.JSON[rule](t, e.Do(http.MethodPatch, "/api/v1/leave-types/"+cl.ID, h, map[string]any{"noticeDays": 2, "documentAfterDays": "1.5"}, "If-Match", cl.Version), 200)
	if c.NoticeDays != 2 || c.DocumentAfterDays == nil || *c.DocumentAfterDays != "1.5" {
		t.Fatalf("set: %+v", c)
	}
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/leave-types/"+cl.ID, h, map[string]any{"noticeDays": 91}, "If-Match", c.Version), 422, "at most 90")

	// Weekdays from the company's today: the first one at least a day away, and one 14 days or more away.
	days := e.Count(`SELECT (now() AT TIME ZONE timezone)::date - date '2000-01-01' FROM tenants WHERE id = $1`, apitest.TenantA)
	today := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, days)
	weekday := func(from int) time.Time {
		d := today.AddDate(0, 0, from)
		for d.Weekday() == time.Saturday || d.Weekday() == time.Sunday {
			d = d.AddDate(0, 0, 1)
		}
		return d
	}
	type request struct {
		ID                              string
		ShortNotice, CertificateMissing bool
	}
	apply := func(typeID string, from, to time.Time) request {
		t.Helper()
		return apitest.JSON[request](t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", a,
			map[string]any{"leaveTypeId": typeID, "startDate": from.Format(time.DateOnly), "endDate": to.Format(time.DateOnly)}), 201)
	}
	soon := weekday(1)
	// On a Friday the next weekday is Monday, three days away, which is not short notice; today
	// itself is then the weekday inside the notice (found failing on Friday 2026-12-25).
	if soon.Sub(today) >= 3*24*time.Hour {
		soon = weekday(0)
	}
	first := apply(el.ID, soon, soon)
	r := first
	if !r.ShortNotice || r.CertificateMissing {
		t.Fatalf("earned leave within 3 days: %+v", r)
	}
	later := weekday(14)
	if r := apply(el.ID, later, later); r.ShortNotice {
		t.Fatalf("earned leave two weeks ahead: %+v", r)
	}
	// Sick leave: three working days need a certificate, two do not.
	far := weekday(30)
	three := far
	for n := 1; n < 3; {
		three = three.AddDate(0, 0, 1)
		if three.Weekday() != time.Saturday && three.Weekday() != time.Sunday {
			n++
		}
	}
	if r := apply(sl.ID, far, three); !r.CertificateMissing || r.ShortNotice {
		t.Fatalf("three days of sick leave: %+v", r)
	}
	two := weekday(60)
	twoEnd := two.AddDate(0, 0, 1)
	for twoEnd.Weekday() == time.Saturday || twoEnd.Weekday() == time.Sunday {
		twoEnd = twoEnd.AddDate(0, 0, 1)
	}
	if r := apply(sl.ID, two, twoEnd); r.CertificateMissing {
		t.Fatalf("two days of sick leave: %+v", r)
	}
	// As made: a later change of the type's notice does not clear the flag.
	apitest.Status(t, e.Do(http.MethodPatch, "/api/v1/leave-types/"+el.ID, h, map[string]any{"noticeDays": 0}, "If-Match", el.Version), 200, "no notice now")
	if got := apitest.JSON[request](t, e.Do(http.MethodGet, "/api/v1/leave/requests/"+first.ID, h, nil), 200); !got.ShortNotice {
		t.Fatalf("HR sees the flag: %+v", got)
	}
}
