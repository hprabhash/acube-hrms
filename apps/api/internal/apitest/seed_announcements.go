//go:build integration

package apitest

import (
	"net/http"
	"time"
)

// seedDemoAnnouncements (IMP-115) has Priya Venkatesh, the HR manager, write fictional
// announcements in every state: two pinned posts to everyone, one to the Coimbatore branch, one
// scheduled three days ahead, an Engineering draft and an archived post; the published ones went
// out a few days ago, and Asha and Arjun have read some. Synthetic data only.
func seedDemoAnnouncements(e *Env) {
	e.T.Helper()
	var priyaUser, coimbatore, engineering string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT (SELECT user_id::text FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0107'),
		(SELECT id::text FROM branches WHERE tenant_id = $1 AND code = 'CBE'), (SELECT id::text FROM departments WHERE tenant_id = $1 AND name = 'Engineering')`,
		TenantA).Scan(&priyaUser, &coimbatore, &engineering); err != nil {
		e.T.Fatal(err)
	}
	e.Grant(priyaUser, "announcements.manage")
	priya := e.SignIn("priya.venkatesh@acubetech.example")
	post := func(key, title, body string, audience map[string]any, pinned bool, when string, publishAt any) string {
		e.T.Helper()
		return JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/hr/announcements", priya, map[string]any{
			"title": title, "body": body, "audience": audience, "pinned": pinned, "emailRequested": when != "draft",
			"when": when, "publishAt": publishAt}, "Idempotency-Key", "demo-announcement-"+key), 201).ID
	}
	everyone := map[string]any{"kind": "all"}
	holidays := post("holidays", "2027 holiday calendar is out",
		"The 2027 holiday calendar is published. Each branch has its own list; open Holidays to see yours and add the days to your calendar.",
		everyone, true, "now", nil)
	wfh := post("wfh", "Updated work-from-home guidelines",
		"From January, teams agree their office days with their manager. Book a desk at least a day ahead, and keep your status current in chat.",
		everyone, true, "now", nil)
	power := post("power", "Coimbatore office: power maintenance on Saturday",
		"The building will switch to generator power from 9 am to 1 pm on Saturday. Save your work and shut down desktops on Friday evening.",
		map[string]any{"kind": "branch", "id": coimbatore}, false, "now", nil)
	post("insurance", "Health insurance top-up: enrolment opens",
		"You can add a top-up to the group health cover for yourself and your family. The form and the premium table will be in your inbox.",
		everyone, false, "schedule", time.Now().Add(72*time.Hour).UTC().Format(time.RFC3339))
	post("allhands", "Engineering all-hands in January",
		"Agenda: the platform roadmap, the release calendar and the on-call rota. Send your questions to Asha by the end of the month.",
		map[string]any{"kind": "department", "id": engineering}, false, "draft", nil)
	potluck := post("potluck", "Deepavali potluck at the head office",
		"Bring a dish to share on Friday at 4 pm in the cafeteria. Sign up on the sheet at the front desk.",
		everyone, false, "now", nil)
	Status(e.T, e.Do(http.MethodPost, "/api/v1/hr/announcements/"+potluck+"/archive", priya, nil), 200, "demo announcements: archive the potluck")
	// They went out a few days ago (history, written by the owner connection).
	e.Exec(`UPDATE announcements SET published_at = now() - CASE id WHEN $1::uuid THEN interval '6 days' WHEN $2::uuid THEN interval '4 days'
		WHEN $3::uuid THEN interval '3 days' ELSE interval '40 days' END WHERE id IN ($1, $2, $3, $4)`, holidays, wfh, power, potluck)
	asha := e.SignIn("asha@tenant-a.example")
	arjun := e.SignIn("arjun.subramanian@acubetech.example")
	for _, r := range []struct {
		s  Session
		id string
	}{{asha, holidays}, {arjun, holidays}, {arjun, wfh}} {
		Status(e.T, e.Do(http.MethodPost, "/api/v1/announcements/"+r.id+"/read", r.s, nil), 200, "demo announcements: read")
	}
}
