//go:build integration

package payroll_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// Performance follow-up 3: the proof lists read each latest submission once and take the declared
// amounts from it (app.tax_submission_declared, 00252), and the files of the proofs just read. Each
// figure must be the one the reads it replaces give: app.tax_proof_declared per proof and per
// section, the reminder count of the earlier query, and the files of each proof's current round.
// The references run in a transaction bound to the same session. Synthetic data only.
func TestTaxProofListsReadOnceAreTheSame(t *testing.T) {
	e := apitest.New(t)
	apitest.SeedDemo(e)
	asha := e.SignIn("asha@tenant-a.example")
	arjun := e.SignIn("arjun.subramanian@acubetech.example")
	// The latest submission must decide: payroll enters Arjun's (d0103) paper declaration again,
	// changed, with a previous employer (his second submission of 2026; his proofs stay).
	z := "0.00"
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/payroll/tax-declarations/00000000-0000-7000-8000-0000000d0103?taxYear=2026", asha,
		map[string]any{"submit": true, "reason": "Corrected from the employee's second paper form", "values": map[string]any{
			"regime": "old",
			"section80C": map[string]any{"fixedDeposit": z, "tuition": "30000.00", "nsc": z, "nss": z, "postOffice": z, "infraBonds": z, "nscInterest": z,
				"lifeInsurance": z, "elss": z, "nhb": z, "homePrincipal": z, "ppf": "55000.00", "pension80ccc": z},
			"otherDeductions":  map[string]any{"d80dd": z, "d80ddb": z, "d80e": "28000.00", "d80g": z},
			"rent":             map[string]any{"monthly": z, "metro": false, "landlordName": nil},
			"homeLoan":         map[string]any{"interest": z, "lender": nil},
			"otherIncome":      map[string]any{"savings": z, "deposits": z, "rental": z, "other": z},
			"previousEmployer": map[string]any{"employed": true, "salary": "300000.00", "pf": z, "pt": z, "tds": "12000.00"},
		}}), 200, "payroll corrects Arjun's declaration")
	if n := e.Count(`SELECT count(*) FROM (SELECT employee_id FROM tax_declaration_submissions WHERE tax_year = 2026
		GROUP BY employee_id HAVING count(*) > 1) x`); n == 0 {
		t.Fatal("no employee has two submissions of 2026; the latest-submission rule is not exercised")
	}
	tenant := db.NewTenant(e.D.Pool(t, testdb.App))
	bound := func(s apitest.Session, fn func(context.Context, db.Tx) error) {
		t.Helper()
		if err := tenant.Do(context.Background(), s.Token, db.Read, func(ctx context.Context, tx db.Tx, _ db.Binding) error { return fn(ctx, tx) }); err != nil {
			t.Fatal(err)
		}
	}
	declared := func(s apitest.Session, employee, section, item string) string {
		t.Helper()
		var v string
		bound(s, func(ctx context.Context, tx db.Tx) error {
			return tx.QueryRow(ctx, `SELECT app.tax_proof_declared($1, 2026, $2, $3)::text`, employee, section, item).Scan(&v)
		})
		return v
	}

	// Payroll's queue and its reminder count.
	type queue struct {
		Outstanding int
		Data        []struct {
			ID, Section, Declared string
			Item                  *string
			Files                 int
			Employee              struct{ ID string }
		}
	}
	q := apitest.JSON[queue](t, e.Do(http.MethodGet, "/api/v1/payroll/tax-proofs?taxYear=2026", asha, nil), 200)
	if len(q.Data) < 5 {
		t.Fatalf("the demo's proofs: %+v", q.Data)
	}
	stored := map[string]string{"lifeInsurance": "life_insurance", "infraBonds": "infra_bonds", "postOffice": "post_office",
		"nscInterest": "nsc_interest", "homePrincipal": "home_principal", "fixedDeposit": "fixed_deposit", "pension80ccc": "pension_80ccc"}
	itemOf := func(i *string) string {
		if i == nil {
			return ""
		}
		if v, ok := stored[*i]; ok {
			return v
		}
		return *i
	}
	sec := func(s string) string { return s } // sections are named as stored
	for _, p := range q.Data {
		var want string
		var files int
		bound(asha, func(ctx context.Context, tx db.Tx) error {
			return tx.QueryRow(ctx, `SELECT app.tax_proof_declared(p.employee_id, p.tax_year, p.section, p.item)::text,
				(SELECT count(*) FROM tax_proof_files x WHERE x.tenant_id = p.tenant_id AND x.proof_id = p.id AND x.round = p.round)::int
				FROM tax_proofs p WHERE p.id = $1`, p.ID).Scan(&want, &files)
		})
		if p.Declared != want || p.Files != files {
			t.Fatalf("proof %s (%s %v): declared %s, files %d; the earlier reads give %s, %d", p.ID, p.Section, p.Item, p.Declared, p.Files, want, files)
		}
		if got := declared(asha, p.Employee.ID, sec(p.Section), itemOf(p.Item)); got != want {
			t.Fatalf("proof %s: the section's declared amount %s, the proof's %s", p.ID, got, want)
		}
	}
	var before []string
	bound(asha, func(ctx context.Context, tx db.Tx) error {
		// The reminder count as it was read before 00252: tax_proof_declared per employee and key.
		return tx.QueryRow(ctx, `WITH keys (section, item) AS (VALUES ('c80', 'fixed_deposit'), ('c80', 'tuition'), ('c80', 'nsc'), ('c80', 'nss'),
			('c80', 'post_office'), ('c80', 'infra_bonds'), ('c80', 'nsc_interest'), ('c80', 'life_insurance'), ('c80', 'elss'), ('c80', 'nhb'),
			('c80', 'home_principal'), ('c80', 'ppf'), ('c80', 'pension_80ccc'), ('hra', ''), ('home_loan', ''), ('d80d_self', ''), ('d80d_parents', ''),
			('d80dd', ''), ('d80ddb', ''), ('d80e', ''), ('d80g', ''), ('nps', ''), ('previous', ''))
			SELECT coalesce(array_agg(e.id::text ORDER BY e.employee_code), '{}')
			  FROM employees e
			 WHERE (e.exit_date IS NULL OR e.exit_date >= (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t))
			   AND EXISTS (SELECT 1 FROM tax_declaration_submissions s WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id AND s.tax_year = 2026)
			   AND EXISTS (SELECT 1 FROM keys k
			     WHERE app.tax_proof_declared(e.id, 2026, k.section, k.item) > 0
			       AND NOT EXISTS (SELECT 1 FROM tax_proofs p
			         WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id AND p.tax_year = 2026 AND p.section = k.section
			           AND (p.item = k.item OR (k.section = 'c80' AND p.item = 'all')) AND p.status IN ('submitted', 'verified')))`).Scan(&before)
	})
	if len(before) == 0 || q.Outstanding != len(before) {
		t.Fatalf("outstanding: %d; the earlier query finds %d (%v)", q.Outstanding, len(before), before)
	}

	// Each employee's own list: every section and item, and the files of each proof.
	for _, s := range []apitest.Session{asha, arjun} {
		type mine struct {
			Items []struct {
				Section, Declared string
				Item              *string
				Proof             *struct {
					ID    string
					Files []struct{ ID string }
				}
			}
		}
		m := apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/tax-proofs?taxYear=2026", s, nil), 200)
		var me string
		bound(s, func(ctx context.Context, tx db.Tx) error {
			return tx.QueryRow(ctx, `SELECT id::text FROM employees WHERE user_id = app.current_user_id()`).Scan(&me)
		})
		proved := 0
		for _, it := range m.Items {
			if want := declared(s, me, sec(it.Section), itemOf(it.Item)); it.Declared != want && !(it.Item == nil && it.Section == "c80") {
				t.Fatalf("%s %s %v: declared %s, tax_proof_declared %s", me, it.Section, it.Item, it.Declared, want)
			}
			if it.Proof == nil {
				continue
			}
			proved++
			var want []string
			bound(s, func(ctx context.Context, tx db.Tx) error {
				// The files as they were read before: joined to the proof's current round.
				rows, err := tx.Query(ctx, `SELECT f.id::text FROM tax_proof_files x
					JOIN tax_proofs p ON p.tenant_id = x.tenant_id AND p.id = x.proof_id AND p.round = x.round
					JOIN files f ON f.tenant_id = x.tenant_id AND f.id = x.file_id
					WHERE x.proof_id = $1 ORDER BY x.created_at, x.id`, it.Proof.ID)
				if err != nil {
					return err
				}
				defer rows.Close()
				for rows.Next() {
					var id string
					if err := rows.Scan(&id); err != nil {
						return err
					}
					want = append(want, id)
				}
				return rows.Err()
			})
			got := []string{}
			for _, f := range it.Proof.Files {
				got = append(got, f.ID)
			}
			if len(want) == 0 || len(got) != len(want) {
				t.Fatalf("proof %s: files %v, the earlier read %v", it.Proof.ID, got, want)
			}
			for i := range got {
				if got[i] != want[i] {
					t.Fatalf("proof %s: files %v, the earlier read %v", it.Proof.ID, got, want)
				}
			}
		}
		if proved < 2 {
			t.Fatalf("%s: %d proofs in the list", me, proved)
		}
	}
}
