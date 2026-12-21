//go:build integration

package payroll_test

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type ruleVersion struct {
	EffectiveFrom string          `json:"effectiveFrom"`
	Rule          json.RawMessage `json:"rule"`
	Source        struct {
		Ref         string  `json:"ref"`
		Tag         string  `json:"tag"`
		Alternative *string `json:"alternative"`
	} `json:"source"`
	Origin       string `json:"origin"`
	RuleSha      string `json:"ruleSha"`
	Confirmation *struct {
		ConfirmedBy string `json:"confirmedBy"`
		ConfirmedAt string `json:"confirmedAt"`
	} `json:"confirmation"`
}

type ruleFamily struct {
	Family   string        `json:"family"`
	Locked   bool          `json:"locked"`
	Versions []ruleVersion `json:"versions"`
}

type ruleFormat struct {
	Key          string `json:"key"`
	Provisional  bool   `json:"provisional"`
	Confirmation *struct {
		ConfirmedBy string `json:"confirmedBy"`
		ConfirmedAt string `json:"confirmedAt"`
	} `json:"confirmation"`
}

type ruleList struct {
	Data          []ruleFamily `json:"data"`
	Formats       []ruleFormat `json:"formats"`
	ClosedThrough *string      `json:"closedThrough"`
	CanEdit       bool         `json:"canEdit"`
	CanConfirm    bool         `json:"canConfirm"`
}

func familyIn(t *testing.T, l ruleList, family string) ruleFamily {
	t.Helper()
	for _, f := range l.Data {
		if f.Family == family {
			return f
		}
	}
	t.Fatalf("no family %s", family)
	return ruleFamily{}
}

func versionPath(family, what string) string {
	return "/api/v1/payroll/statutory-rules/" + url.PathEscape(family) + "/" + what
}

// Z-20 (owner decision D-10; BR-PAY-001): every statutory value is configurable, versioned with its
// date, source and reliability tag; old runs keep the rules they used; a payroll adviser confirms and
// locks. Fictional data; the values here are examples, not statutory claims.
func TestStatutoryRulesAreVersionedAndConfirmed(t *testing.T) {
	e, pay, chk, fin, _, _ := runSetup(t, "1200000.00")
	e.Grant(e.User(apitest.TenantA, "adviser@tenant-a.example", "Payroll adviser"), "payroll.statutory.confirm")
	adv := e.SignIn("adviser@tenant-a.example")
	e.Exec(`INSERT INTO employee_bank_accounts (tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
		VALUES ($1, $2, 'Asha', '\x00', '1234', 'HDFC0001234', true)`, apitest.TenantA, asha)

	// The defaults: owner-approved, none confirmed.
	l := apitest.JSON[ruleList](t, e.Do(http.MethodGet, "/api/v1/payroll/statutory-rules", pay, nil), 200)
	if !l.CanEdit || l.CanConfirm || l.ClosedThrough != nil {
		t.Fatalf("the payroll person's view: %+v", l)
	}
	ka := familyIn(t, l, "pt:KA")
	if ka.Locked || len(ka.Versions) != 1 || ka.Versions[0].Origin != "default" || ka.Versions[0].Confirmation != nil || ka.Versions[0].Source.Ref == "" {
		t.Fatalf("Karnataka's default: %+v", ka)
	}
	for _, f := range []string{"pf", "esi", "gratuity", "bonus", "tax", "no_pan", "pt:MH", "lwf:MH"} {
		familyIn(t, l, f)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/payroll/statutory-rules", fin, nil), 403, "reading runs is not reading the rules")
	if a := apitest.JSON[ruleList](t, e.Do(http.MethodGet, "/api/v1/payroll/statutory-rules", adv, nil), 200); !a.CanConfirm || !a.CanEdit {
		t.Fatalf("the adviser's view: %+v", a)
	}

	// November computes with the default (Rs 200 above Rs 25,000) and is approved: closed.
	nov := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-11", "payDate": "2026-11-30"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/compute", pay, nil), 200, "November computed")
	if got := pfOf(e, nov.ID, asha, "pt"); got != 20000 {
		t.Fatalf("November's professional tax %d, want Rs 200", got)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+nov.ID+"/approve", chk, nil), 200, "November approved")

	ptVersion := func(from, amount, reason string) map[string]any {
		return map[string]any{"effectiveFrom": from, "reason": reason,
			"rule":   map[string]any{"halfYearly": false, "bands": []map[string]any{{"above": "25000.00", "tax": amount}}, "exemptAge": 0, "exempt": []string{}},
			"source": map[string]any{"ref": "Example notification (test)", "tag": "P", "alternative": nil}}
	}
	apitest.Status(t, e.Do(http.MethodPost, versionPath("pt:KA", "versions"), pay, ptVersion("2026-11-01", "250.00", "Too late")), 409, "not inside the closed month")
	apitest.Status(t, e.Do(http.MethodPost, versionPath("pt:KA", "versions"), fin, ptVersion("2026-12-01", "250.00", "No permission")), 403, "not without the permission")
	bad := ptVersion("2026-12-01", "250.00", "Bad")
	bad["rule"] = map[string]any{"halfYearly": false, "bands": []map[string]any{{"above": "25000.00", "tax": "250.00"}, {"above": "100.00", "tax": "1.00"}}, "exemptAge": 0, "exempt": []string{}}
	apitest.Status(t, e.Do(http.MethodPost, versionPath("pt:KA", "versions"), pay, bad), 422, "bands out of order")
	conflict := ptVersion("2026-12-01", "250.00", "Conflict")
	conflict["source"] = map[string]any{"ref": "Two readings", "tag": "C", "alternative": nil}
	apitest.Status(t, e.Do(http.MethodPost, versionPath("pt:KA", "versions"), pay, conflict), 422, "a conflict needs its other reading")

	f := apitest.JSON[ruleFamily](t, e.Do(http.MethodPost, versionPath("pt:KA", "versions"), pay, ptVersion("2026-12-01", "250.00", "The new schedule")), 201)
	if len(f.Versions) != 2 || f.Versions[1].EffectiveFrom != "2026-12-01" || f.Versions[1].Origin != "company" || f.Versions[1].Source.Tag != "P" {
		t.Fatalf("Karnataka after the new version: %+v", f)
	}
	apitest.Status(t, e.Do(http.MethodPost, versionPath("pt:KA", "versions"), pay, ptVersion("2026-12-01", "250.00", "Again")), 409, "the same rule again")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'statutory_rule.versioned'`, apitest.TenantA); n != 1 {
		t.Errorf("%d versioned events, want 1", n)
	}

	// December computes with the company's version; November keeps the default.
	dec := apitest.JSON[runDetail](t, e.Do(http.MethodPost, "/api/v1/payroll/runs", pay, map[string]any{"period": "2026-12", "payDate": "2026-12-31"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/runs/"+dec.ID+"/compute", pay, nil), 200, "December computed")
	if got := pfOf(e, dec.ID, asha, "pt"); got != 25000 {
		t.Errorf("December's professional tax %d, want the company's Rs 250", got)
	}
	if got := pfOf(e, nov.ID, asha, "pt"); got != 20000 {
		t.Errorf("November's professional tax changed to %d", got)
	}

	// The adviser confirms the version read; a stale fingerprint is refused.
	apitest.Status(t, e.Do(http.MethodPost, versionPath("pt:KA", "confirmations"), pay,
		map[string]any{"effectiveFrom": "2026-12-01", "ruleSha": f.Versions[1].RuleSha}), 403, "the payroll person cannot confirm")
	apitest.Status(t, e.Do(http.MethodPost, versionPath("pt:KA", "confirmations"), adv,
		map[string]any{"effectiveFrom": "2026-12-01", "ruleSha": f.Versions[0].RuleSha}), 409, "the fingerprint of another rule")
	apitest.Status(t, e.Do(http.MethodPost, versionPath("pt:KA", "confirmations"), adv,
		map[string]any{"effectiveFrom": "2030-01-01", "ruleSha": f.Versions[1].RuleSha}), 404, "no version from that date")
	c := apitest.JSON[ruleFamily](t, e.Do(http.MethodPost, versionPath("pt:KA", "confirmations"), adv,
		map[string]any{"effectiveFrom": "2026-12-01", "ruleSha": f.Versions[1].RuleSha}), 201)
	if !c.Locked || c.Versions[1].Confirmation == nil || c.Versions[1].Confirmation.ConfirmedBy != "Payroll adviser" || c.Versions[0].Confirmation != nil {
		t.Fatalf("after the confirmation: %+v", c)
	}
	apitest.Status(t, e.Do(http.MethodPost, versionPath("pt:KA", "confirmations"), adv,
		map[string]any{"effectiveFrom": "2026-12-01", "ruleSha": f.Versions[1].RuleSha}), 409, "once")

	// Locked: the payroll person may no longer change Karnataka; the adviser may, confirmed at once.
	if body := apitest.Status(t, e.Do(http.MethodPost, versionPath("pt:KA", "versions"), pay, ptVersion("2027-01-01", "275.00", "After the lock")),
		403, "a locked family"); !strings.Contains(body, "statutory_rule_locked") {
		t.Errorf("a locked family's refusal: %s", body)
	}
	a := apitest.JSON[ruleFamily](t, e.Do(http.MethodPost, versionPath("pt:KA", "versions"), adv, ptVersion("2027-01-01", "275.00", "The adviser's change")), 201)
	if a.Versions[2].Confirmation == nil {
		t.Errorf("the adviser's version is not confirmed: %+v", a.Versions[2])
	}
	// Other families stay open to the payroll person.
	noPAN := map[string]any{"effectiveFrom": "2027-04-01", "reason": "Example",
		"rule": map[string]any{"percent": "25.00"}, "source": map[string]any{"ref": "Example (test)", "tag": "S", "alternative": nil}}
	apitest.Status(t, e.Do(http.MethodPost, versionPath("no_pan", "versions"), pay, noPAN), 201, "another family")
	apitest.Status(t, e.Do(http.MethodPost, versionPath("no_pan", "versions"), pay, noPAN), 409, "the same rule from the same date is no change")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'statutory_rule.confirmed'`, apitest.TenantA); n != 1 {
		t.Errorf("%d confirmed events, want 1", n)
	}
}

// Company B never sees company A's versions.
func TestStatutoryRulesStayInTheirCompany(t *testing.T) {
	e := apitest.New(t)
	e.Grant(e.User(apitest.TenantA, "set@tenant-a.example", "Settings A"), "payroll.settings.manage")
	e.Grant(e.User(apitest.TenantB, "set@tenant-b.example", "Settings B"), "payroll.settings.manage")
	sa, sb := e.SignIn("set@tenant-a.example"), e.SignIn("set@tenant-b.example")
	apitest.Status(t, e.Do(http.MethodPost, versionPath("esi", "versions"), sa, map[string]any{"effectiveFrom": "2027-04-01", "reason": "Example",
		"rule":   map[string]any{"ceiling": "22000.00", "disabledCeiling": "25000.00", "employeePercent": "0.75", "employerPercent": "3.25"},
		"source": map[string]any{"ref": "Example (test)", "tag": "S", "alternative": nil}}), 201, "company A's ESI version")
	b := familyIn(t, apitest.JSON[ruleList](t, e.Do(http.MethodGet, "/api/v1/payroll/statutory-rules", sb, nil), 200), "esi")
	for _, v := range b.Versions {
		if v.Origin != "default" {
			t.Fatalf("company B sees %+v", v)
		}
	}
}

// KL-153 (D-10): the adviser confirms each statutory file format for the company, once; the files
// themselves stay marked "Verify before filing". Company B's formats stay unconfirmed.
func TestStatutoryFormatsAreConfirmedByTheAdviser(t *testing.T) {
	e := apitest.New(t)
	e.Grant(e.User(apitest.TenantA, "set@tenant-a.example", "Settings A"), "payroll.settings.manage")
	e.Grant(e.User(apitest.TenantA, "adviser@tenant-a.example", "Payroll adviser"), "payroll.statutory.confirm")
	e.Grant(e.User(apitest.TenantB, "set@tenant-b.example", "Settings B"), "payroll.settings.manage")
	sa, adv, sb := e.SignIn("set@tenant-a.example"), e.SignIn("adviser@tenant-a.example"), e.SignIn("set@tenant-b.example")
	const ecr = "/api/v1/payroll/statutory-formats/epfo_ecr_2_0/confirmations"

	l := apitest.JSON[ruleList](t, e.Do(http.MethodGet, "/api/v1/payroll/statutory-rules", sa, nil), 200)
	// Seven formats since Z-28f added the LWF register (six since Z-28c2's arrear return, five before).
	if len(l.Formats) != 7 || l.Formats[0].Key != "epfo_ecr_2_0" || !l.Formats[0].Provisional || l.Formats[0].Confirmation != nil {
		t.Fatalf("the formats before: %+v", l.Formats)
	}
	apitest.Status(t, e.Do(http.MethodPost, ecr, sa, nil), 403, "the payroll settings holder cannot confirm a format")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/payroll/statutory-formats/no_such_format/confirmations", adv, nil), 404, "an unknown format")
	f := apitest.JSON[ruleFormat](t, e.Do(http.MethodPost, ecr, adv, nil), 201)
	if f.Key != "epfo_ecr_2_0" || f.Provisional || f.Confirmation == nil || f.Confirmation.ConfirmedBy != "Payroll adviser" {
		t.Fatalf("the confirmed format: %+v", f)
	}
	apitest.Status(t, e.Do(http.MethodPost, ecr, adv, nil), 409, "once")

	l = apitest.JSON[ruleList](t, e.Do(http.MethodGet, "/api/v1/payroll/statutory-rules", sa, nil), 200)
	if l.Formats[0].Confirmation == nil || l.Formats[1].Confirmation != nil {
		t.Fatalf("the formats after: %+v", l.Formats)
	}
	// The output settings show the same.
	settings := apitest.JSON[struct {
		Formats []ruleFormat `json:"formats"`
	}](t, e.Do(http.MethodGet, "/api/v1/payroll/statutory-output-settings", sa, nil), 200)
	if settings.Formats[0].Confirmation == nil || settings.Formats[0].Provisional {
		t.Fatalf("the output settings' formats: %+v", settings.Formats)
	}
	if b := apitest.JSON[ruleList](t, e.Do(http.MethodGet, "/api/v1/payroll/statutory-rules", sb, nil), 200); b.Formats[0].Confirmation != nil {
		t.Fatalf("company B sees company A's confirmation: %+v", b.Formats[0])
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'statutory_format.confirmed'`, apitest.TenantA); n != 1 {
		t.Errorf("%d format confirmations audited, want 1", n)
	}
}
