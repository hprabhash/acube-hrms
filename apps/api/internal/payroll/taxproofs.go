package payroll

// Tax proofs (IMP-137, TAX-002): an employee proves each section of their latest old-regime
// declaration with one to five uploaded files (purpose tax_proof); payroll verifies (at most the
// lower of the proof and the declared amount, a lower amount with a reason), asks for
// information or rejects with a reason, and undoes a decision, never on their own proof. The
// database enforces all of it (migration 00059); runs use verified amounts once proofs are due
// (declarations_run.go). Amounts are never logged. Rules are provisional (BR-TAX-001, BR-TAX-002).

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/files"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// proofSections in the order the employee's list shows them; c80 lists its items (Z-21f).
var proofSections = []api.TaxProofSection{api.C80, api.Hra, api.HomeLoan, api.D80dSelf, api.D80dParents, api.D80dd, api.D80ddb, api.D80e, api.D80g, api.Nps, api.Previous}

// proofItems are the 80C items in the declaration's order, as the contract and the database name them
// (Z-21f); all is a proof of the items as one, kept from before 00128.
var proofItems = []struct {
	api api.TaxProofItem
	db  string
}{
	{api.TaxProofItemFixedDeposit, "fixed_deposit"}, {api.TaxProofItemTuition, "tuition"}, {api.TaxProofItemNsc, "nsc"},
	{api.TaxProofItemNss, "nss"}, {api.TaxProofItemPostOffice, "post_office"}, {api.TaxProofItemInfraBonds, "infra_bonds"},
	{api.TaxProofItemNscInterest, "nsc_interest"}, {api.TaxProofItemLifeInsurance, "life_insurance"}, {api.TaxProofItemElss, "elss"},
	{api.TaxProofItemNhb, "nhb"}, {api.TaxProofItemHomePrincipal, "home_principal"}, {api.TaxProofItemPpf, "ppf"},
	{api.TaxProofItemPension80ccc, "pension_80ccc"}, {api.TaxProofItemAll, "all"},
}

// itemOf is the contract's item for a stored one; nil for ”.
func itemOf(stored string) *api.TaxProofItem {
	for _, x := range proofItems {
		if x.db == stored {
			return module.Ptr(x.api)
		}
	}
	return nil
}

// storedItem is the database's name of an item.
func storedItem(i api.TaxProofItem) string {
	for _, x := range proofItems {
		if x.api == i {
			return x.db
		}
	}
	return ""
}

// proofSelect is a proof as the contract shows it, with the declared amount of the latest
// submission (row security limits both to what the caller may read).
const proofSelect = `SELECT p.id, e.id, e.employee_code, ` + personName + `, p.tax_year, p.section, p.item,
	app.tax_proof_declared(p.employee_id, p.tax_year, p.section, p.item)::text, p.claimed_amount::text, p.verified_amount::text,
	p.status, p.reason, p.round, p.version, p.submitted_at, p.reviewed_at, p.reviewed_by
	FROM tax_proofs p JOIN employees e ON e.tenant_id = p.tenant_id AND e.id = p.employee_id`

type proofRow struct {
	api.TaxProof
	reviewer *openapi_types.UUID
}

func scanProof(r pgx.Row) (proofRow, error) {
	var p proofRow
	var section, item, status string
	err := r.Scan(&p.Id, &p.Employee.Id, &p.Employee.Code, &p.Employee.Name, &p.TaxYear, &section, &item, &p.Declared, &p.Claimed, &p.Verified,
		&status, &p.Reason, &p.Round, &p.Version, &p.SubmittedAt, &p.ReviewedAt, &p.reviewer)
	p.Section, p.Item, p.Status, p.Files = api.TaxProofSection(section), itemOf(item), api.TaxProofStatus(status), []api.FileInfo{}
	return p, err
}

// readProofs reads the proofs the query selects, with the files of each one's current round.
func readProofs(ctx context.Context, tx db.Tx, where string, args ...any) ([]proofRow, error) {
	rows, err := tx.Query(ctx, proofSelect+` WHERE `+where+` ORDER BY p.submitted_at, p.id`, args...)
	if err != nil {
		return nil, err
	}
	out, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (proofRow, error) { return scanProof(r) })
	if err != nil || len(out) == 0 {
		return out, err
	}
	ids := make([]openapi_types.UUID, len(out))
	rounds := make([]int32, len(out))
	at := map[openapi_types.UUID]int{}
	for i, p := range out {
		ids[i], rounds[i], at[p.Id] = p.Id, int32(p.Round), i
	}
	// Row security shows a file to its uploader and to salary readers (migration 00059); a run
	// manager reads the amounts only. The files of each proof's current round, the round just read
	// with the proof (performance follow-up 3: the proofs are not read again for it).
	// The proof files and then the files are each read once (MATERIALIZED), the files by their ids
	// (an index condition): a join the planner ran as a loop read every file of the company, under
	// its row security, once per proof file.
	frows, err := tx.Query(ctx, `WITH x AS MATERIALIZED (SELECT x.tenant_id, x.id, x.proof_id, x.file_id, x.created_at FROM tax_proof_files x
		    JOIN unnest($1::uuid[], $2::int[]) AS r (id, round) ON x.proof_id = r.id AND x.round = r.round),
		f AS MATERIALIZED (SELECT f.tenant_id, `+files.InfoColumns+` FROM files f WHERE f.id = ANY (ARRAY(SELECT file_id FROM x)))
		SELECT x.proof_id, `+files.InfoColumns+` FROM x JOIN f ON f.tenant_id = x.tenant_id AND f.id = x.file_id
		ORDER BY x.created_at, x.id`, ids, rounds)
	if err != nil {
		return nil, err
	}
	defer frows.Close()
	for frows.Next() {
		var proof openapi_types.UUID
		f, err := files.ScanInfo(frows, &proof)
		if err != nil {
			return nil, err
		}
		p := &out[at[proof]]
		p.Files = append(p.Files, f)
	}
	return out, frows.Err()
}

func readProof(ctx context.Context, tx db.Tx, id openapi_types.UUID) (proofRow, error) {
	out, err := readProofs(ctx, tx, `p.id = $1`, id)
	if err != nil {
		return proofRow{}, err
	}
	if len(out) == 0 {
		return proofRow{}, module.NotFound()
	}
	return out[0], nil
}

// proofAnswer is answer, with the database's closed-year refusal (55000) as 409.
func proofAnswer(ctx context.Context, err error) (problem, bool, error) {
	if db.SQLState(err) == "55000" {
		err = errYearClosed()
	}
	return answer(ctx, err)
}

func errYearClosed() error {
	return module.Conflict("year_closed", "The tax year's March payroll is approved; its proofs no longer change.")
}

func yearClosed(ctx context.Context, tx db.Tx, year int) (bool, error) {
	var closed bool
	err := tx.QueryRow(ctx, `SELECT app.tax_year_payroll_closed($1)`, year).Scan(&closed)
	return closed, err
}

// ---- The employee ----

// myDeclared is the declared amount of every section and 80C item ("section:item", all included)
// for the employee and year, read in one statement from the latest submission, as
// app.tax_proof_declared gives each (performance follow-up 3: it was one statement per key).
func myDeclared(ctx context.Context, tx db.Tx, employee openapi_types.UUID, year int) (map[string]string, error) {
	var sections, items []string
	for _, s := range proofSections {
		if s != api.C80 {
			sections, items = append(sections, string(s)), append(items, "")
			continue
		}
		for _, x := range proofItems {
			sections, items = append(sections, "c80"), append(items, x.db)
		}
	}
	rows, err := tx.Query(ctx, `SELECT k.section, k.item, `+declaredFrom("l", "k.section", "k.item")+`::text
		FROM unnest($3::text[], $4::text[]) AS k (section, item)
		LEFT JOIN LATERAL (SELECT s FROM tax_declaration_submissions s
		    WHERE s.tenant_id = app.current_tenant_id() AND s.employee_id = $1 AND s.tax_year = $2
		    ORDER BY s.submitted_at DESC, s.id DESC LIMIT 1) l ON true`, employee, year, sections, items)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make(map[string]string, len(sections))
	for rows.Next() {
		var section, item, declared string
		if err := rows.Scan(&section, &item, &declared); err != nil {
			return nil, err
		}
		out[section+":"+item] = declared
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(out) != len(sections) {
		return nil, fmt.Errorf("payroll: %d declared amounts for %d keys", len(out), len(sections))
	}
	return out, nil
}

func (h *Handlers) ListMyTaxProofs(ctx context.Context, req api.ListMyTaxProofsRequestObject) (api.ListMyTaxProofsResponseObject, error) {
	var out api.MyTaxProofs
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		year, err := taxYearOf(ctx, tx, req.Params.TaxYear)
		if err != nil {
			return err
		}
		out.TaxYear = year
		var regime *string
		err = tx.QueryRow(ctx, `SELECT regime FROM tax_declaration_submissions WHERE employee_id = $1 AND tax_year = $2
			ORDER BY submitted_at DESC, id DESC LIMIT 1`, me, year).Scan(&regime)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if regime != nil {
			out.Regime = module.Ptr(api.TaxRegime(*regime))
		}
		w, err := readWindow(ctx, tx, year)
		if err != nil {
			return err
		}
		if w != nil {
			today, err := leave.BusinessDate(ctx, tx)
			if err != nil {
				return err
			}
			out.ProofsDue, out.DeadlinePassed = &w.ProofsDue, today.After(w.ProofsDue.Time)
		}
		if out.YearClosed, err = yearClosed(ctx, tx, year); err != nil {
			return err
		}
		proofs, err := readProofs(ctx, tx, `p.employee_id = $1 AND p.tax_year = $2`, me, year)
		if err != nil {
			return err
		}
		type key struct {
			section api.TaxProofSection
			item    string
		}
		byKey := map[key]*api.TaxProof{}
		for i := range proofs {
			k := key{proofs[i].Section, ""}
			if proofs[i].Item != nil {
				k.item = storedItem(*proofs[i].Item)
			}
			byKey[k] = &proofs[i].TaxProof
		}
		amounts, err := myDeclared(ctx, tx, me, year)
		if err != nil {
			return err
		}
		out.Items = []api.MyTaxProofItem{}
		for _, s := range proofSections {
			if s != api.C80 {
				item := api.MyTaxProofItem{Section: s, Proof: byKey[key{s, ""}], Declared: amounts[string(s)+":"]}
				out.Items = append(out.Items, item)
				continue
			}
			// 80C: an entry per declared item and per item proved (the latest declaration may have
			// dropped one), the items-as-one proof from before 00128, else one entry with no item.
			c80 := 0
			for _, x := range proofItems {
				declared := amounts["c80:"+x.db]
				p := byKey[key{api.C80, x.db}]
				if d, err := paise(declared); err != nil {
					return err
				} else if (d > 0 && x.api != api.TaxProofItemAll) || p != nil {
					out.Items = append(out.Items, api.MyTaxProofItem{Section: api.C80, Item: module.Ptr(x.api), Declared: declared, Proof: p})
					c80++
				}
			}
			if c80 == 0 {
				out.Items = append(out.Items, api.MyTaxProofItem{Section: api.C80, Declared: "0.00"})
			}
		}
		return nil
	})
	if pr, ok, err := proofAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListMyTaxProofs200JSONResponse{Body: out}, nil
}

func (h *Handlers) SubmitMyTaxProof(ctx context.Context, req api.SubmitMyTaxProofRequestObject) (api.SubmitMyTaxProofResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out proofRow
	var year int
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if year, err = taxYearOf(ctx, tx, req.Params.TaxYear); err != nil {
			return err
		}
		claimed, err := paise(in.Claimed)
		if err != nil || claimed <= 0 {
			return module.Invalid("/claimed", "required", "Enter the amount your documents support.")
		}
		// Z-21f: an 80C proof is for one item; no other section has one.
		item := ""
		switch {
		case in.Section == api.C80 && in.Item == nil:
			return module.Invalid("/item", "required", "Choose the 80C item this proof is for.")
		case in.Section == api.C80:
			item = storedItem(*in.Item)
		case in.Item != nil:
			return module.Invalid("/item", "not_allowed", "Only an 80C proof names an item.")
		}
		if n := len(in.FileIds); n < 1 || n > files.Policies["tax_proof"].PerRecord {
			return module.Invalid("/fileIds", "count", "Add one to five files.")
		}
		if closed, err := yearClosed(ctx, tx, year); err != nil {
			return err
		} else if closed {
			return errYearClosed()
		}
		var declared string
		if err := tx.QueryRow(ctx, `SELECT app.tax_proof_declared($1, $2, $3, $4)::text`, me, year, string(in.Section), item).Scan(&declared); err != nil {
			return err
		}
		if d, err := paise(declared); err != nil {
			return err
		} else if d <= 0 {
			return module.Conflict("not_declared", "Declare this under the old regime (an earlier employer's tax under either) and submit your declaration first.")
		}
		var id openapi_types.UUID
		var status string
		exists := false
		find := func() error {
			err := tx.QueryRow(ctx, `SELECT id, status FROM tax_proofs WHERE employee_id = $1 AND tax_year = $2 AND section = $3 AND item = $4
				FOR UPDATE`, me, year, string(in.Section), item).Scan(&id, &status)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			} else if err != nil {
				return err
			}
			exists = true
			if status == "verified" {
				return module.Conflict("verified", "This proof is verified. Ask payroll to undo the verification to submit it again.")
			}
			return nil
		}
		if err := find(); err != nil {
			return err
		}
		// A proof of the 80C items as one is kept from before 00128 and only submitted again.
		if item == "all" && !exists {
			return module.Invalid("/item", "required", "Choose the 80C item this proof is for.")
		}
		// Each file: a ready tax_proof upload of the caller's, attached to no proof yet.
		for _, f := range in.FileIds {
			var ok bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM files f WHERE f.id = $1 AND f.uploaded_by_user_id = $2
				AND f.purpose = 'tax_proof' AND f.status = 'ready'
				AND NOT EXISTS (SELECT 1 FROM tax_proof_files x WHERE x.tenant_id = f.tenant_id AND x.file_id = f.id))`, f, b.UserID).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return module.Invalid("/fileIds", "file", "Upload each file as a tax proof first; a file belongs to one proof.")
			}
		}
		if !exists {
			// A first submission of the same section from another device may be under way: then
			// this one waits for it and submits again over it (Codex, IMP-137).
			err := tx.QueryRow(ctx, `INSERT INTO tax_proofs (tenant_id, employee_id, tax_year, section, item, claimed_amount) VALUES ($1, $2, $3, $4, $5, $6)
				ON CONFLICT (tenant_id, employee_id, tax_year, section, item) DO NOTHING RETURNING id`, b.TenantID, me, year, string(in.Section), item, in.Claimed).Scan(&id)
			if errors.Is(err, pgx.ErrNoRows) {
				if err := find(); err != nil {
					return err
				}
				if !exists {
					return errors.New("payroll: a tax proof neither inserted nor found")
				}
			} else if err != nil {
				return err
			}
		}
		if exists {
			if _, err := tx.Exec(ctx, `UPDATE tax_proofs SET status = 'submitted', claimed_amount = $2 WHERE id = $1`, id, in.Claimed); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `INSERT INTO tax_proof_files (tenant_id, proof_id, file_id) SELECT $1, $2, unnest($3::uuid[])`,
			b.TenantID, id, in.FileIds); err != nil {
			if db.SQLState(err) == "23505" {
				return module.Invalid("/fileIds", "file", "A file belongs to one proof.")
			}
			return err
		}
		if out, err = readProof(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "tax_proof.submitted", "tax_proof", id.String())
	})
	if pr, ok, err := proofAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.SubmitMyTaxProof201JSONResponse{Body: out.TaxProof, Headers: api.SubmitMyTaxProof201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%d"`, out.Version)), Location: module.Location("/me/tax-proofs?taxYear=%d", year)}}, nil
}

// ---- Payroll ----

func (h *Handlers) ListTaxProofs(ctx context.Context, req api.ListTaxProofsRequestObject) (api.ListTaxProofsResponseObject, error) {
	out := api.TaxProofQueue{Data: []api.TaxProofQueueItem{}}
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryView, codeSalaryManage); err != nil { // not run managers, who read amounts in runs only (Codex)
			return err
		}
		year, err := taxYearOf(ctx, tx, req.Params.TaxYear)
		if err != nil {
			return err
		}
		out.TaxYear = year
		w, err := readWindow(ctx, tx, year)
		if err != nil {
			return err
		}
		if w != nil {
			out.ProofsDue = &w.ProofsDue
		}
		c := &out.Counts
		if err := tx.QueryRow(ctx, `SELECT count(*) FILTER (WHERE status = 'submitted'), count(*) FILTER (WHERE status = 'needs_info'),
			count(*) FILTER (WHERE status = 'verified'), count(*) FILTER (WHERE status = 'rejected'), count(*),
			min(submitted_at) FILTER (WHERE status = 'submitted')
			FROM tax_proofs WHERE tax_year = $1`, year).Scan(&c.Submitted, &c.NeedsInfo, &c.Verified, &c.Rejected, &c.All, &out.OldestSubmittedAt); err != nil {
			return err
		}
		c.ToReview, c.Done = c.Submitted+c.NeedsInfo, c.Verified+c.Rejected
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		// Z-21g: who a reminder would reach, and the last one sent.
		people, err := outstandingOn(ctx, tx, year, today)
		if err != nil {
			return err
		}
		out.Outstanding = len(people)
		if out.LastReminder, err = lastReminder(ctx, tx, year); err != nil {
			return err
		}
		var status, section *string
		if req.Params.Status != nil {
			status = module.Ptr(string(*req.Params.Status))
		}
		if req.Params.Section != nil {
			section = module.Ptr(string(*req.Params.Section))
		}
		// Each latest submission is read once for the list (performance follow-up 3).
		rows, err := tx.Query(ctx, `WITH latest AS MATERIALIZED (`+latestSubmissions+`)
			SELECT p.id, e.id, e.employee_code, `+personName+`, br.name, p.section, p.item,
			`+declaredFrom("l", "p.section", "p.item")+`::text, p.claimed_amount::text, p.verified_amount::text, p.status,
			p.submitted_at, p.reviewed_at,
			(SELECT count(*) FROM tax_proof_files x WHERE x.tenant_id = p.tenant_id AND x.proof_id = p.id AND x.round = p.round)::int
			FROM tax_proofs p JOIN employees e ON e.tenant_id = p.tenant_id AND e.id = p.employee_id
			LEFT JOIN latest l ON (l.s).tenant_id = p.tenant_id AND l.employee_id = p.employee_id
			LEFT JOIN LATERAL (SELECT bb.name FROM employee_positions ep JOIN branches bb ON bb.tenant_id = ep.tenant_id AND bb.id = ep.branch_id
			    WHERE ep.tenant_id = e.tenant_id AND ep.employee_id = e.id AND ep.effective_from <= $4
			    ORDER BY ep.effective_from DESC LIMIT 1) br ON true
			WHERE p.tax_year = $1 AND ($2::text IS NULL OR p.status = $2) AND ($3::text IS NULL OR p.section = $3)
			ORDER BY p.submitted_at, p.id`, year, status, section, today)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var r api.TaxProofQueueItem
			var sec, item, st string
			if err := rows.Scan(&r.Id, &r.Employee.Id, &r.Employee.Code, &r.Employee.Name, &r.Branch, &sec, &item, &r.Declared, &r.Claimed, &r.Verified,
				&st, &r.SubmittedAt, &r.ReviewedAt, &r.Files); err != nil {
				return err
			}
			r.Section, r.Item, r.Status = api.TaxProofSection(sec), itemOf(item), api.TaxProofStatus(st)
			out.Data = append(out.Data, r)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		return audit(ctx, tx, b, "tax_proof.viewed", "tax_proof", "")
	})
	if pr, ok, err := proofAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListTaxProofs200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetTaxProof(ctx context.Context, req api.GetTaxProofRequestObject) (api.GetTaxProofResponseObject, error) {
	var out api.TaxProofDetail
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryView, codeSalaryManage); err != nil { // not run managers, who read amounts in runs only (Codex)
			return err
		}
		p, err := readProof(ctx, tx, req.ProofId)
		if err != nil {
			return err
		}
		out = detailOf(p.TaxProof)
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		err = tx.QueryRow(ctx, `SELECT bb.name FROM employee_positions ep JOIN branches bb ON bb.tenant_id = ep.tenant_id AND bb.id = ep.branch_id
			WHERE ep.employee_id = $1 AND ep.effective_from <= $2 ORDER BY ep.effective_from DESC LIMIT 1`, p.Employee.Id, today).Scan(&out.Branch)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if p.reviewer != nil {
			var name string
			err := tx.QueryRow(ctx, `SELECT display_name FROM users WHERE id = $1`, *p.reviewer).Scan(&name)
			switch {
			case err == nil:
				out.ReviewedBy = &api.TaxProofReviewer{Id: *p.reviewer, Name: name}
			case !errors.Is(err, pgx.ErrNoRows):
				return err
			}
		}
		rules, err := companyRules(ctx, tx)
		if err != nil {
			return err
		}
		var f proofFlags
		err = tx.QueryRow(ctx, `SELECT s.d80d_parents_senior, s.d80dd_severe, s.d80ddb_senior,
			coalesce(date_part('year', age(make_date($2 + 1, 3, 31), e.birth_date)) >= 60, false)
			FROM tax_declaration_submissions s JOIN employees e ON e.tenant_id = s.tenant_id AND e.id = s.employee_id
			WHERE s.employee_id = $1 AND s.tax_year = $2 ORDER BY s.submitted_at DESC, s.id DESC LIMIT 1`, p.Employee.Id, p.TaxYear).
			Scan(&f.parentsSenior, &f.severe, &f.seniorPatient, &f.selfSenior)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if out.EligibleLimit, err = eligibleLimit(rules, p.TaxYear, p.Section, f); err != nil {
			return err
		}
		if out.Particulars, err = proofParticulars(ctx, tx, rules, p.Employee.Id, p.TaxYear, p.Section); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT action, status, claimed_amount::text, verified_amount::text, reason, round, created_at
			FROM tax_proof_events WHERE proof_id = $1 ORDER BY created_at, id`, p.Id)
		if err != nil {
			return err
		}
		out.History, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (api.TaxProofEvent, error) {
			var ev api.TaxProofEvent
			var action, status string
			err := r.Scan(&action, &status, &ev.Claimed, &ev.Verified, &ev.Reason, &ev.Round, &ev.At)
			ev.Action, ev.Status = api.TaxProofEventAction(action), api.TaxProofStatus(status)
			return ev, err
		})
		if err != nil {
			return err
		}
		rows, err = tx.Query(ctx, `SELECT `+files.InfoColumns+` FROM tax_proof_files x JOIN files f ON f.tenant_id = x.tenant_id AND f.id = x.file_id
			WHERE x.proof_id = $1 AND x.round < $2 ORDER BY x.round, x.created_at, x.id`, p.Id, p.Round)
		if err != nil {
			return err
		}
		if out.EarlierFiles, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (api.FileInfo, error) { return files.ScanInfo(r) }); err != nil {
			return err
		}
		return audit(ctx, tx, b, "tax_proof.viewed", "tax_proof", p.Id.String())
	})
	if pr, ok, err := proofAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetTaxProof200JSONResponse{Body: out}, nil
}

// proofParticulars are the Form No. 124 particulars of the latest submission for a house-rent or
// home-loan proof, and those missing (Z-21e; rule 205, Table Sl. 1 and 3). DEFAULT (D-10, for the
// adviser): the landlord's name and address whenever rent is declared, the relationship and PAN when
// the yearly rent is above the tax rule's threshold; the lender's name, address and PAN always.
func proofParticulars(ctx context.Context, tx db.Tx, rules *statutory.Rules, emp openapi_types.UUID, year int, section api.TaxProofSection) (*api.TaxProofParticulars, error) {
	if section != api.Hra && section != api.HomeLoan {
		return nil, nil
	}
	var rentText string
	var landlord, landlordAddress, relation, landlord5, lender, lenderAddress, lender5 *string
	err := tx.QueryRow(ctx, `SELECT (rent_monthly * 12)::text, landlord_name, landlord_address, landlord_relation, landlord_pan_last5,
		lender, lender_address, lender_pan_last5
		FROM tax_declaration_submissions WHERE employee_id = $1 AND tax_year = $2 ORDER BY submitted_at DESC, id DESC LIMIT 1`, emp, year).
		Scan(&rentText, &landlord, &landlordAddress, &relation, &landlord5, &lender, &lenderAddress, &lender5)
	if errors.Is(err, pgx.ErrNoRows) {
		rentText = "0"
	} else if err != nil {
		return nil, err
	}
	out := &api.TaxProofParticulars{Missing: []api.TaxProofParticularsMissing{}}
	need := func(v *string, m api.TaxProofParticularsMissing) {
		if v == nil {
			out.Missing = append(out.Missing, m)
		}
	}
	if section == api.HomeLoan {
		out.Party, out.Name, out.Address, out.PanMasked, out.PanAsked = api.Lender, lender, lenderAddress, maskedPAN(lender5), true
		need(lender, api.TaxProofParticularsMissingName)
		need(lenderAddress, api.TaxProofParticularsMissingAddress)
		need(lender5, api.TaxProofParticularsMissingPan)
		return out, nil
	}
	rent, err := paise(rentText)
	if err != nil {
		return nil, err
	}
	rule, err := rules.TaxRuleOn(time.Date(year, time.April, 1, 0, 0, 0, 0, time.UTC))
	if err != nil {
		return nil, err
	}
	out.Party, out.Name, out.Address, out.Relation, out.PanMasked = api.Landlord, landlord, landlordAddress, relation, maskedPAN(landlord5)
	out.PanAsked = rule.LandlordPANAsked(rent)
	if rent > 0 {
		need(landlord, api.TaxProofParticularsMissingName)
		need(landlordAddress, api.TaxProofParticularsMissingAddress)
	}
	if out.PanAsked {
		need(relation, api.TaxProofParticularsMissingRelation)
		need(landlord5, api.TaxProofParticularsMissingPan)
	}
	return out, nil
}

// detailOf is the proof as the detail starts it, before the branch, reviewer, limit and history.
func detailOf(p api.TaxProof) api.TaxProofDetail {
	return api.TaxProofDetail{Id: p.Id, Employee: p.Employee, TaxYear: p.TaxYear, Section: p.Section, Item: p.Item, Declared: p.Declared, Claimed: p.Claimed,
		Verified: p.Verified, Status: p.Status, Reason: p.Reason, Round: p.Round, Version: p.Version, SubmittedAt: p.SubmittedAt,
		ReviewedAt: p.ReviewedAt, Files: p.Files, History: []api.TaxProofEvent{}, EarlierFiles: []api.FileInfo{}}
}

// eligibleLimit is the engine's provisional limit for the section on the tax year's first day,
// for 80C and home-loan interest; none for the others (BR-TAX-001 open).
// proofFlags are what chooses a section's limit: the latest submission's flags and whether the
// employee is 60 or over at the tax year's end (Z-21).
type proofFlags struct{ parentsSenior, severe, seniorPatient, selfSenior bool }

func eligibleLimit(rules *statutory.Rules, year int, section api.TaxProofSection, f proofFlags) (*string, error) {
	rule, err := rules.TaxRuleOn(time.Date(year, 4, 1, 0, 0, 0, 0, time.UTC))
	if err != nil {
		return nil, err
	}
	pick := func(senior bool, normal, higher statutory.Paise) *string {
		if senior {
			return module.Ptr(higher.String())
		}
		return module.Ptr(normal.String())
	}
	switch section {
	case api.C80:
		return module.Ptr(rule.Cap80C.String()), nil
	case api.HomeLoan:
		return module.Ptr(rule.CapHomeLoan.String()), nil
	case api.D80dSelf:
		return pick(f.selfSenior, rule.Cap80DSelf, rule.Cap80DSenior), nil
	case api.D80dParents:
		return pick(f.parentsSenior, rule.Cap80DSelf, rule.Cap80DSenior), nil
	case api.D80dd:
		return pick(f.severe, rule.Cap80DD, rule.Cap80DDSevere), nil
	case api.D80ddb:
		return pick(f.seniorPatient, rule.Cap80DDB, rule.Cap80DDBSenior), nil
	case api.Nps:
		return module.Ptr(rule.CapNPS.String()), nil
	}
	// s.129 has no limit; s.133's depends on the year's income.
	return nil, nil
}

// decideProof applies one of payroll's decisions to a proof: never the caller's own (403), only from
// the statuses allowed (409 state), within the tax year (409 year_closed). set is the update's
// SET list, its arguments from $2.
func (h *Handlers) decideProof(ctx context.Context, id openapi_types.UUID, from []string, action string,
	set func(p proofRow) (string, []any, error)) (api.TaxProof, error) {
	var out proofRow
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSalaryManage); err != nil {
			return err
		}
		var emp openapi_types.UUID
		var status string
		err := tx.QueryRow(ctx, `SELECT employee_id, status FROM tax_proofs WHERE id = $1 FOR UPDATE`, id).Scan(&emp, &status)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		var own bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1)`, emp).Scan(&own); err != nil {
			return err
		}
		if own {
			return module.Refuse(httpx.Forbidden())
		}
		p, err := readProof(ctx, tx, id)
		if err != nil {
			return err
		}
		closed, err := yearClosed(ctx, tx, p.TaxYear)
		if err != nil {
			return err
		}
		if closed {
			return errYearClosed()
		}
		allowed := false
		for _, s := range from {
			allowed = allowed || s == status
		}
		if !allowed {
			return module.Conflict("state", "This proof is "+strings.ReplaceAll(status, "_", " ")+"; that is not possible now.")
		}
		sets, args, err := set(p)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE tax_proofs SET `+sets+` WHERE id = $1`, append([]any{id}, args...)...); err != nil {
			return err
		}
		if out, err = readProof(ctx, tx, id); err != nil {
			return err
		}
		// Z-21g: asking for more and rejecting tell the employee (never the reason, in the title).
		if typ, ok := proofNotices[action]; ok {
			if err := module.Notify(ctx, tx, module.Notice{Type: typ, Employees: []string{emp.String()}, Email: true}); err != nil {
				return err
			}
		}
		return audit(ctx, tx, b, action, "tax_proof", id.String())
	})
	return out.TaxProof, err
}

// proofReason trims a reason and refuses one shorter than three characters.
func proofReason(s *string) (string, error) {
	r := ""
	if s != nil {
		r = strings.TrimSpace(*s)
	}
	if len([]rune(r)) < 3 {
		return "", module.Invalid("/reason", "required", "Tell the employee what is missing or wrong.")
	}
	return r, nil
}

func (h *Handlers) VerifyTaxProof(ctx context.Context, req api.VerifyTaxProofRequestObject) (api.VerifyTaxProofResponseObject, error) {
	var in api.TaxProofVerify
	if req.Body != nil {
		in = *req.Body
	}
	out, err := h.decideProof(ctx, req.ProofId, []string{"submitted", "needs_info"}, "tax_proof.verified", func(p proofRow) (string, []any, error) {
		claimed, err := paise(p.Claimed)
		if err != nil {
			return "", nil, err
		}
		declared, err := paise(p.Declared)
		if err != nil {
			return "", nil, err
		}
		limit := min(claimed, declared)
		amount := limit
		if in.Verified != nil {
			if amount, err = paise(*in.Verified); err != nil || amount <= 0 {
				return "", nil, module.Invalid("/verified", "required", "Enter the amount the documents support, above nil; reject the proof otherwise.")
			}
		}
		if amount > limit {
			return "", nil, module.Invalid("/verified", "above_limit", "Verify at most "+limit.String()+", the lower of the proof and the declared amount.")
		}
		if limit <= 0 {
			return "", nil, module.Conflict("not_declared", "The section is no longer declared under the old regime; reject the proof instead.")
		}
		var reason *string
		if in.Reason != nil && strings.TrimSpace(*in.Reason) != "" || amount < limit {
			r, err := proofReason(in.Reason)
			if err != nil {
				return "", nil, err
			}
			reason = &r
		}
		return `status = 'verified', verified_amount = $2, reason = $3`, []any{amount.String(), reason}, nil
	})
	if pr, ok, err := proofAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.VerifyTaxProof200JSONResponse{Body: out}, nil
}

// sendBack asks for information or rejects, with a reason.
func (h *Handlers) sendBack(ctx context.Context, id openapi_types.UUID, body *api.TaxProofReason, status, action string, from ...string) (api.TaxProof, error) {
	var reason *string
	if body != nil {
		reason = &body.Reason
	}
	return h.decideProof(ctx, id, from, action, func(proofRow) (string, []any, error) {
		r, err := proofReason(reason)
		if err != nil {
			return "", nil, err
		}
		return `status = $2, verified_amount = NULL, reason = $3`, []any{status, r}, nil
	})
}

func (h *Handlers) AskTaxProofInfo(ctx context.Context, req api.AskTaxProofInfoRequestObject) (api.AskTaxProofInfoResponseObject, error) {
	out, err := h.sendBack(ctx, req.ProofId, req.Body, "needs_info", "tax_proof.info_requested", "submitted")
	if pr, ok, err := proofAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AskTaxProofInfo200JSONResponse{Body: out}, nil
}

func (h *Handlers) RejectTaxProof(ctx context.Context, req api.RejectTaxProofRequestObject) (api.RejectTaxProofResponseObject, error) {
	out, err := h.sendBack(ctx, req.ProofId, req.Body, "rejected", "tax_proof.rejected", "submitted", "needs_info")
	if pr, ok, err := proofAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RejectTaxProof200JSONResponse{Body: out}, nil
}

func (h *Handlers) UndoTaxProofDecision(ctx context.Context, req api.UndoTaxProofDecisionRequestObject) (api.UndoTaxProofDecisionResponseObject, error) {
	out, err := h.decideProof(ctx, req.ProofId, []string{"verified", "rejected"}, "tax_proof.undone", func(proofRow) (string, []any, error) {
		return `status = 'submitted', verified_amount = NULL, reason = NULL`, nil, nil
	})
	if pr, ok, err := proofAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.UndoTaxProofDecision200JSONResponse{Body: out}, nil
}
