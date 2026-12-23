//go:build integration

package timesheets_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-92b (owner decision D-45; KL-137; TIME-007): a project's entries list and the hours export show
// each entry's Done %, as entered and never averaged. An entry in a week whose rules hide Done %
// has none (blank in the file).
func TestDonePercentOnProjectEntries(t *testing.T) {
	e, _, hr, _, a := rulesSetup(t)
	apitest.JSON[entry](t, add(e, a, week, body("2026-11-30", pos, 8, 8)), 201)
	later := change(t, e, hr, func(x *tsSettings) { x.DonePercentEnabled = true }).ChangesApplyFrom
	b := body(later, pos, 6, 7)
	b["donePercent"] = 40
	apitest.JSON[ruledEntry](t, add(e, a, later, b), 201)

	viewer := e.User(apitest.TenantA, "hrview@tenant-a.example", "HR viewer")
	e.Grant(viewer, "timesheets.view", "timesheets.export")
	s := e.SignIn("hrview@tenant-a.example")

	type listed struct {
		Data []struct {
			WorkDate    string
			DonePercent *int
		}
	}
	got := apitest.JSON[listed](t, e.Do(http.MethodGet, "/api/v1/projects/"+pos+"/timesheet-entries?from=2026-11-30&to="+addDays(later, 6), s, nil), 200)
	if len(got.Data) != 2 || got.Data[0].DonePercent != nil || got.Data[1].DonePercent == nil || *got.Data[1].DonePercent != 40 {
		t.Fatalf("entries: %+v", got.Data)
	}

	type export struct {
		FileID string
		Rows   int
	}
	for _, rng := range []map[string]any{
		{"from": "2026-11-30", "to": addDays(later, 6)},
		{"from": "2026-11-30", "to": addDays(later, 6), "projectId": pos},
	} {
		x := apitest.JSON[export](t, e.Do(http.MethodPost, "/api/v1/timesheets/exports", s, rng), 200)
		raw := string(e.Download(s, x.FileID))
		if !strings.HasPrefix(raw, "\ufeffEmployee code,Employee,Date,Project code,Project,Client,Jira,Title,Estimated hours,Actual hours,Done %,Note,Week status\r\n") {
			t.Fatalf("header: %q", raw)
		}
		if !strings.Contains(raw, ",8,8,,,Draft\r\n") || !strings.Contains(raw, ","+later+",") || !strings.Contains(raw, ",6,7,40,") {
			t.Fatalf("Done %% per entry (%v): %q", rng, raw)
		}
	}
}

// addDays moves a yyyy-mm-dd date by n days.
func addDays(d string, n int) string {
	t, err := time.Parse(time.DateOnly, d)
	if err != nil {
		panic(err)
	}
	return t.AddDate(0, 0, n).Format(time.DateOnly)
}
