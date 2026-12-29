//go:build integration

package serve_test

import (
	"bytes"
	"context"
	"io"
	"log/slog"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/mailer"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// TestServeDemo serves the whole API for manual testing on this machine (pnpm demo, which
// runs scripts/demo.mjs): a fresh copy of the synthetic test database, the fixture users
// with a known password, and the real outbox mailer with a console sender, so reset and
// invitation links appear in the terminal. It runs only when ACUBE_DEMO_API_ADDR is set,
// listens on loopback only, and stops on Ctrl+C, on the launcher's shutdown call or after
// ACUBE_DEMO_TTL (default 8 hours); the database is then dropped as after any test. Test
// infrastructure only: none of this is compiled into the API.
func TestServeDemo(t *testing.T) {
	addr := os.Getenv("ACUBE_DEMO_API_ADDR")
	if addr == "" {
		t.Skip("ACUBE_DEMO_API_ADDR is not set")
	}
	cfg := apitest.ServeConfig(t, addr, os.Getenv("ACUBE_DEMO_ORIGIN"), os.Getenv("ACUBE_DEMO_SHUTDOWN_TOKEN"), os.Getenv("ACUBE_DEMO_TTL"), 8*time.Hour)
	e := apitest.NewFor(t, cfg.Origin)
	dec, err := mailer.NewPGPDecrypter(e.MailerKey())
	if err != nil {
		t.Fatal(err)
	}
	apitest.SeedDemo(e)
	apitest.SeedPlatform(e, true) // the platform zone's demo admins and companies (IMP-129)
	ctx, cancel := context.WithCancel(context.Background())
	m := &mailer.Mailer{
		Store:     mailer.NewPGStore(e.D.Pool(t, testdb.Mailer)),
		Decrypter: dec,
		Sender:    &apitest.ConsoleSender{Origin: cfg.Origin, Out: os.Stdout},
		Log:       slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
	apitest.DemoInvite(e)
	mailed := make(chan struct{})
	go func() { defer close(mailed); _ = m.Run(ctx, time.Second) }()
	// Registered after the database's cleanup, so it runs first: the mailer lets go of its
	// connections before the database is dropped, even when serving fails (M5).
	t.Cleanup(func() { cancel(); <-mailed })
	apitest.ServeUntilStopped(t, e, cfg)
}

// TestServeForBrowserTests serves the whole API, over a fresh test database with the
// synthetic fixtures, for the web app's browser tests (apps/web/playwright.real-api.config.ts).
// It runs only when ACUBE_E2E_API_ADDR is set, listens on loopback only, and stops when the
// browser tests post to /__e2e/shutdown with the per-run secret in ACUBE_E2E_SHUTDOWN_TOKEN
// (or on Ctrl+C, or after ACUBE_E2E_TTL, default 30 minutes), so the test database is
// dropped as usual. Test infrastructure only.
func TestServeForBrowserTests(t *testing.T) {
	addr := os.Getenv("ACUBE_E2E_API_ADDR")
	if addr == "" {
		t.Skip("ACUBE_E2E_API_ADDR is not set")
	}
	o := apitest.ServeConfig(t, addr, os.Getenv("ACUBE_E2E_ORIGIN"), os.Getenv("ACUBE_E2E_SHUTDOWN_TOKEN"), os.Getenv("ACUBE_E2E_TTL"), 30*time.Minute)
	e := apitest.NewFor(t, o.Origin)
	e.MailerKey() // reset requests queue their email
	apitest.SeedBrowser(e)
	apitest.SeedPlatform(e, false) // the platform journey's admins (IMP-130)
	apitest.ServeUntilStopped(t, e, o)
}

// The demo data loads into a fresh database (the demo would fail to start otherwise), and
// Asha sees her branch's published holidays.
func TestSeedDemo(t *testing.T) {
	e := apitest.New(t)
	apitest.SeedDemo(e)
	// IMP-135: every demo employee with a sign-in (before the browser seed adds its own) has
	// notifications in each of the five categories, some unread; the bell counts them.
	if n := e.Count(`SELECT count(*) FROM users u WHERE u.tenant_id = $1 AND u.status = 'active'
		AND EXISTS (SELECT 1 FROM employees m WHERE m.tenant_id = u.tenant_id AND m.user_id = u.id)
		AND (SELECT count(DISTINCT n.category) FROM notifications n WHERE n.recipient_user_id = u.id) < 5`, apitest.TenantA); n != 0 {
		t.Fatalf("%d demo employees without the notification spread", n)
	}
	if u := apitest.JSON[struct{ Unread int }](t, e.Do(http.MethodGet, "/api/v1/me/notifications/unread-count", e.SignIn("asha@tenant-a.example"), nil), 200).Unread; u < 3 {
		t.Fatalf("Asha's bell: %d unread", u)
	}
	apitest.SeedBrowser(e)
	s := e.SignIn("asha@tenant-a.example")
	got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/holidays?year=2026", s, nil), 200, "my holidays")
	if !strings.Contains(got, "Pongal") || !strings.Contains(got, "Christmas") {
		t.Fatal(got)
	}
	// IMP-419: the company's own list for 2027 (owner, 2026-12-29), published for every branch.
	y27 := apitest.JSON[struct{ Data []struct{ Date, Name string } }](t, e.Do(http.MethodGet, "/api/v1/me/holidays?year=2027", s, nil), 200)
	if len(y27.Data) != 9 || y27.Data[0].Date != "2027-01-15" || y27.Data[0].Name != "Makara Sankranthi / Pongal" || y27.Data[8].Date != "2027-12-24" {
		t.Fatalf("the 2027 holidays: %+v", y27.Data)
	}
	if n := e.Count(`SELECT count(*) FROM branches WHERE tenant_id = $1`, apitest.TenantA); n != 4 {
		t.Fatalf("%d branches", n)
	}
	// The demo people: Asha and twelve more, and the browser seed's device holder Devi (S13),
	// payslip reader Kavin (IMP-086) and held-salary Nila (IMP-090), each with a position today,
	// in the directory.
	// The demo joiners (IMP-121) are employee records too: seven more, of whom the five not yet
	// joined and the withdrawn Vikram have no position today; Deepa, joined, has hers.
	// The browser seed adds the help desk requester Tara (IMP-117) and the joiner Jaya, who joins
	// today, so she has her position (IMP-122's real-API journey).
	// The demo exits (IMP-124) add three former employees, each with the position they held, and the
	// browser seed adds the leaver Leela, who resigns in the exits journey, and Sana, whose
	// settlement the settlement journey runs (IMP-126b). The resource planner journey (IMP-141)
	// adds its project manager Karthik P, Arjun P and Kavya P, and the profile changes journey
	// (IMP-143) Uma U, the shifts journey (IMP-147) Ishaan I, and the attendance flags journey
	// (IMP-157) Farah F, and the appraisals journey (IMP-183) Manu M and Esha E, who reports to him.
	// The erasure journey (IMP-186) adds the former employee Leena L, with no position.
	dir := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/employees?limit=50", s, nil), 200, "directory")
	if strings.Count(dir, `"firstName"`) != 39 || strings.Count(dir, `"position":null`) != 7 ||
		strings.Count(dir, `"position":null,"preferredName":null,"status":"onboarding"`) != 5 ||
		strings.Count(dir, `"position":null,"preferredName":null,"status":"exited"`) != 2 {
		t.Fatal(dir)
	}
	// Asha can add a person: the next ID follows the highest code in use. Since Z-41a (D-32 (2),
	// (4)) that is past the browser seed's own codes (ATS-000900 to ATS-000922), then its joiner
	// Jaya (ATS-000923); before, it followed the demo joiners and Jaya at ATS-000120.
	created := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/employees", s, map[string]any{"firstName": "New", "lastName": "Joiner",
		"joiningDate": "2026-12-14", "status": "probation", "position": map[string]any{
			"branchId": "00000000-0000-7000-8000-0000000000a2", "departmentId": "00000000-0000-7000-8000-0000000000a3", "designationId": "00000000-0000-7000-8000-0000000000a4"}}), 201, "create")
	if !strings.Contains(created, "ATS-000924") {
		t.Fatal(created)
	}
	// Demo leave: Asha's approvals inbox holds two colleagues' requests; Priya, her manager,
	// holds Asha's pending one; Asha's casual leave shows two days taken.
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", s, nil), 200, "Asha's inbox"); strings.Count(got, `"requestType":"leave.request"`) != 2 {
		t.Fatal(got)
	}
	// Priya signs in once here: the demo seed's own sign-ins use most of her limit (10 in 15 minutes).
	priya := e.SignIn("priya.venkatesh@acubetech.example")
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", priya, nil), 200, "Priya's inbox"); strings.Count(got, `"requestType":"leave.request"`) != 1 {
		t.Fatal(got)
	}
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/leave/balances?year=2026", s, nil), 200, "balances"); !strings.Contains(got, `"taken":"2"`) {
		t.Fatal(got)
	}
	// A colleague applies; with no manager who can sign in, an HR approver is found.
	m := e.SignIn("meena.krishnan@acubetech.example")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/leave/requests", m, map[string]any{"leaveTypeId": "00000000-0000-7000-8000-0000000f0001",
		"startDate": "2027-02-01", "endDate": "2027-02-02"}, "Idempotency-Key", "demo-1"), 201, "Meena applies")

	// Demo attendance: Arjun's correction waits for Asha and Asha's for Priya; Asha's month
	// shows worked days and the day her correction is for; she can check in now.
	for who, sess := range map[string]apitest.Session{"Asha": s, "Priya": priya} {
		if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", sess, nil), 200, who); strings.Count(got, `"requestType":"attendance.correction"`) != 1 {
			t.Fatal(who, got)
		}
	}
	got = apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/attendance/corrections", s, nil), 200, "Asha's corrections")
	if strings.Count(got, `"status":"pending"`) != 1 {
		t.Fatal(got)
	}
	if e.Count(`SELECT count(DISTINCT employee_id) FROM attendance_punches`) != 4 || e.Count(`SELECT count(*) FROM attendance_punches WHERE employee_id = $1`, "00000000-0000-7000-8000-0000000000a5") < 20 {
		t.Fatal("demo punches")
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/attendance/punches", s, map[string]any{"direction": "in"}), 201, "Asha checks in")

	// Demo timesheets: Arjun's last week waits for Asha; Asha's recent weeks show an
	// approved one; Meena's last week was returned with a reason; HR lists every week.
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", s, nil), 200, "Asha's inbox"); strings.Count(got, `"requestType":"timesheet.week"`) != 1 {
		t.Fatal(got)
	}
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/timesheets", s, nil), 200, "Asha's weeks"); !strings.Contains(got, `"status":"approved"`) {
		t.Fatal(got)
	}
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/timesheets", m, nil), 200, "Meena's weeks"); !strings.Contains(got, `"status":"rejected"`) {
		t.Fatal(got)
	}
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/timesheets", s, nil), 200, "every week"); strings.Count(got, `"weekStart"`) != 5 {
		t.Fatal(got)
	}
	// Demo assets: nine devices; Asha holds one, acknowledged; Arjun has not acknowledged
	// his laptop; four requests to IT, one per stage.
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/assets", s, nil), 200, "inventory"); strings.Count(got, `"tag"`) != 9 {
		t.Fatal(got)
	}
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/assets", s, nil), 200, "Asha's devices"); !strings.Contains(got, `"LAP-0101"`) || strings.Contains(got, `"acknowledgedAt":null`) {
		t.Fatal(got)
	}
	arjun := e.SignIn("arjun.subramanian@acubetech.example")
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/assets", arjun, nil), 200, "Arjun's devices"); strings.Count(got, `"custodyId"`) != 2 || !strings.Contains(got, `"acknowledgedAt":null`) {
		t.Fatal(got)
	}
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/asset-requests", s, nil), 200, "requests"); strings.Count(got, `"kind"`) != 4 {
		t.Fatal(got)
	}
	recentModules(t, e, s, arjun)
	// IMP-200: the owner's request for HR for Meena waits for a second administrator; Asha sees it
	// and may not decide it (her demo role is not an administrator's).
	reqs := apitest.JSON[struct {
		Data []struct {
			Status    string
			MayDecide bool
			Role      struct{ Name string }
			Target    struct{ DisplayName string }
		}
	}](t, e.Do(http.MethodGet, "/api/v1/role-grant-requests", s, nil), 200).Data
	if len(reqs) != 1 || reqs[0].Status != "pending" || reqs[0].MayDecide || reqs[0].Role.Name != "HR" || reqs[0].Target.DisplayName != "Meena Krishnan" {
		t.Fatalf("demo security requests %+v", reqs)
	}
	// Demo announcements (IMP-115): Priya's list shows two pinned posts to everyone, one to
	// Coimbatore, one scheduled and one draft (the archived one under its own filter), with a read
	// rate; Asha's feed has the two pinned posts first, one of them read.
	type ann struct {
		Kpis struct {
			PublishedLast30Days, Scheduled, Drafts int
			ReadRate                               *int
		}
		Data []struct {
			Title, Status string
			Pinned        bool
			Reads         int
		}
	}
	list := apitest.JSON[ann](t, e.Do(http.MethodGet, "/api/v1/hr/announcements", priya, nil), 200)
	if len(list.Data) != 5 || !list.Data[0].Pinned || !list.Data[1].Pinned || list.Kpis.PublishedLast30Days != 3 || list.Kpis.Scheduled != 1 ||
		list.Kpis.Drafts != 1 || list.Kpis.ReadRate == nil {
		t.Fatalf("demo announcements: %+v", list)
	}
	if a := apitest.JSON[ann](t, e.Do(http.MethodGet, "/api/v1/hr/announcements?status=archived", priya, nil), 200); len(a.Data) != 1 {
		t.Fatalf("archived: %+v", a)
	}
	feed := apitest.JSON[struct {
		Unread int
		Data   []struct {
			Title        string
			Pinned, Read bool
		}
	}](t, e.Do(http.MethodGet, "/api/v1/announcements", s, nil), 200)
	if len(feed.Data) != 2 || feed.Unread != 1 || !feed.Data[0].Pinned || !feed.Data[1].Pinned {
		t.Fatalf("Asha's feed: %+v", feed)
	}
	// Demo onboarding (IMP-121): Priya's pipeline has joiners at every stage (two with an accepted
	// offer, two at documents, one at IT setup, Deepa joined this week; Vikram, withdrawn, is off the
	// board); Rahul is at risk with a blocker; IT's view of Aditi shows IT's two items only. The
	// browser seed's joiner Jaya (accepted offer, joining today) is in the same company: a third
	// accepted offer and a sixth calendar card.
	type board struct {
		Kpis struct {
			JoiningThisMonth, DocumentsPendingJoiners, ItSetupsDue int
			NextJoiningDate                                        *string
		}
		Calendar []struct {
			ID, Readiness string
			Employee      struct{ DisplayName string }
			BlockerNote   *string
		}
		Attention []struct{ Kind string }
		Board     []struct {
			Stage string
			Count int
		}
	}
	ob := apitest.JSON[board](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding", priya, nil), 200)
	counts := map[string]int{}
	for _, c := range ob.Board {
		counts[c.Stage] = c.Count
	}
	if counts["offer_accepted"] != 3 || counts["documents"] != 2 || counts["it_setup"] != 1 || counts["joined"] != 1 ||
		len(ob.Calendar) != 6 || ob.Kpis.NextJoiningDate == nil || len(ob.Attention) == 0 {
		t.Fatalf("demo onboarding: %+v", ob)
	}
	var rahulAtRisk bool
	for _, c := range ob.Calendar {
		if c.Employee.DisplayName == "Rahul Menon" && c.Readiness == "at_risk" && c.BlockerNote != nil {
			rahulAtRisk = true
		}
	}
	if !rahulAtRisk {
		t.Fatalf("Rahul is at risk with a blocker: %+v", ob.Calendar)
	}
	suresh := e.SignIn("suresh.babu@acubetech.example")
	if c := apitest.JSON[board](t, e.Do(http.MethodGet, "/api/v1/hr/onboarding", suresh, nil), 200); counts["it_setup"] != c.Board[2].Count {
		t.Fatalf("IT sees the same pipeline: %+v", c)
	}
	// Demo exits (IMP-124): Priya, who manages exits, sees seven (Arjun's withdrawn one is off the
	// board): four in progress, Swathi settling, and two who left in the last 12 months. Suresh, who
	// clears IT's items, sees only the five past acceptance; Karan and Nithya are on notice. The
	// browser seed's Sana (IMP-126b), cleared and ready to settle, adds one to each list, to those in
	// progress and clearing, to those who left in the last 12 months and to those on notice.
	type exitBoard struct {
		Kpis  struct{ InProgress, Settling, ExitedLast12Months int }
		Data  []struct{ Status string }
		Board []struct {
			Status string
			Count  int
		}
	}
	xb := apitest.JSON[exitBoard](t, e.Do(http.MethodGet, "/api/v1/hr/exits", priya, nil), 200)
	xc := map[string]int{}
	for _, c := range xb.Board {
		xc[c.Status] = c.Count
	}
	if len(xb.Data) != 8 || xb.Kpis.InProgress != 5 || xb.Kpis.Settling != 1 || xb.Kpis.ExitedLast12Months != 3 ||
		xc["submitted"] != 1 || xc["accepted"] != 1 || xc["confirmed"] != 1 || xc["clearing"] != 2 || xc["settling"] != 1 || xc["settled"] != 1 {
		t.Fatalf("demo exits: %+v", xb)
	}
	if x := apitest.JSON[exitBoard](t, e.Do(http.MethodGet, "/api/v1/hr/exits", suresh, nil), 200); len(x.Data) != 6 {
		t.Fatalf("IT's exits: %+v", x)
	}
	if n := e.Count(`SELECT count(*) FROM employees WHERE tenant_id = $1 AND status = 'on_notice' AND exit_date IS NOT NULL`, apitest.TenantA); n != 3 {
		t.Fatalf("%d on notice with an exit date", n)
	}
	// Their settlements (IMP-125): Kavya's, paid, as the contract's example; Priya reads it.
	type settlement struct {
		RunId, Status, Net string
		Lines              []struct{ Code string }
	}
	kavya := apitest.JSON[settlement](t, e.Do(http.MethodGet, "/api/v1/hr/exits/00000000-0000-7000-8000-0000000ec008/settlement", priya, nil), 200)
	if kavya.RunId != "00000000-0000-7000-8000-00000000f350" || kavya.Status != "closed" || kavya.Net != "41293.00" || len(kavya.Lines) != 7 {
		t.Fatalf("Kavya's settlement: %+v", kavya)
	}
	if n := e.Count(`SELECT count(*) FROM payroll_runs WHERE tenant_id = $1 AND kind = 'settlement'`, apitest.TenantA); n != 3 {
		t.Fatalf("%d settlement runs", n)
	}

	// Demo help desk (IMP-117): tickets in every state and every category. Suresh's queue (IT and
	// Facilities) has Farhan's urgent ticket due soon; Priya sees HR's only, Lakshmi Payroll's;
	// Asha has one waiting on her, and her old monitor ticket reads as closed.
	if got := e.Count(`SELECT count(DISTINCT category) * 10 + count(DISTINCT app.helpdesk_ticket_state(tenant_id, status, resolved_at)) FROM helpdesk_tickets WHERE tenant_id = $1`, apitest.TenantA); got != 45 {
		t.Fatalf("demo tickets: %d categories * 10 + states", got)
	}
	type tq struct {
		Queues []string
		Kpis   struct{ OpenInQueue, Unassigned, CloseToSla int }
		Data   []struct {
			Number, Category, Status string
			Sla                      struct{ State string }
		}
	}
	sq := apitest.JSON[tq](t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue", suresh, nil), 200)
	if strings.Join(sq.Queues, ",") != "it,facilities" || len(sq.Data) != 5 || sq.Kpis.OpenInQueue != 3 || sq.Kpis.Unassigned != 2 || sq.Kpis.CloseToSla < 1 {
		t.Fatalf("Suresh's queue: %+v", sq)
	}
	for who, want := range map[string]string{"priya.venkatesh@acubetech.example": "hr", "lakshmi.sundaram@acubetech.example": "payroll"} {
		sess := priya
		if who != "priya.venkatesh@acubetech.example" {
			sess = e.SignIn(who)
		}
		q := apitest.JSON[tq](t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue", sess, nil), 200)
		if len(q.Data) != 2+map[string]int{"hr": 0, "payroll": 1}[want] {
			t.Fatalf("%s's queue: %+v", who, q)
		}
		for _, x := range q.Data {
			if x.Category != want {
				t.Fatalf("%s reads a %s ticket", who, x.Category)
			}
		}
	}
	my := apitest.JSON[struct {
		Kpis struct{ Open, WaitingOnMe int }
		Data []struct{ Subject, Status string }
	}](t, e.Do(http.MethodGet, "/api/v1/me/tickets", s, nil), 200)
	if len(my.Data) != 4 || my.Kpis.Open != 2 || my.Kpis.WaitingOnMe != 1 {
		t.Fatalf("Asha's tickets: %+v", my)
	}

	// Demo documents (IMP-119): six, in every state (two verified, three pending review, one
	// rejected with a note), each a ready, generated file. Asha reads her three and downloads one;
	// Priya reviews Asha's pending one and reads Arjun's offer letter, which she uploaded.
	if got := e.Count(`SELECT count(*) * 100 + count(*) FILTER (WHERE status = 'verified') * 10 + count(*) FILTER (WHERE status = 'rejected' AND review_note IS NOT NULL)
		FROM employee_documents WHERE tenant_id = $1`, apitest.TenantA); got != 621 {
		t.Fatalf("demo documents: %d (count * 100 + verified * 10 + rejected)", got)
	}
	if got := e.Count(`SELECT count(*) FROM files WHERE tenant_id = $1 AND status = 'ready' AND purpose = 'employee_document'`, apitest.TenantA); got != 6 {
		t.Fatalf("demo files ready: %d", got)
	}
	type docs struct {
		Data []struct {
			ID, DocumentType, Status string
			File                     struct{ ID string }
			Actions                  []string
		}
	}
	mine := apitest.JSON[docs](t, e.Do(http.MethodGet, "/api/v1/me/documents", s, nil), 200)
	if len(mine.Data) != 3 {
		t.Fatalf("Asha's documents: %+v", mine)
	}
	link := apitest.JSON[struct{ URL string }](t, e.Do(http.MethodGet, "/api/v1/files/"+mine.Data[0].File.ID+"/download-link", s, nil), 200)
	if w := e.Raw(http.MethodGet, link.URL, nil); w.Code != 200 || !bytes.HasPrefix(w.Body.Bytes(), []byte("%PDF-")) {
		t.Fatalf("Asha's download: %d", w.Code)
	}
	reviewable := 0
	for _, d := range apitest.JSON[docs](t, e.Do(http.MethodGet, "/api/v1/employees/00000000-0000-7000-8000-0000000000a5/documents", priya, nil), 200).Data {
		if strings.Join(d.Actions, ",") == "verify,reject" {
			reviewable++
		}
	}
	if reviewable != 1 {
		t.Fatalf("Priya can review %d of Asha's documents, want 1", reviewable)
	}
	if arjunDocs := apitest.JSON[docs](t, e.Do(http.MethodGet, "/api/v1/employees/00000000-0000-7000-8000-0000000d0103/documents", priya, nil), 200); len(arjunDocs.Data) != 2 {
		t.Fatalf("Arjun's documents: %+v", arjunDocs)
	}

	// Demo tax proofs (IMP-137): eight, in every state, each with its generated files, the 80C ones
	// per item (Z-21f); the computed December run is not stale (proofs are due after it).
	if got := e.Count(`SELECT (string_agg(section || '/' || item || ':' || status || ':' || coalesce(verified_amount::text, '-'), ',' ORDER BY employee_id, section, item) =
		'c80/elss:verified:40000.00,c80/life_insurance:verified:25000.00,c80/ppf:verified:60000.00,hra/:needs_info:-,c80/ppf:submitted:-,c80/tuition:submitted:-,d80e/:verified:25000.00,hra/:rejected:-')::int
		FROM tax_proofs WHERE tenant_id = $1`, apitest.TenantA); got != 1 {
		t.Fatal("demo tax proofs are not in every state")
	}
	if got := e.Count(`SELECT count(*) FROM tax_proof_files x JOIN files f ON f.tenant_id = x.tenant_id AND f.id = x.file_id
		WHERE x.tenant_id = $1 AND f.purpose = 'tax_proof' AND f.status = 'ready'`, apitest.TenantA); got != 8 {
		t.Fatalf("demo tax proof files: %d", got)
	}

	// The browser seed's journeys (IMP-117, IMP-122), in both companies: Tara raises a ticket that
	// Irfan's IT queue shows; Hema manages onboarding and Jaya, joining today, reads her own.
	for _, c := range []string{"tenant-a", "tenant-b"} {
		tara := e.SignIn("tara@" + c + ".example")
		raised := apitest.JSON[struct{ Ticket struct{ Number string } }](t, e.Do(http.MethodPost, "/api/v1/me/tickets", tara, map[string]any{"category": "it", "priority": "normal",
			"subject": "Laptop will not charge", "details": "The charger light stays off."}, "Idempotency-Key", "browser-"+c), 201)
		q := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/helpdesk/queue?status=open", e.SignIn("itdesk@"+c+".example"), nil), 200, c+": Irfan's queue")
		if !strings.Contains(q, `"queues":["it"]`) || !strings.Contains(q, `"number":"`+raised.Ticket.Number+`"`) {
			t.Fatalf("%s: Irfan's queue: %s", c, q)
		}
		if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/hr/onboarding", e.SignIn("hr@"+c+".example"), nil), 200, c+": Hema's pipeline"); !strings.Contains(got, "Jaya Joshi") {
			t.Fatalf("%s: %s", c, got)
		}
		if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/onboarding", e.SignIn("joiner@"+c+".example"), nil), 200, c+": Jaya's onboarding"); !strings.Contains(got, `"offer_accepted"`) {
			t.Fatalf("%s: %s", c, got)
		}
	}
}

// recentModules checks the demo data of the modules built after the seed was last extended (IMP-194),
// as Asha (the administrator) and Arjun (an employee) see it.
func recentModules(t *testing.T, e *apitest.Env, asha, arjun apitest.Session) {
	t.Helper()
	// Flags for HR (IMP-157): Farhan's short day and Meena's day without punches, open.
	flags := apitest.JSON[struct {
		Data []struct {
			Kind, Status string
			Employee     struct{ ID string }
		}
	}](t, e.Do(http.MethodGet, "/api/v1/attendance/flags", asha, nil), 200).Data
	// The browser seed's Farah F (seedBrowserShifts) has flags of her own; the demo people's are two.
	kinds := map[string]bool{}
	for _, f := range flags {
		if strings.HasPrefix(f.Employee.ID, "00000000-0000-7000-8000-0000000") {
			kinds[f.Employee.ID+":"+f.Kind+":"+f.Status] = true
		}
	}
	if len(kinds) != 2 || !kinds["00000000-0000-7000-8000-0000000d0109:half_day:open"] || !kinds["00000000-0000-7000-8000-0000000d0104:absent:open"] {
		t.Fatalf("demo flags: %+v", flags)
	}
	// Work from home (IMP-154): Meena's request waits for Asha; Farhan's was approved.
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/approvals/inbox", asha, nil), 200, "Asha's inbox"); strings.Count(got, `"requestType":"wfh.request"`) != 1 {
		t.Fatal(got)
	}
	if n := e.Count(`SELECT count(*) FROM work_from_home_requests WHERE tenant_id = $1 AND status = 'approved'`, apitest.TenantA); n != 1 {
		t.Fatalf("%d approved work-from-home requests", n)
	}
	// Accessories (IMP-168): three items, the headset low; Arjun holds the mouse.
	acc := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/accessories", asha, nil), 200, "accessories")
	if strings.Count(acc, `"lowStock":true`) != 1 || !strings.Contains(acc, "Jabra Evolve2 30 headset") {
		t.Fatal(acc)
	}
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/accessories", arjun, nil), 200, "Arjun's accessories"); !strings.Contains(got, "Logitech M185 wireless mouse") {
		t.Fatal(got)
	}
	// Aadhaar (IMP-170): three people's last four digits, with consent; Arjun reads his masked.
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/me/aadhaar", arjun, nil), 200, "Arjun's Aadhaar"); !strings.Contains(got, "XXXX XXXX 2468") {
		t.Fatal(got)
	}
	if n := e.Count(`SELECT count(*) FROM employee_aadhaar WHERE tenant_id = $1`, apitest.TenantA); n != 3 {
		t.Fatalf("%d Aadhaar records", n)
	}
	// Policies (IMP-176): three published; the revised handbook waits for Arjun again.
	pol := apitest.JSON[struct {
		Pending int
		Data    []struct{ ID string }
	}](t, e.Do(http.MethodGet, "/api/v1/policies", arjun, nil), 200)
	if len(pol.Data) != 3 || pol.Pending != 2 {
		t.Fatalf("Arjun's policies: %+v", pol)
	}
	// Saved reports (IMP-180): Asha's three, one scheduled.
	if got := apitest.Status(t, e.Do(http.MethodGet, "/api/v1/reports/saved", asha, nil), 200, "saved reports"); strings.Count(got, `"reportKey"`) != 3 || !strings.Contains(got, `"cadence":"monthly"`) {
		t.Fatal(got)
	}
	// Appraisals (IMP-182): the 2026 cycle with one signed off and Asha's own waiting for HR.
	cycles := apitest.JSON[struct {
		Data []struct {
			Cycle struct {
				Status string
				Year   int
			}
			Counts struct{ Total, SelfReview, HrReview, SignedOff int }
		}
	}](t, e.Do(http.MethodGet, "/api/v1/hr/appraisal-cycles", asha, nil), 200).Data
	if len(cycles) != 1 || cycles[0].Cycle.Year != 2026 || cycles[0].Cycle.Status != "open" {
		t.Fatalf("appraisal cycles: %+v", cycles)
	}
	if c := cycles[0].Counts; c.SignedOff != 1 || c.HrReview != 1 || c.SelfReview != c.Total-2 {
		t.Fatalf("appraisal counts: %+v", c)
	}
	// Erasure (IMP-185): one pending request; retention and email sending stay off.
	if n := e.Count(`SELECT count(*) FROM erasure_requests WHERE tenant_id = $1 AND status = 'pending'`, apitest.TenantA); n != 1 {
		t.Fatalf("%d pending erasure requests", n)
	}
	if n := e.Count(`SELECT count(*) FILTER (WHERE NOT sending_enabled) * 10 + count(*) FROM email_sender_settings WHERE tenant_id = $1`, apitest.TenantA); n != 11 {
		t.Fatalf("email sending: %d (off * 10 + rows), want one row, off", n)
	}
	if n := e.Count(`SELECT count(*) FILTER (WHERE num_nonnulls(attendance_months, leave_months, timesheets_months, helpdesk_months,
		notifications_months, documents_months, former_employee_details_months) = 0) * 10 + count(*) FROM retention_settings WHERE tenant_id = $1`, apitest.TenantA); n != 11 {
		t.Fatalf("retention: %d (all kept * 10 + rows), want one row, every period unset", n)
	}
	// No notification is on its way by email: each email delivery the seed made is suppressed.
	if n := e.Count(`SELECT count(*) FROM notification_deliveries WHERE tenant_id = $1 AND status <> 'suppressed'`, apitest.TenantA); n != 0 {
		t.Fatalf("%d email deliveries not suppressed", n)
	}
	// Statutory numbers (IMP-178): a UAN for everyone paid (the thirteen and the joined joiner) and one
	// ESI number; and the approval delegation (IMP-158).
	if n := e.Count(`SELECT count(uan) * 10 + count(esi_ip_number) FROM employee_statutory_numbers WHERE tenant_id = $1`, apitest.TenantA); n != 141 {
		t.Fatalf("statutory numbers: %d (UANs * 10 + ESI numbers)", n)
	}
	if n := e.Count(`SELECT count(*) FROM approval_delegations WHERE tenant_id = $1`, apitest.TenantA); n != 1 {
		t.Fatalf("%d delegations", n)
	}
}

// IMP-104: the demo company's payroll, made through the API. October and November 2026 are
// paid, December waits for Lakshmi's approval; every demo person has a salary, and Nithya,
// with no PAN, is flagged.
func TestSeedDemoPayroll(t *testing.T) {
	e := apitest.New(t)
	apitest.SeedDemo(e)
	asha := e.SignIn("asha@tenant-a.example")
	type run struct{ ID, Period, Status string }
	runs := apitest.JSON[struct{ Data []run }](t, e.Do(http.MethodGet, "/api/v1/payroll/runs", asha, nil), 200).Data
	got := []string{}
	byPeriod := map[string]string{}
	for _, r := range runs {
		got = append(got, r.Period+":"+r.Status)
		byPeriod[r.Period] = r.ID
	}
	if strings.Join(got, ",") != "2026-12:computed,2026-11:disbursed,2026-10:disbursed,2026-09:disbursed" {
		t.Fatalf("runs: %v", got)
	}
	// IMP-194: September is the EPF ceiling's split month (₹15,000 to the 16th, ₹25,000 from the 17th,
	// provisional): Asha's PF wages are in two parts, and the ECR lists her fictional UAN.
	type pfLine struct {
		ID       string
		Employee struct{ Code string }
	}
	var ashaSep string
	for _, l := range apitest.JSON[struct{ Data []pfLine }](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+byPeriod["2026-09"]+"/lines", asha, nil), 200).Data {
		if l.Employee.Code == "ATS-000001" {
			ashaSep = l.ID
		}
	}
	sep := apitest.JSON[struct {
		PfWages struct {
			Epf   string
			Parts []struct{ From, To, Ceiling, Wages string }
		}
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+byPeriod["2026-09"]+"/lines/"+ashaSep, asha, nil), 200)
	if sep.PfWages.Epf != "19666.67" || len(sep.PfWages.Parts) != 2 || sep.PfWages.Parts[0].Ceiling != "15000.00" || sep.PfWages.Parts[1].Ceiling != "25000.00" || sep.PfWages.Parts[1].From != "2026-09-17" {
		t.Fatalf("Asha's September PF wages: %+v", sep.PfWages)
	}
	// The ECR is a private export file of Asha's (D-08).
	ecr := apitest.JSON[struct{ FileID string }](t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+byPeriod["2026-09"]+"/ecr", asha, nil), 200)
	if text := string(e.Download(asha, ecr.FileID)); !strings.HasPrefix(text, "100100100101#~#Asha A#~#") {
		t.Fatalf("September ECR: %q", text)
	}
	type totals struct {
		Employees int
		Gross     string
	}
	nov := apitest.JSON[struct{ Totals totals }](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+byPeriod["2026-11"], asha, nil), 200)
	if nov.Totals.Employees != 13 {
		t.Fatalf("November: %+v", nov.Totals)
	}
	cost := apitest.JSON[struct{ Totals struct{ Gross string } }](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/department-cost?period=2026-11", asha, nil), 200)
	if cost.Totals.Gross != nov.Totals.Gross {
		t.Fatalf("department costs %s, run %s", cost.Totals.Gross, nov.Totals.Gross)
	}
	if slips := apitest.JSON[struct{ Data []struct{ Period string } }](t, e.Do(http.MethodGet, "/api/v1/me/payslips", asha, nil), 200).Data; len(slips) != 3 { // September (IMP-194), October, November
		t.Fatalf("Asha's payslips: %+v", slips)
	}
	// Only Nithya's line is flagged for no PAN (Codex review: tie the flag to her row).
	type line struct {
		Employee struct{ Code string }
		Flags    []string
	}
	lines := apitest.JSON[struct{ Data []line }](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+byPeriod["2026-12"]+"/lines", asha, nil), 200).Data
	// IMP-121: plus the demo joiner HR marked joined (Deepa Nair, two days before the day the
	// demo is seeded), paid from her joining date with a salary, bank account and PAN, when that
	// date is in December 2026; the joiners not yet joined and the withdrawn one are in no run
	// (BR-ONB-001). Her dates follow the clock, so the expected count comes from the data.
	const joinedDemo = `SELECT count(*) FROM onboardings o JOIN employees e ON e.tenant_id = o.tenant_id AND e.id = o.employee_id
		WHERE o.tenant_id = $1 AND o.stage = 'joined' AND e.joining_date BETWEEN $2::date AND $3::date`
	decJoiners := e.Count(joinedDemo, apitest.TenantA, "2026-12-01", "2026-12-31")
	if len(lines) != 13+decJoiners {
		t.Fatalf("December lines: %d, want %d", len(lines), 13+decJoiners)
	}
	if e.Count(`SELECT count(*) FROM onboardings WHERE tenant_id = $1 AND stage = 'joined'`, apitest.TenantA) != 1 {
		t.Fatal("the demo has one joiner marked joined")
	}
	for _, l := range lines {
		if flagged := slices.Contains(l.Flags, "no_pan"); flagged != (l.Employee.Code == "ATS-000111") {
			t.Errorf("%s: flags %v", l.Employee.Code, l.Flags)
		}
	}
	// Gratuity counts everyone employed on 14 December: plus Deepa if she had joined by then.
	if g := apitest.JSON[struct{ Rows []struct{ Payable string } }](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/gratuity?asOf=2026-12-14", asha, nil), 200); len(g.Rows) != 13+e.Count(joinedDemo, apitest.TenantA, "2000-01-01", "2026-12-14") {
		t.Fatalf("gratuity rows: %d", len(g.Rows))
	}
	// IMP-107: fictional tax declarations, submitted before the runs were computed, so December
	// is not stale: three old-regime and one new-regime submission, Priya's draft, and a window.
	type declCounts struct{ Employees, Submitted, OldRegime, NewRegime int }
	rep := apitest.JSON[struct {
		Counts declCounts
		Rows   []struct{ Employee struct{ Code string } }
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/reports/tax-declarations?taxYear=2026", asha, nil), 200)
	if rep.Counts.Submitted != 4 || rep.Counts.OldRegime != 3 || rep.Counts.NewRegime != 1 || len(rep.Rows) != 3 {
		t.Fatalf("demo declarations: %+v", rep)
	}
	list := apitest.JSON[struct {
		Window *struct{ ClosesOn string }
		Counts struct{ Draft int }
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-declarations?taxYear=2026", asha, nil), 200)
	if list.Window == nil || list.Window.ClosesOn != "2027-01-31" || list.Counts.Draft != 1 {
		t.Fatalf("demo window and draft: %+v", list)
	}
	if stale := apitest.JSON[struct{ InputsChanged []string }](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+byPeriod["2026-12"], asha, nil), 200).InputsChanged; len(stale) != 0 {
		t.Fatalf("December is stale: %v", stale)
	}
	// IMP-109: fictional loans made before December was computed. Priya's advance is being
	// recovered, Lakshmi's second advance request waits for payroll (personal loans are off by
	// default, IMP-164), and her first advance was rejected.
	type loan struct{ Number, Kind, Status, StartPeriod string }
	loans := apitest.JSON[struct {
		Counts   struct{ Active, Pending int }
		Requests []struct{ Employee struct{ Code string } }
		Active   []struct {
			Employee struct{ Code string }
			Loan     loan
		}
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/loans", asha, nil), 200)
	if loans.Counts.Active != 1 || loans.Counts.Pending != 1 || loans.Active[0].Employee.Code != "ATS-000107" || loans.Requests[0].Employee.Code != "ATS-000108" {
		t.Fatalf("demo loans: %+v", loans)
	}
	lakshmi := e.SignIn("lakshmi.sundaram@acubetech.example")
	mine := apitest.JSON[struct{ Loans []loan }](t, e.Do(http.MethodGet, "/api/v1/me/loans", lakshmi, nil), 200).Loans
	if len(mine) != 2 || mine[0].Status != "pending" || mine[0].Kind != "advance" || mine[1].Status != "rejected" {
		t.Fatalf("Lakshmi's loans: %+v", mine)
	}
	// Recovered in December when the demo is made in December 2026, the month it is approved.
	if loans.Active[0].Loan.StartPeriod == "2026-12" {
		var priya struct {
			Items []struct{ Code, Value string }
		}
		for _, l := range apitest.JSON[struct {
			Data []struct {
				ID       string
				Employee struct{ Code string }
			}
		}](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+byPeriod["2026-12"]+"/lines", asha, nil), 200).Data {
			if l.Employee.Code == "ATS-000107" {
				priya = apitest.JSON[struct {
					Items []struct{ Code, Value string }
				}](t, e.Do(http.MethodGet, "/api/v1/payroll/runs/"+byPeriod["2026-12"]+"/lines/"+l.ID, asha, nil), 200)
			}
		}
		if !slices.ContainsFunc(priya.Items, func(i struct{ Code, Value string }) bool { return i.Code == "ADV" && i.Value == "8334.00" }) {
			t.Fatalf("Priya's December recovery: %+v", priya.Items)
		}
	}
	// IMP-113: fictional claims in every state, made before the runs that pay them were computed
	// (December is not stale, checked above): Asha's phone bill paid by November, her hotel stay
	// approved by Priya, Arjun's conveyance waiting for Asha, Meena's travel verified, Farhan's
	// meals rejected by his approver, Lakshmi's book claim withdrawn and her phone bill rejected.
	// IMP-166: the owner's types, each claim with an uploaded bill, the manager first.
	type claim struct {
		Number, Status, Approver string
		PaidPeriod               *string
		RejectReason             *string
		Type                     struct{ Code string }
	}
	all := apitest.JSON[struct {
		ToVerify int
		Claims   []struct {
			Employee struct{ Code string }
			Claim    claim
		}
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/reimbursements", asha, nil), 200)
	states := map[string]string{}
	for _, c := range all.Claims {
		s := c.Claim.Status
		if c.Claim.PaidPeriod != nil {
			s += ":" + *c.Claim.PaidPeriod
		}
		if c.Claim.Status == "rejected" && c.Claim.RejectReason == nil {
			t.Errorf("%s rejected without a reason", c.Claim.Number)
		}
		states[c.Employee.Code+" "+c.Claim.Type.Code] = s
	}
	want := map[string]string{
		"ATS-000001 INTERNET": "verified:2026-11", "ATS-000001 TRAVEL": "approved", "ATS-000103 CONVEY": "submitted", "ATS-000104 TRAVEL": "verified",
		"ATS-000109 FOOD": "rejected", "ATS-000108 OTHER": "withdrawn", "ATS-000108 INTERNET": "rejected",
	}
	if len(states) != len(want) || all.ToVerify != 1 {
		t.Fatalf("demo claims: %v, %d to verify", states, all.ToVerify)
	}
	for k, v := range want {
		if states[k] != v {
			t.Errorf("demo claim %s: %q, want %q", k, states[k], v)
		}
	}
	team := apitest.JSON[struct {
		Waiting int
		Claims  []struct{ Claim claim }
	}](t, e.Do(http.MethodGet, "/api/v1/team/reimbursements", asha, nil), 200)
	if team.Waiting != 1 {
		t.Fatalf("Asha's team claims: %+v", team)
	}
	dec := apitest.JSON[run](t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+byPeriod["2026-12"]+"/approve", lakshmi, nil), 200)
	if dec.Status != "approved" {
		t.Fatalf("December: %+v", dec)
	}
}

// The browser journeys' administrator can change a colleague's access without two-step:
// grant Project manager at once, be refused HR (codes it may not assign), revoke, disable and
// enable sign-in, in its own company only.
func TestBrowserSeedAdministersAccess(t *testing.T) {
	e := apitest.New(t)
	apitest.SeedBrowser(e)
	s := e.SignIn("orgadmin@tenant-a.example")
	var chitra, pm, hr, foreign string
	db := e.D.Owner(t)
	for q, dst := range map[string]*string{
		`SELECT id FROM users WHERE email = 'chitra@tenant-a.example'`:                                 &chitra,
		`SELECT id FROM roles WHERE tenant_id = '` + apitest.TenantA + `' AND key = 'project_manager'`: &pm,
		`SELECT id FROM roles WHERE tenant_id = '` + apitest.TenantA + `' AND key = 'hr'`:              &hr,
		`SELECT id FROM users WHERE email = 'chitra@tenant-b.example'`:                                 &foreign,
	} {
		if err := db.QueryRow(t.Context(), q).Scan(dst); err != nil {
			t.Fatal(q, err)
		}
	}
	path := "/api/v1/users/" + chitra
	g := apitest.JSON[struct{ ID string }](t, e.Do(http.MethodPost, path+"/roles", s, map[string]any{"roleId": pm, "allBranches": true}), 201)
	apitest.Status(t, e.Do(http.MethodPost, path+"/roles", s, map[string]any{"roleId": hr, "allBranches": true}), 403, "HR, not assignable")
	apitest.Status(t, e.Do(http.MethodDelete, path+"/roles/"+g.ID, s, nil), 204, "revoke")
	apitest.Status(t, e.Do(http.MethodPost, path+"/disable", s, map[string]any{"reason": "other"}), 200, "disable")
	apitest.Status(t, e.Do(http.MethodPost, path+"/enable", s, map[string]any{"reason": "returned"}), 200, "enable")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/users/"+foreign+"/roles", s, nil), 404, "other company")
}

func TestDemoConsoleSender(t *testing.T) {
	var out bytes.Buffer
	s := &apitest.ConsoleSender{Origin: "http://localhost:3000", Out: &out}
	msg := email.Message{
		IdempotencyKey: "outbox:1",
		To:             email.Address{Email: "asha@tenant-a.example"},
		Template:       "password_reset",
		Locale:         "en",
		Data:           map[string]string{"token": "ab+/=c"},
	}
	r, err := s.Send(context.Background(), msg)
	if err != nil || r.Status != email.StatusAccepted || r.ProviderMessageID == "" {
		t.Fatalf("send: %+v %v", r, err)
	}
	if want := "password reset for asha@tenant-a.example: http://localhost:3000/reset-password#token=ab%2B%2F%3Dc\n"; !strings.HasSuffix(out.String(), want) {
		t.Fatalf("printed %q, want it to end with %q", out.String(), want)
	}
	// Every invitation kind links to the acceptance screen (W9).
	for _, kind := range []string{"invitation", "first_admin_invitation", "second_admin_invitation"} {
		out.Reset()
		msg.Template, msg.Data = email.TemplateID(kind), map[string]string{"token": "inv+1"}
		if _, err := s.Send(context.Background(), msg); err != nil {
			t.Fatal(err)
		}
		if want := "invitation for asha@tenant-a.example: http://localhost:3000/invitation#token=inv%2B1\n"; !strings.HasSuffix(out.String(), want) {
			t.Fatalf("%s: printed %q", kind, out.String())
		}
	}
	// Kinds with no screen yet name the kind and recipient only, never the data.
	out.Reset()
	msg.Template, msg.Data = "email_confirmation", map[string]string{"token": "secret-confirm"}
	if _, err := s.Send(context.Background(), msg); err != nil {
		t.Fatal(err)
	}
	if got := out.String(); !strings.Contains(got, "email_confirmation for asha@tenant-a.example") || strings.Contains(got, "secret-confirm") {
		t.Fatalf("printed %q", got)
	}
	// An invalid message is refused, as a real provider would.
	msg.To.Email = ""
	if _, err := s.Send(context.Background(), msg); err == nil {
		t.Fatal("an invalid message was accepted")
	}
}

// mailOnce runs the real outbox mailer once with the console sender.
func mailOnce(t *testing.T, e *apitest.Env, key []byte) string {
	t.Helper()
	dec, err := mailer.NewPGPDecrypter(key)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	m := &mailer.Mailer{
		Store:     mailer.NewPGStore(e.D.Pool(t, testdb.Mailer)),
		Decrypter: dec,
		Sender:    &apitest.ConsoleSender{Origin: apitest.Origin, Out: &out},
		Log:       slog.New(slog.NewJSONHandler(&bytes.Buffer{}, nil)),
	}
	if worked, err := m.RunOnce(t.Context()); !worked || err != nil {
		t.Fatalf("mailer: %v %v", worked, err)
	}
	return out.String()
}

// The demo's mail path end to end: a reset request is queued encrypted, the real mailer
// decrypts it with the demo's private key, the console prints the link, and the printed
// link sets a new password.
func TestDemoResetLinkWorks(t *testing.T) {
	e := apitest.New(t)
	key := e.MailerKey()
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/auth/password-reset", apitest.Session{}, map[string]any{"identifier": "ATS-000001"}), 202, "reset request")
	out := mailOnce(t, e, key)
	link := regexp.MustCompile(regexp.QuoteMeta(apitest.Origin) + `/reset-password#token=(\S+)`).FindStringSubmatch(out)
	if link == nil {
		t.Fatalf("no reset link printed: %q", out)
	}
	tok := apitest.UnescapeFragment(t, link[1])
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/auth/password-reset/confirm", apitest.Session{}, map[string]any{"token": tok, "newPassword": "Fresh-Demo-Password-42"}), 204, "confirm")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/auth/sign-in", apitest.Session{}, map[string]any{"identifier": "ATS-000001", "password": "Fresh-Demo-Password-42"}), 200, "sign in")
}

// The demo queues one invitation (Chitra C) through the outbox; the printed link accepts it.
func TestDemoInvitationLinkWorks(t *testing.T) {
	e := apitest.New(t)
	key := e.MailerKey()
	apitest.DemoInvite(e)
	out := mailOnce(t, e, key)
	link := regexp.MustCompile(`invitation for ` + regexp.QuoteMeta(apitest.DemoInviteeEmail) + `: ` + regexp.QuoteMeta(apitest.Origin) + `/invitation#token=(\S+)`).FindStringSubmatch(out)
	if link == nil {
		t.Fatalf("no invitation link printed: %q", out)
	}
	tok := apitest.UnescapeFragment(t, link[1])
	if b := apitest.Status(t, e.Do(http.MethodPost, "/api/v1/auth/invitations/inspect", apitest.Session{}, map[string]any{"token": tok}), 200, "inspect"); !strings.Contains(b, "Chitra C") {
		t.Fatal(b)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/auth/invitations/accept", apitest.Session{}, map[string]any{"token": tok, "newPassword": "Chitra-First-Password-3"}), 200, "accept")
}
