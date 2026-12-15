//go:build integration

package apitest

import "net/http"

// seedDemoHelpdesk (IMP-117) gives the demo company fictional help desk tickets in every state and
// every category, made through the API: Suresh Babu handles the IT and Facilities queues, Priya
// Venkatesh HR and Lakshmi Sundaram Payroll; Asha, Arjun, Meena and Farhan raise tickets. Then the
// owner connection moves each ticket's times into the past, so the SLA meters and the reopen window
// show realistic values (one resolved ticket is past the window and reads as closed). Subjects
// follow the design's samples; no real request. Synthetic data only.
func seedDemoHelpdesk(e *Env) {
	e.T.Helper()
	var suresh, priya, lakshmi string
	if err := e.D.Owner(e.T).QueryRow(e.T.Context(), `SELECT
		(SELECT user_id::text FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0112'),
		(SELECT user_id::text FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0107'),
		(SELECT user_id::text FROM employees WHERE id = '00000000-0000-7000-8000-0000000d0108')`).Scan(&suresh, &priya, &lakshmi); err != nil {
		e.T.Fatal(err)
	}
	e.Grant(suresh, "helpdesk.it.handle", "helpdesk.facilities.handle")
	e.Grant(priya, "helpdesk.hr.handle")
	e.Grant(lakshmi, "helpdesk.payroll.handle")
	it := e.SignIn("suresh.babu@acubetech.example")
	hr := e.SignIn("priya.venkatesh@acubetech.example")
	pay := e.SignIn(demoApproverEmail)
	asha := e.SignIn("asha@tenant-a.example")
	arjun := e.SignIn("arjun.subramanian@acubetech.example")
	meena := e.SignIn("meena.krishnan@acubetech.example")
	farhan := e.SignIn("farhan.ahmed@acubetech.example")

	raise := func(s Session, key, category, priority, subject, details string) string {
		e.T.Helper()
		return JSON[struct{ Ticket struct{ ID string } }](e.T, e.Do(http.MethodPost, "/api/v1/me/tickets", s, map[string]any{
			"category": category, "priority": priority, "subject": subject, "details": details}, "Idempotency-Key", "demo-ticket-"+key), 201).Ticket.ID
	}
	act := func(s Session, id, action string, body any) {
		e.T.Helper()
		Status(e.T, e.Do(http.MethodPost, "/api/v1/tickets/"+id+"/"+action, s, body), 200, "demo help desk: "+action)
	}
	// back moves every time of a ticket (its messages and log too) back by ago, then its raising
	// further back by extra.
	back := func(id, ago, extra string) {
		e.T.Helper()
		e.Exec(`UPDATE helpdesk_tickets SET created_at = created_at - $2::interval - $3::interval, updated_at = updated_at - $2::interval,
			first_response_at = first_response_at - $2::interval, resolved_at = resolved_at - $2::interval, closed_at = closed_at - $2::interval WHERE id = $1`, id, ago, extra)
		e.Exec(`UPDATE helpdesk_messages SET created_at = created_at - $2::interval WHERE ticket_id = $1`, id, ago)
		e.Exec(`UPDATE helpdesk_ticket_events SET created_at = created_at - $2::interval - CASE WHEN kind = 'raised' THEN $3::interval ELSE interval '0' END
			WHERE ticket_id = $1`, id, ago, extra)
	}

	// In progress (IT, high): Suresh picked it up.
	vpn := raise(asha, "vpn", "it", "high", "VPN disconnects every 20 minutes",
		"Since Monday the VPN drops every 20 minutes when I work from home. Reconnecting works until the next drop.")
	act(it, vpn, "assign", nil)
	back(vpn, "5 hours", "1 hour")
	// Waiting on the requester (Payroll, normal): Lakshmi asked for the payslip.
	pt := raise(asha, "pt", "payroll", "normal", "Payslip shows wrong PT for November",
		"The professional tax on my November payslip looks higher than in October.")
	act(pay, pt, "ask", map[string]any{"message": "Could you share the November payslip PDF and the amount you expected?"})
	back(pt, "9 hours", "1 hour")
	// Resolved, within the reopen window (HR, low): Priya resolved it with a note.
	address := raise(asha, "address", "hr", "low", "Update permanent address",
		"I have moved. My new permanent address is in the attached form I will bring to HR.")
	act(hr, address, "assign", nil)
	act(hr, address, "resolve", map[string]any{"note": "Updated your permanent address on your record."})
	back(address, "1 day", "2 days")
	// Resolved long ago, so it reads as closed (IT, normal).
	monitor := raise(asha, "monitor", "it", "normal", "Monitor flickering",
		"The second monitor flickers every few seconds.")
	act(it, monitor, "assign", nil)
	act(it, monitor, "messages", map[string]any{"body": "Replaced the display cable at your desk."})
	act(it, monitor, "resolve", nil)
	back(monitor, "20 days", "1 day")
	// Open and unassigned, in each queue.
	card := raise(arjun, "card", "facilities", "normal", "Access card not working at gate 2",
		"My access card works at the main door but not at gate 2.")
	back(card, "3 hours", "0")
	form16 := raise(meena, "form16", "payroll", "normal", "Form 16 for previous employer",
		"I need to know how to add my previous employer's Form 16 for this year.")
	back(form16, "6 hours", "0")
	jira := raise(farhan, "jira", "it", "urgent", "Jira access for Claims Portal",
		"I cannot open the Claims Portal project in Jira; I am due to start on it today.")
	back(jira, "3 hours 36 minutes", "0")
	// In progress (HR, normal): Priya is on it.
	leave := raise(arjun, "leave", "hr", "normal", "Leave policy question for my team",
		"How does carry-forward work for earned leave at the end of the year?")
	act(hr, leave, "assign", nil)
	back(leave, "18 hours", "2 hours")
	// Closed by the requester while open (Facilities, low).
	chair := raise(meena, "chair", "facilities", "low", "Desk chair broken",
		"The height lever on my chair is broken.")
	act(meena, chair, "close", nil)
	back(chair, "4 days", "1 day")
	// Resolved, then closed by the requester (Payroll, low).
	advance := raise(farhan, "advance", "payroll", "low", "Salary advance repayment schedule",
		"How many instalments are left on my salary advance?")
	act(pay, advance, "resolve", map[string]any{"note": "Two instalments are left: December and January."})
	act(farhan, advance, "close", nil)
	back(advance, "2 days", "1 day")
}
