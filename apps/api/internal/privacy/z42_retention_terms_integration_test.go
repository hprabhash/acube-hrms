//go:build integration

package privacy_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-42 (owner decision D-19, KL-173): the retention terms are editable per company and confirmed and
// locked by the legal adviser (privacy.retention.confirm), as D-10's statutory values are.
func TestRetentionTermsConfirmAndLock(t *testing.T) {
	e := apitest.New(t)
	adm := e.User(apitest.TenantA, "rt-admin@tenant-a.example", "Settings Holder")
	e.Grant(adm, "organization.settings.manage")
	adv := e.User(apitest.TenantA, "rt-adviser@tenant-a.example", "Legal Adviser")
	e.Grant(adv, "privacy.retention.confirm")
	a := e.SignIn("rt-admin@tenant-a.example")
	l := e.SignIn("rt-adviser@tenant-a.example")

	type terms struct {
		TermsSha             string
		ErasureDocumentTypes []string
		ConfirmedBy          *string
		CanEdit, CanConfirm  bool
	}
	type cat struct {
		Key, LegalBasis   string
		RecommendedMonths *int
		Customised        bool
	}
	type view struct {
		Categories []cat
		Terms      terms
	}
	find := func(v view, key string) cat {
		for _, c := range v.Categories {
			if c.Key == key {
				return c
			}
		}
		t.Fatalf("no category %s", key)
		return cat{}
	}

	v := apitest.JSON[view](t, e.Do(http.MethodGet, "/api/v1/retention-settings", a, nil), 200)
	if v.Terms.ConfirmedBy != nil || !v.Terms.CanEdit || v.Terms.CanConfirm || len(v.Terms.ErasureDocumentTypes) != 7 {
		t.Fatalf("before confirmation: %+v", v.Terms)
	}
	body := map[string]any{"covers": "Check-in and check-out times.", "legalBasis": "Register kept 3 years (adviser to confirm).",
		"countsFrom": "The day worked", "recommendedMonths": 36}
	v = apitest.JSON[view](t, e.Do(http.MethodPut, "/api/v1/retention-settings/terms/attendance", a, body), 200)
	if c := find(v, "attendance"); !c.Customised || c.RecommendedMonths == nil || *c.RecommendedMonths != 36 {
		t.Fatalf("attendance after the change: %+v", c)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/retention-settings/terms/attendance", a, body), 409, "no change")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/retention-settings/terms/nonsense", a, body), 404, "unknown category")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/retention-settings/terms/payroll", a, body), 422, "a kept category has no date basis")
	v = apitest.JSON[view](t, e.Do(http.MethodPut, "/api/v1/retention-settings/erasure-documents", a,
		map[string]any{"documentTypes": []string{"pan_card", "bank_proof"}}), 200)
	if strings.Join(v.Terms.ErasureDocumentTypes, ",") != "pan_card,bank_proof" {
		t.Fatalf("erasure documents: %v", v.Terms.ErasureDocumentTypes)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/retention-settings/confirm", a, map[string]any{"termsSha": v.Terms.TermsSha}), 403, "the settings holder cannot confirm")

	lv := apitest.JSON[view](t, e.Do(http.MethodGet, "/api/v1/retention-settings", l, nil), 200)
	if !lv.Terms.CanConfirm || !lv.Terms.CanEdit {
		t.Fatalf("the adviser: %+v", lv.Terms)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/retention-settings/confirm", l, map[string]any{"termsSha": strings.Repeat("0", 64)}), 409, "not what was read")
	lv = apitest.JSON[view](t, e.Do(http.MethodPost, "/api/v1/retention-settings/confirm", l, map[string]any{"termsSha": lv.Terms.TermsSha}), 200)
	if lv.Terms.ConfirmedBy == nil || *lv.Terms.ConfirmedBy != "Legal Adviser" {
		t.Fatalf("confirmed by: %v", lv.Terms.ConfirmedBy)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/retention-settings/confirm", l, map[string]any{"termsSha": lv.Terms.TermsSha}), 409, "already confirmed")

	v = apitest.JSON[view](t, e.Do(http.MethodGet, "/api/v1/retention-settings", a, nil), 200)
	if v.Terms.CanEdit {
		t.Fatal("the settings holder may no longer edit")
	}
	if got := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/retention-settings/terms/leave", a, map[string]any{"covers": "Leave.",
		"legalBasis": "Changed.", "countsFrom": "The last day of leave"}), 403, "locked"); !strings.Contains(got, "retention_terms_locked") {
		t.Fatalf("want retention_terms_locked: %s", got)
	}
	lv = apitest.JSON[view](t, e.Do(http.MethodPut, "/api/v1/retention-settings/terms/leave", l, map[string]any{"covers": "Decided leave requests.",
		"legalBasis": "Leave register, 3 years (adviser).", "countsFrom": "The last day of leave", "recommendedMonths": 36}), 200)
	if lv.Terms.ConfirmedBy == nil {
		t.Fatal("the adviser's change stays confirmed")
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE tenant_id = $1 AND action = 'retention_terms.confirmed'`, apitest.TenantA); n != 2 {
		t.Fatalf("%d confirmations audited, want 2", n)
	}
}
