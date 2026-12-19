//go:build integration

package apitest

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

// IMP-126b: in each browser company the seed's leaver, Sana S, is ready to settle. This month's
// payroll run (the payroll journey's, opened first in name order) leaves her out; once the
// settings are saved, as that journey saves them, Pooja Payroll opens and computes her
// settlement, Charan Checker approves it, Pooja exports the bank advice and marks it paid, and
// Hema HR reads it and downloads the statement and both letters. Fictional data.
func TestSeedBrowserLeaverSettles(t *testing.T) {
	e := New(t)
	SeedBrowser(e)
	for _, c := range []struct{ tenant, domain, code string }{
		{TenantA, "tenant-a.example", "ATS-000905"},
		{TenantB, "tenant-b.example", "TBX-000905"},
	} {
		var today, lwd time.Time
		var exit string
		if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT (now() AT TIME ZONE t.timezone)::date, x.final_lwd, x.id::text
			FROM tenants t JOIN exit_cases x ON x.tenant_id = t.id JOIN employees p ON p.id = x.employee_id
			WHERE t.id = $1 AND p.employee_code = $2 AND p.first_name = 'Sana' AND p.user_id IS NULL
			  AND x.status = 'clearing' AND x.confirmed_by = (SELECT id FROM users WHERE email = $3)`,
			c.tenant, c.code, "hr@"+c.domain).Scan(&today, &lwd, &exit); err != nil {
			t.Fatalf("%s: Sana's exit confirmed by Hema: %v", c.domain, err)
		}
		month := time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC)
		if lwd.After(today.AddDate(0, 0, -3)) || !lwd.Before(month) {
			t.Fatalf("%s: Sana's last working day %s: at least three days before %s and before this month", c.domain, lwd.Format(time.DateOnly), today.Format(time.DateOnly))
		}

		pay, chk, hr := e.SignIn("pay@"+c.domain), e.SignIn("chk@"+c.domain), e.SignIn("hr@"+c.domain)
		// The payroll journey finds no settings, saves them, and runs this month for Kavin and Nila.
		if n := e.Count(`SELECT count(*) FROM payroll_settings WHERE tenant_id = $1`, c.tenant); n != 0 {
			t.Fatalf("%s: the seed saved payroll settings, which the payroll journey saves", c.domain)
		}
		Status(t, e.Do(http.MethodPut, "/api/v1/payroll/settings", pay, map[string]any{"payDay": 30, "payableDaysBasis": "calendar", "pfEnabled": true,
			"esiEnabled": true, "ptCode": "TN-CHENNAI", "lwfState": "TN", "defaultRegime": "new"}), 200, c.domain+": save settings")
		run := JSON[struct{ ID string }](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{
			"period": month.Format("2006-01"), "payDate": month.AddDate(0, 1, -1).Format(time.DateOnly)}), 201)
		Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+run.ID+"/compute", pay, nil), 200, c.domain+": compute this month")
		if n := e.Count(`SELECT count(*) FROM payroll_run_lines l JOIN employees p ON p.id = l.employee_id WHERE l.run_id = $1 AND p.employee_code = $2`, run.ID, c.code); n != 0 {
			t.Fatalf("%s: this month's run pays Sana", c.domain)
		}

		// Pooja finds her ready to settle and opens it, computed, with no problems.
		list := JSON[struct{ ToSettle []struct{ ExitId string } }](t, e.Do(http.MethodGet, "/api/v1/payroll/settlements", pay, nil), 200)
		if len(list.ToSettle) != 1 || list.ToSettle[0].ExitId != exit {
			t.Fatalf("%s: to settle: %+v", c.domain, list)
		}
		type detail struct {
			RunId, Status, RunStatus, Net string
			Problems                      []string
		}
		st := JSON[detail](t, e.Do(http.MethodPost, "/api/v1/payroll/settlements", pay, map[string]any{"exitId": exit, "payDate": today.Format(time.DateOnly)}), 201)
		if st.Status != "settling" || st.RunStatus != "computed" || len(st.Problems) != 0 || st.Net == "" || strings.HasPrefix(st.Net, "-") || st.Net == "0.00" {
			t.Fatalf("%s: opened: %+v", c.domain, st)
		}
		base := "/api/v1/payroll/settlements/" + st.RunId
		JSON[detail](t, e.Do(http.MethodPost, base+"/compute", pay, map[string]any{}), 200)

		// Charan approves it; Pooja pays it through the bank advice and marks it paid.
		if st = JSON[detail](t, e.Do(http.MethodPost, base+"/approve", chk, nil), 200); st.Status != "settled" {
			t.Fatalf("%s: approved: %+v", c.domain, st)
		}
		Status(t, e.Do(http.MethodGet, base+"/statement", chk, nil), 200, c.domain+": Charan's statement")
		// The bank advice is a private export file of Pooja's (D-08), with the account in full.
		advice := JSON[struct{ FileID string }](t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+st.RunId+"/bank-advice", pay, nil), 200)
		if got := string(e.Download(pay, advice.FileID)); !strings.Contains(got, "Sana S") || !strings.Contains(got, "50100055556789") {
			t.Fatalf("%s: bank advice: %s", c.domain, got)
		}
		Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+st.RunId+"/disburse", pay, nil), 200, c.domain+": paid")

		// Hema reads it on the exit and issues the statement and both letters.
		if got := JSON[detail](t, e.Do(http.MethodGet, "/api/v1/hr/exits/"+exit+"/settlement", hr, nil), 200); got.Status != "closed" || got.RunId != st.RunId {
			t.Fatalf("%s: Hema's view: %+v", c.domain, got)
		}
		for _, path := range []string{"/settlement/statement", "/letters/service_certificate", "/letters/relieving_letter"} {
			if w := e.Do(http.MethodGet, "/api/v1/hr/exits/"+exit+path, hr, nil); w.Code != 200 || !strings.HasPrefix(w.Body.String(), "%PDF-") {
				t.Fatalf("%s: %s: %d", c.domain, path, w.Code)
			}
		}
	}
}
