//go:build integration

package reimbursements_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type claimSettings struct {
	BillThreshold                     string
	ManagerFirst, BenefitTypesEnabled bool
	Source, Version, ChangesApplyFrom string
	EffectiveFrom                     *string
}

type billedClaim struct {
	ID, Status string
	BillKept   bool
	Bills      []struct{ ID, Purpose, Status string }
}

func settingsBody(s claimSettings) map[string]any {
	return map[string]any{"billThreshold": s.BillThreshold, "managerFirst": s.ManagerFirst, "benefitTypesEnabled": s.BenefitTypesEnabled}
}

// wantProblem asserts a status and that the problem names the field or code.
func wantProblem(t *testing.T, w *httptest.ResponseRecorder, status int, want ...string) {
	t.Helper()
	apitest.Status(t, w, status, strings.Join(want, " "))
	for _, s := range want {
		if !strings.Contains(w.Body.String(), s) {
			t.Fatalf("want %s in %s", s, w.Body.String())
		}
	}
}

// IMP-166 (owner decision 2026-12-16 item 13, BR-CLM-001): the owner's suggested types; a bill
// upload above Rs 500 (scanned, the claimant's own); every claim to the manager, then payroll;
// tax-free benefit types off until switched on; every value a payroll setting, versioned, audited
// and lockable; a change applies to new claims only.
func TestClaimSettings(t *testing.T) {
	e := apitest.New(t)
	payID := e.User(apitest.TenantA, "cs-pay@tenant-a.example", "Payroll person")
	e.Grant(payID, "payroll.settings.manage", "payroll.salary.manage")
	e.Exec(`INSERT INTO employees (tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, 'ATS-000151', 'Pay', 'Person', '2025-01-06', 'active')`, apitest.TenantA, payID)
	e.Grant(e.User(apitest.TenantA, "cs-hr@tenant-a.example", "HR person"), "leave.manage")
	e.Grant(e.User(apitest.TenantA, "cs-view@tenant-a.example", "Salary viewer"), "payroll.salary.view")
	e.Grant(e.User(apitest.TenantA, "cs-admin@tenant-a.example", "Arun Admin"), "organization.settings.manage", "organization.settings.view")
	p := e.SignIn("cs-pay@tenant-a.example")
	h := e.SignIn("cs-hr@tenant-a.example")
	view := e.SignIn("cs-view@tenant-a.example")
	adm := e.SignIn("cs-admin@tenant-a.example")
	a := e.SignIn("asha@tenant-a.example")

	// The owner's answer, with its source; salary readers read it; only the settings holder changes it.
	s := apitest.JSON[claimSettings](t, e.Do(http.MethodGet, "/api/v1/claim-settings", p, nil), 200)
	if s.BillThreshold != "500.00" || !s.ManagerFirst || s.BenefitTypesEnabled || !strings.Contains(s.Source, "item 13") ||
		s.EffectiveFrom != nil || s.ChangesApplyFrom == "" || s.Version == "" {
		t.Fatalf("defaults: %+v", s)
	}
	apitest.JSON[claimSettings](t, e.Do(http.MethodGet, "/api/v1/claim-settings", view, nil), 200)
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/claim-settings", a, nil), 403, "an employee")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/claim-settings", view, settingsBody(s), "If-Match", s.Version), 403, "a salary viewer reads only")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/claim-settings", a, settingsBody(s), "If-Match", s.Version), 403, "an employee")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/claim-settings", p, settingsBody(s)), 428, "If-Match needed")
	bad := s
	bad.BillThreshold = "1000000.01"
	wantProblem(t, e.Do(http.MethodPut, "/api/v1/claim-settings", p, settingsBody(bad), "If-Match", s.Version), 422, "/billThreshold")

	// The suggested set: the owner's six business types, each to the manager first.
	ts := apitest.JSON[types](t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types/suggested", p, nil), 200)
	byCode := map[string]claimType{}
	for _, ty := range ts.Data {
		byCode[ty.Code] = ty
	}
	for _, code := range []string{"TRAVEL", "CONVEY", "FOOD", "INTERNET", "ENTERTAIN", "OTHER"} {
		if ty, ok := byCode[code]; !ok || ty.Group != "business" || !ty.ManagerStep || ty.BillRequired {
			t.Fatalf("%s: %+v", code, ty)
		}
	}
	if len(ts.Data) != 6 || !strings.Contains(ts.Suggested.Source, "item 13") {
		t.Fatalf("suggested: %+v", ts)
	}
	// A tax-free benefit the company adds itself (no manager step) waits until benefit types are on.
	fuel := apitest.JSON[claimType](t, e.Do(http.MethodPost, "/api/v1/payroll/claim-types", p, map[string]any{"code": "FUEL", "name": "Fuel",
		"group": "benefit", "limit": "1600.00", "period": "month", "limitNote": "", "proof": "Fuel bills", "billRequired": false,
		"managerStep": false, "taxTreatment": "exempt", "active": true, "sortOrder": 20}, "Idempotency-Key", "cs-fuel"), 201)
	mine := func() struct {
		Rules struct {
			BillThreshold                     string
			ManagerFirst, BenefitTypesEnabled bool
			Version                           int
		}
		Types []struct{ Type claimType }
	} {
		return apitest.JSON[struct {
			Rules struct {
				BillThreshold                     string
				ManagerFirst, BenefitTypesEnabled bool
				Version                           int
			}
			Types []struct{ Type claimType }
		}](t, e.Do(http.MethodGet, "/api/v1/me/reimbursements", a, nil), 200)
	}
	if m := mine(); m.Rules.BillThreshold != "500.00" || !m.Rules.ManagerFirst || m.Rules.BenefitTypesEnabled || len(m.Types) != 6 {
		t.Fatalf("Asha's page while benefit types are off: %+v", m)
	}

	n := 0
	submit := func(s apitest.Session, typeID, value string, bills []string) *httptest.ResponseRecorder {
		n++
		body := map[string]any{"typeId": typeID, "expenseDate": "2026-11-20", "value": value, "purpose": "Client visit", "billKept": false}
		if bills != nil {
			body["billFileIds"] = bills
		}
		return e.Do(http.MethodPost, "/api/v1/me/reimbursements", s, body, "Idempotency-Key", "cs-claim-"+string(rune('a'+n)))
	}
	wantProblem(t, submit(a, fuel.ID, "100.00", nil), 422, "/typeId", "benefit_off")

	// Rs 500 needs no bill; Rs 500.01 needs an uploaded one: scanned, the claimant's own, one claim's.
	at := apitest.JSON[billedClaim](t, submit(a, byCode["TRAVEL"].ID, "500.00", nil), 201)
	if at.Status != "submitted" || at.BillKept || len(at.Bills) != 0 {
		t.Fatalf("Rs 500: %+v", at)
	}
	wantProblem(t, submit(a, byCode["TRAVEL"].ID, "500.01", nil), 422, "/billFileIds", "bill_required")
	theirs := e.UploadFor(p, "claim_bill", "Cab receipt.pdf", "application/pdf", apitest.SamplePDF("Cab receipt (sample)"))
	wantProblem(t, submit(a, byCode["TRAVEL"].ID, "500.01", []string{theirs}), 422, "/billFileIds")
	proof := e.UploadFor(a, "tax_proof", "Rent receipt.pdf", "application/pdf", apitest.SamplePDF("Rent receipt (sample)"))
	wantProblem(t, submit(a, byCode["TRAVEL"].ID, "500.01", []string{proof}), 422, "/billFileIds")
	pending := e.StartUploadFor(a, "claim_bill", "Waiting.pdf", "application/pdf", apitest.SamplePDF("Not uploaded"))
	wantProblem(t, submit(a, byCode["TRAVEL"].ID, "500.01", []string{pending.File.ID}), 422, "/billFileIds")
	bill := e.UploadFor(a, "claim_bill", "Train ticket.pdf", "application/pdf", apitest.SamplePDF("Train ticket (sample)"))
	billed := apitest.JSON[billedClaim](t, submit(a, byCode["TRAVEL"].ID, "500.01", []string{bill}), 201)
	if billed.Status != "submitted" || !billed.BillKept || len(billed.Bills) != 1 || billed.Bills[0].ID != bill || billed.Bills[0].Purpose != "claim_bill" {
		t.Fatalf("with a bill: %+v", billed)
	}
	wantProblem(t, submit(a, byCode["FOOD"].ID, "900.00", []string{bill}), 422, "/billFileIds")
	if e.Count(`SELECT count(*) FROM reimbursement_claim_files`) != 1 {
		t.Fatal("refused claims leave no bill behind")
	}

	// The bill is read by the claimant, the approver and salary readers; not by another company.
	link := "/api/v1/files/" + bill + "/download-link"
	apitest.Status(t, e.Do(http.MethodGet, link, a, nil), 200, "the claimant")
	apitest.Status(t, e.Do(http.MethodGet, link, h, nil), 200, "the approver")
	apitest.Status(t, e.Do(http.MethodGet, link, view, nil), 200, "a salary reader")
	e.Grant(e.User(apitest.TenantB, "cs-pay@tenant-b.example", "Other payroll"), "payroll.salary.manage", "payroll.settings.manage")
	ob := e.SignIn("cs-pay@tenant-b.example")
	apitest.Status(t, e.Do(http.MethodGet, link, ob, nil), 404, "another company")

	// The manager, then payroll.
	wantProblem(t, e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+billed.ID+"/verify", p, nil), 409, "not_pending")
	decide := func(claimID string) {
		t.Helper()
		tm := apitest.JSON[team](t, e.Do(http.MethodGet, "/api/v1/team/reimbursements", h, nil), 200)
		for _, c := range tm.Claims {
			if c.Claim.ID == claimID {
				apitest.Status(t, e.Do(http.MethodPost, "/api/v1/approvals/requests/"+c.Approval.RequestID+"/steps/"+c.Approval.StepID+"/decision", h,
					map[string]any{"decision": "approve"}), 200, "the approver approves")
				return
			}
		}
		t.Fatalf("claim %s is not in the approver's list", claimID)
	}
	decide(billed.ID)
	if v := apitest.JSON[struct{ Claim billedClaim }](t, e.Do(http.MethodPost, "/api/v1/payroll/reimbursements/"+billed.ID+"/verify", p, nil), 200); v.Claim.Status != "verified" || len(v.Claim.Bills) != 1 {
		t.Fatalf("verified: %+v", v)
	}

	// A change: the threshold raised, benefit types on; the next claims follow it.
	s2 := s
	s2.BillThreshold, s2.BenefitTypesEnabled = "1000.00", true
	on := apitest.JSON[claimSettings](t, e.Do(http.MethodPut, "/api/v1/claim-settings", p, settingsBody(s2), "If-Match", s.Version), 200)
	if on.BillThreshold != "1000.00" || !on.BenefitTypesEnabled || on.Source != "Company setting" || on.EffectiveFrom == nil || on.Version == s.Version {
		t.Fatalf("changed: %+v", on)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/claim-settings", p, settingsBody(s), "If-Match", s.Version), 412, "stale")
	if m := mine(); m.Rules.BillThreshold != "1000.00" || !m.Rules.BenefitTypesEnabled || len(m.Types) != 7 {
		t.Fatalf("Asha's page after the change: %+v", m)
	}
	if c := apitest.JSON[billedClaim](t, submit(a, byCode["CONVEY"].ID, "800.00", nil), 201); c.Status != "submitted" {
		t.Fatalf("Rs 800 needs no bill now: %+v", c)
	}
	// Every claim goes to the manager first, though the benefit type has no manager step; switched
	// off, the type decides.
	if c := apitest.JSON[billedClaim](t, submit(a, fuel.ID, "100.00", nil), 201); c.Status != "submitted" {
		t.Fatalf("manager first: %+v", c)
	}
	s3 := on
	s3.ManagerFirst = false
	off := apitest.JSON[claimSettings](t, e.Do(http.MethodPut, "/api/v1/claim-settings", p, settingsBody(s3), "If-Match", on.Version), 200)
	if c := apitest.JSON[billedClaim](t, submit(a, fuel.ID, "200.00", nil), 201); c.Status != "approved" {
		t.Fatalf("the type decides once off: %+v", c)
	}
	if got := e.Count(`SELECT count(DISTINCT settings_version) FROM reimbursement_claims WHERE settings_version IS NOT NULL`); got != 3 {
		t.Fatalf("each claim keeps the version it was submitted under: %d versions", got)
	}

	// The area is on Policy settings; an org admin locks it, and the settings and types are refused.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/claims/lock", adm, map[string]any{"reason": "Agreed with Finance until April"}), 200, "locked")
	wantProblem(t, e.Do(http.MethodPut, "/api/v1/claim-settings", p, settingsBody(s), "If-Match", off.Version), 409, "setting_locked")
	upd := map[string]any{"name": "Fuel and upkeep", "group": "benefit", "limit": "1600.00", "period": "month", "limitNote": "", "proof": "Fuel bills",
		"billRequired": false, "managerStep": false, "taxTreatment": "exempt", "active": true, "sortOrder": 20}
	wantProblem(t, e.Do(http.MethodPut, "/api/v1/payroll/claim-types/"+fuel.ID, p, upd, "If-Match", fuel.Version), 409, "setting_locked")
	if c := apitest.JSON[billedClaim](t, submit(a, fuel.ID, "50.00", nil), 201); c.Status != "approved" {
		t.Fatalf("claims go on under the lock: %+v", c)
	}

	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'claim.settings_updated'`) != 2 {
		t.Fatal("each change is audited")
	}
	// The baseline, the six types, FUEL and the two changes.
	if got := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE area = 'claims' AND tenant_id = $1`, apitest.TenantA); got != 5 {
		t.Fatalf("a version per change: %d", got)
	}
	// Tenant B keeps its own.
	if b := apitest.JSON[claimSettings](t, e.Do(http.MethodGet, "/api/v1/claim-settings", ob, nil), 200); b.BillThreshold != "500.00" || b.BenefitTypesEnabled {
		t.Fatalf("tenant B: %+v", b)
	}
}
