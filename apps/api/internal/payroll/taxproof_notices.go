package payroll

// Tax proof notices, reminders and "Push to payroll" (Z-21g; KL-112, KL-108; owner decision D-10).
// The employee is told when payroll asks for more on a proof or rejects it (the title never carries
// the reason: they read it on the proof). Payroll reminds the people whose proofs are outstanding,
// at most once a day for a tax year (a DEFAULT for the adviser, IMP-248), and "Push to payroll"
// computes again the year's computed runs whose declarations changed, so their TDS uses the
// verified amounts now (ProofVerification.dc.html L2253).

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// proofNotices are the notices a decision sends the employee.
var proofNotices = map[string]string{
	"tax_proof.info_requested": "tax.proof_needs_info",
	"tax_proof.rejected":       "tax.proof_rejected",
}

// proofKeys is every section and item a proof may be for, as SQL VALUES rows: the 80C items (not
// all, which is never proved anew), then the other sections. Built from the fixed lists above.
func proofKeys() string {
	var rows []string
	for _, s := range proofSections {
		if s != api.C80 {
			rows = append(rows, "('"+string(s)+"', '')")
			continue
		}
		for _, x := range proofItems {
			if x.api != api.TaxProofItemAll {
				rows = append(rows, "('c80', '"+x.db+"')")
			}
		}
	}
	return strings.Join(rows, ", ")
}

// latestSubmissions is each employee's latest submission of the tax year ($1), read once under row
// security for the whole statement: s is the row, for app.tax_submission_declared (00252), which is
// app.tax_proof_declared's CASE without its read. tax_proof_declared took the same latest row
// (submitted_at, then id, the later first), once per call (performance follow-up 3).
const latestSubmissions = `SELECT DISTINCT ON (s.employee_id) s.employee_id, s
	FROM tax_declaration_submissions s WHERE s.tenant_id = app.current_tenant_id() AND s.tax_year = $1
	ORDER BY s.employee_id, s.submitted_at DESC, s.id DESC`

// declaredFrom is a proof's declared amount from a latestSubmissions row l, as tax_proof_declared
// gives it (0 without a submission).
func declaredFrom(l, section, item string) string {
	return `coalesce(app.tax_submission_declared(` + l + `.s, ` + section + `, ` + item + `), 0)::numeric(12, 2)`
}

// outstanding lists the employees, still employed today, with something declared for the year and
// no proof of it under review or verified (one sent back or rejected counts as outstanding). A
// proof of the 80C items as one, from before Z-21f, covers every 80C item.
func outstanding(ctx context.Context, tx db.Tx, year int) ([]string, error) {
	today, err := leave.BusinessDate(ctx, tx)
	if err != nil {
		return nil, err
	}
	return outstandingOn(ctx, tx, year, today)
}

// outstandingOn is outstanding with the business date already read. Each latest submission and
// each proof of the year is read once (MATERIALIZED), not once per employee and section.
func outstandingOn(ctx context.Context, tx db.Tx, year int, today time.Time) ([]string, error) {
	var out []string
	err := tx.QueryRow(ctx, `WITH keys (section, item) AS (VALUES `+proofKeys()+`),
		latest AS MATERIALIZED (`+latestSubmissions+`),
		proved AS MATERIALIZED (SELECT p.tenant_id, p.employee_id, p.section, p.item FROM tax_proofs p
		  WHERE p.tax_year = $1 AND p.status IN ('submitted', 'verified'))
		SELECT coalesce(array_agg(e.id::text ORDER BY e.employee_code), '{}')
		  FROM employees e JOIN latest l ON (l.s).tenant_id = e.tenant_id AND l.employee_id = e.id
		 WHERE (e.exit_date IS NULL OR e.exit_date >= $2)
		   AND EXISTS (SELECT 1 FROM keys k
		     WHERE `+declaredFrom("l", "k.section", "k.item")+` > 0
		       AND NOT EXISTS (SELECT 1 FROM proved p
		         WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id AND p.section = k.section
		           AND (p.item = k.item OR (k.section = 'c80' AND p.item = 'all'))))`,
		year, today).Scan(&out)
	return out, err
}

// lastReminder is the year's latest reminder, if any.
func lastReminder(ctx context.Context, tx db.Tx, year int) (*api.TaxProofReminder, error) {
	var r api.TaxProofReminder
	err := tx.QueryRow(ctx, `SELECT r.sent_at, r.recipients, u.id, u.display_name FROM tax_proof_reminders r
		JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.sent_by
		WHERE r.tax_year = $1 ORDER BY r.sent_at DESC LIMIT 1`, year).Scan(&r.At, &r.Recipients, &r.By.Id, &r.By.Name)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &r, err
}

func (h *Handlers) SendTaxProofReminders(ctx context.Context, req api.SendTaxProofRemindersRequestObject) (api.SendTaxProofRemindersResponseObject, error) {
	var out api.TaxProofReminder
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		year, err := taxYearOf(ctx, tx, req.Params.TaxYear)
		if err != nil {
			return err
		}
		if closed, err := yearClosed(ctx, tx, year); err != nil {
			return err
		} else if closed {
			return errYearClosed()
		}
		w, err := readWindow(ctx, tx, year)
		if err != nil {
			return err
		}
		if w == nil {
			return module.Conflict("no_deadline", "Set the date proofs are due in the declaration window first.")
		}
		// One a day: serialise reminders of the company and year, then look at the last.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('tax_proof_reminders:' || app.current_tenant_id()::text || ':' || $1::int, 0))`, year); err != nil {
			return err
		}
		var recent bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM tax_proof_reminders WHERE tax_year = $1 AND sent_at > clock_timestamp() - interval '1 day')`, year).Scan(&recent); err != nil {
			return err
		}
		if recent {
			return module.Conflict("reminded_today", "A reminder went out in the last day. Send the next one tomorrow.")
		}
		people, err := outstanding(ctx, tx, year)
		if err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "tax.proof_reminder", Employees: people, Email: true,
			Params: map[string]string{"date": w.ProofsDue.Time.Format("2 Jan 2006")}}); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO tax_proof_reminders (tenant_id, tax_year, recipients, sent_by) VALUES ($1, $2, $3, $4)`,
			b.TenantID, year, len(people), b.UserID); err != nil {
			return err
		}
		r, err := lastReminder(ctx, tx, year)
		if err != nil {
			return err
		}
		out = *r
		return audit(ctx, tx, b, "tax_proof.reminded", "tax_proof", "")
	})
	if pr, ok, err := proofAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.SendTaxProofReminders200JSONResponse{Body: out}, nil
}

func (h *Handlers) PushTaxProofsToPayroll(ctx context.Context, req api.PushTaxProofsToPayrollRequestObject) (api.PushTaxProofsToPayrollResponseObject, error) {
	out := api.TaxProofPush{Runs: []struct {
		Id     openapi_types.UUID `json:"id"`
		Period string             `json:"period"`
	}{}}
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// Both: payroll.salary.manage decides proofs, payroll.runs.manage computes runs (needAll takes any one).
		for _, code := range []string{codeSalaryManage, codeRunsManage} {
			if err := needAll(ctx, tx, code); err != nil {
				return err
			}
		}
		year, err := taxYearOf(ctx, tx, req.Params.TaxYear)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id, period FROM payroll_runs WHERE kind <> 'settlement' AND status = 'computed'
			AND period >= make_date($1, 4, 1) AND period < make_date($1 + 1, 4, 1) ORDER BY period, id FOR UPDATE`, year)
		if err != nil {
			return err
		}
		type run struct {
			id     openapi_types.UUID
			period time.Time
		}
		var runs []run
		for rows.Next() {
			var r run
			if err := rows.Scan(&r.id, &r.period); err != nil {
				rows.Close()
				return err
			}
			runs = append(runs, r)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		var pushed []openapi_types.UUID
		for _, r := range runs {
			changed, err := inputsChangedSince(ctx, tx, r.id)
			if err != nil {
				return err
			}
			if !slices.Contains(changed, "declarations") {
				continue
			}
			if err := compute(ctx, tx, b, r.id, r.period); err != nil {
				return err
			}
			if err := audit(ctx, tx, b, "payroll_run.computed", "payroll_run", r.id.String()); err != nil {
				return err
			}
			pushed = append(pushed, r.id)
			out.Runs = append(out.Runs, struct {
				Id     openapi_types.UUID `json:"id"`
				Period string             `json:"period"`
			}{r.id, r.period.Format("2006-01")})
		}
		if len(pushed) > 0 {
			if err := tx.QueryRow(ctx, `SELECT count(DISTINCT l.employee_id) FROM payroll_run_lines l
				WHERE l.run_id = ANY($1) AND EXISTS (SELECT 1 FROM tax_proofs p WHERE p.tenant_id = l.tenant_id
				  AND p.employee_id = l.employee_id AND p.tax_year = $2 AND p.status = 'verified')`, pushed, year).Scan(&out.People); err != nil {
				return err
			}
		}
		return audit(ctx, tx, b, "tax_proof.pushed", "tax_proof", "")
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.PushTaxProofsToPayroll200JSONResponse{Body: out}, nil
}
