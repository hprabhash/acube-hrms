package employees

// The bank account import (Z-43b; owner decisions D-37 and D-28 (1); IMP-353): a CSV file of
// employees' bank accounts, each checked with the rules of HR's single add (AddEmployeeBankAccount)
// and saved whole or not at all. Each account is sealed to its row and added unverified, so the
// verification step stays; a primary one clears the person's other primary.

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

var bankImportSpec = module.CSVSpec{
	Columns:  []string{"employee_code", "account_holder_name", "account_number", "ifsc", "is_primary"},
	Required: []string{"employee_code", "account_holder_name", "account_number", "ifsc"},
	MaxRows:  1000,
}

type bankImportRow struct {
	line                 int
	code, holder, number string
	ifsc                 string
	primary              bool
	employee             openapi_types.UUID
}

// parseBankImport checks each row's form, and the file's own consistency: one primary per person
// and no number twice for a person. A problem never repeats the number.
func parseBankImport(text string) ([]bankImportRow, int, module.ImportProblems) {
	recs, read, ps := module.ReadCSV(text, bankImportSpec)
	var rows []bankImportRow
	primaryAt := map[string]int{}
	numberAt := map[string]int{}
	for _, rec := range recs {
		line := rec.Line
		r := bankImportRow{line: line, code: strings.ToUpper(rec.Cell("employee_code")), holder: rec.Cell("account_holder_name"),
			number: rec.Cell("account_number"), ifsc: strings.ToUpper(rec.Cell("ifsc"))}
		if r.code == "" {
			ps.Add(line, "employee_code", "Give the person's employee code.")
		}
		if r.holder == "" || len([]rune(r.holder)) > 200 {
			ps.Add(line, "account_holder_name", "Enter the account holder's name, up to 200 characters.")
		}
		if !bankNumberOK(r.number) {
			ps.Add(line, "account_number", "Enter 9 to 18 digits.")
		}
		if !ifsc.MatchString(r.ifsc) {
			ps.Add(line, "ifsc", "Enter an IFSC such as HDFC0001234.")
		}
		switch strings.ToLower(rec.Cell("is_primary")) {
		case "", "no", "false":
		case "yes", "true":
			r.primary = true
		default:
			ps.Add(line, "is_primary", "Use yes, no or leave it blank.")
		}
		if r.code != "" && r.primary {
			if first, dup := primaryAt[r.code]; dup {
				ps.Add(line, "is_primary", fmt.Sprintf("Line %d already makes an account primary for this person.", first))
			} else {
				primaryAt[r.code] = line
			}
		}
		if r.code != "" && bankNumberOK(r.number) {
			key := r.code + "\x00" + r.number
			if first, dup := numberAt[key]; dup {
				ps.Add(line, "account_number", fmt.Sprintf("Line %d already gives this person this account.", first))
			} else {
				numberAt[key] = line
			}
		}
		rows = append(rows, r)
	}
	return rows, read, ps
}

// ImportBankAccounts checks a file of bank accounts and, with save and no problem, adds them all.
func (h *Handlers) ImportBankAccounts(ctx context.Context, req api.ImportBankAccountsRequestObject) (api.ImportBankAccountsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	out := api.EmployeeImportResult{Problems: []api.EmployeeImportProblem{}}
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, bankManage); err != nil {
			return err
		}
		if len(req.Body.Csv) > 900000 {
			return module.Invalid("/csv", "too_long", "Import up to 1,000 rows at a time.")
		}
		rows, read, ps := parseBankImport(req.Body.Csv)
		out.Rows = read
		// What only the database knows: who the codes are, whether the caller's bank grant covers
		// them, and whether one is the caller's own record.
		var codes []string
		for _, r := range rows {
			if r.code != "" {
				codes = append(codes, r.code)
			}
		}
		type person struct {
			id          openapi_types.UUID
			covers, own bool
		}
		people := map[string]person{}
		rs, err := tx.Query(ctx, `SELECT employee_code, id, app.current_user_covers_employee($2, id), user_id IS NOT DISTINCT FROM $3::uuid
			FROM employees WHERE employee_code = ANY ($1)`, codes, bankManage, b.UserID)
		if err != nil {
			return err
		}
		for rs.Next() {
			var c string
			var x person
			if err := rs.Scan(&c, &x.id, &x.covers, &x.own); err != nil {
				rs.Close()
				return err
			}
			people[c] = x
		}
		rs.Close()
		if err := rs.Err(); err != nil {
			return err
		}
		for i := range rows {
			r := &rows[i]
			if r.code == "" {
				continue
			}
			x, ok := people[r.code]
			switch {
			case !ok || !x.covers:
				ps.Add(r.line, "employee_code", "No employee within your bank access has this code.")
			case x.own:
				ps.Add(r.line, "employee_code", "You can't add bank accounts to your own record.")
			default:
				r.employee = x.id
			}
		}
		out.Problems = importProblems(ps.Sorted())
		if len(ps) > 0 || !req.Body.Save {
			return nil
		}
		for _, r := range rows {
			if err := lockEmployee(ctx, tx, "bank", r.employee); err != nil {
				return err
			}
			id, err := uuid.NewV7()
			if err != nil {
				return err
			}
			sealed, err := h.Auth.Fields.Seal(BankAccountContext(b.TenantID, id.String()), []byte(r.number))
			if err != nil {
				return err
			}
			if r.primary {
				if _, err := tx.Exec(ctx, `UPDATE employee_bank_accounts SET is_primary = false WHERE employee_id = $1 AND is_primary`, r.employee); err != nil {
					return err
				}
			}
			if _, err := tx.Exec(ctx, `INSERT INTO employee_bank_accounts (id, tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, id, b.TenantID, r.employee, r.holder, sealed, r.number[len(r.number)-4:], r.ifsc, r.primary); err != nil {
				return err
			}
			if err := db.RecordAudit(ctx, tx, b, "employee.bank_account_added", "employee", r.employee.String(), httpx.RequestIDFrom(ctx)); err != nil {
				return err
			}
		}
		out.Created = len(rows)
		return db.RecordAuditDetails(ctx, tx, b, "employee.bank_accounts_imported", "bank_account_import", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"rows": fmt.Sprint(len(rows))})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ImportBankAccounts200JSONResponse{Body: out}, nil
}

// importProblems turns the shared problems into the contract's.
func importProblems(ps module.ImportProblems) []api.EmployeeImportProblem {
	out := make([]api.EmployeeImportProblem, 0, len(ps))
	for _, p := range ps {
		var c *string
		if p.Column != "" {
			c = module.Ptr(p.Column)
		}
		out = append(out, api.EmployeeImportProblem{Line: p.Line, Column: c, Message: p.Message})
	}
	return out
}
