//go:build integration

package platformadmin_test

// D-85 and D-86 (migration 00290, IMP-414): a company the platform admin creates starts with
// common data it can edit, and may be marked Demo when it is created; the mark is in every read of
// the company and never changes. Fictional data only.

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/claimplan"
)

type tenantRead struct {
	Id, Slug string
	Demo     bool
}

func TestDemoCompaniesAndCommonData(t *testing.T) {
	e := apitest.New(t)
	e.MailerKey()
	a := e.NewPlatformAdmin("nila@platform.example", "Nila Platform")
	v, _, _ := e.PlatformEnrolled(a)
	create := func(slug, prefix string, demo any) tenantRead {
		body := map[string]any{"name": slug, "slug": slug, "employeeIdPrefix": prefix, "timezone": "Asia/Kolkata",
			"firstAdmin": map[string]any{"email": "owner@" + slug + ".example", "displayName": "Owner"}}
		if demo != nil {
			body["demo"] = demo
		}
		return apitest.JSON[tenantRead](t, e.P(http.MethodPost, base+"/tenants", v, body), http.StatusCreated)
	}
	plain := create("plain-co", "PLN", nil)
	demo := create("demo-co", "DMO", true)
	if plain.Demo || !demo.Demo {
		t.Fatalf("demo as created: %+v %+v", plain, demo)
	}
	if got := apitest.JSON[tenantRead](t, e.P(http.MethodGet, base+"/tenants/"+demo.Id, v, nil), http.StatusOK); !got.Demo {
		t.Fatalf("read back: %+v", got)
	}
	page := apitest.JSON[struct{ Data []tenantRead }](t, e.P(http.MethodGet, base+"/tenants", v, nil), http.StatusOK)
	marks := map[string]bool{}
	for _, x := range page.Data {
		marks[x.Slug] = x.Demo
	}
	if !marks["demo-co"] || marks["plain-co"] || marks["tenant-a"] {
		t.Fatalf("the list's marks: %v", marks)
	}
	apitest.Status(t, e.P(http.MethodPost, base+"/tenants", v, map[string]any{"name": "X", "slug": "x-co", "employeeIdPrefix": "XCO",
		"timezone": "Asia/Kolkata", "demo": "yes", "firstAdmin": map[string]any{"email": "o@x.example", "displayName": "O"}}), http.StatusUnprocessableEntity, "demo is a boolean")

	// The common data, for both; the fixtures' companies get none.
	for _, id := range []string{plain.Id, demo.Id} {
		for q, want := range map[string]int{
			`SELECT count(*) FROM departments WHERE tenant_id = $1`:                            8,
			`SELECT count(*) FROM grades WHERE tenant_id = $1`:                                 6,
			`SELECT count(*) FROM designations WHERE tenant_id = $1 AND grade_id IS NOT NULL`:  12,
			`SELECT count(*) FROM leave_types WHERE tenant_id = $1 AND status = 'inactive'`:    8,
			`SELECT count(*) FROM salary_components WHERE tenant_id = $1 AND NOT active`:       5,
			`SELECT count(*) FROM holiday_calendars WHERE tenant_id = $1 AND status = 'draft'`: 2,
		} {
			if n := e.Count(q, id); n != want {
				t.Fatalf("%s: %d, want %d", q, n, want)
			}
		}
	}
	if n := e.Count(`SELECT count(*) FROM departments WHERE tenant_id = $1`, apitest.TenantA); n == 8 {
		t.Fatal("the fixtures' company got common data")
	}

	// The claim types are the suggested set in force, as the "add suggested" action would add them.
	s, err := claimplan.SuggestedOn(time.Now())
	if err != nil {
		t.Fatal(err)
	}
	var want []string
	for _, ty := range s.Types {
		want = append(want, fmt.Sprintf("%s|%s|%s|%s|%s|%s|%t|%t|%s", ty.Code, ty.Name, ty.Group, ty.Period, ty.LimitNote, ty.Proof, ty.BillRequired, ty.ManagerStep, ty.Tax))
	}
	var got []string
	rows, err := e.D.Owner(t).Query(context.Background(), `SELECT concat_ws('|', code, name, claim_group, limit_period, limit_note, proof, bill_required::text, manager_step::text, tax_treatment), source
		FROM claim_types WHERE tenant_id = $1 ORDER BY sort_order`, demo.Id)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var line, source string
		if err := rows.Scan(&line, &source); err != nil {
			t.Fatal(err)
		}
		if source != s.Source.Ref {
			t.Fatalf("source %q, want %q", source, s.Source.Ref)
		}
		got = append(got, line)
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("claim types differ from the suggested set:\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}
