package assets

// The asset import (Z-37d; owner decisions D-27 (9) and D-37; KL-95): a CSV file checked row by row
// with the rules for adding a device, then saved whole or not at all. parseImport checks each
// row's form; ImportAssets adds what only the database knows (tags the company already uses, in
// any branch, through app.asset_tags_taken; branch codes and whether the caller manages them).

import (
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

const maxImportRows = 1000

// importColumns are the columns the import reads, in the template's order.
var importColumns = []string{"tag", "category", "name", "serial_number", "purchase_date", "purchase_value", "vendor",
	"warranty_end", "refresh_on", "branch_code", "status", "notes"}

var importCategories = []string{"laptop", "desktop", "monitor", "phone", "tablet", "accessory", "other"}

type importRow struct {
	line       int
	w          api.AssetWrite
	branchCode string
}

type importProblems []api.AssetImportProblem

func (p *importProblems) add(line int, column, message string) {
	var c *string
	if column != "" {
		c = &column
	}
	*p = append(*p, api.AssetImportProblem{Line: line, Column: c, Message: message})
}

// parseImport reads the file and checks each row's form. A problem with the file as a whole (its
// header, its size, broken quoting) stops the reading.
func parseImport(text string) ([]importRow, importProblems) {
	var ps importProblems
	r := csv.NewReader(strings.NewReader(strings.TrimPrefix(text, "\ufeff")))
	r.FieldsPerRecord = -1
	header, err := r.Read()
	if errors.Is(err, io.EOF) {
		ps.add(1, "", "The file has no rows to import.")
		return nil, ps
	}
	if err != nil {
		ps.add(lineOf(err, 1), "", "The file is not valid CSV: check its quotes.")
		return nil, ps
	}
	at := map[string]int{}
	for i, h := range header {
		h = strings.ToLower(strings.TrimSpace(h))
		switch {
		case !slices.Contains(importColumns, h):
			ps.add(1, h, "This column is not one the import reads.")
		case at[h] != 0:
			ps.add(1, h, "This column appears twice.")
		default:
			at[h] = i + 1
		}
	}
	for _, need := range []string{"tag", "category", "name"} {
		if at[need] == 0 {
			ps.add(1, need, "This column is required.")
		}
	}
	if slices.ContainsFunc(ps, func(p api.AssetImportProblem) bool {
		return p.Column != nil && *p.Column != "" && p.Message != "This column is not one the import reads."
	}) {
		return nil, ps
	}
	var records [][]string
	var lines []int
	for {
		rec, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, importProblems{{Line: lineOf(err, 2), Message: "The file is not valid CSV: check its quotes."}}
		}
		line, _ := r.FieldPos(0)
		records, lines = append(records, rec), append(lines, line)
	}
	if len(records) == 0 {
		return nil, importProblems{{Line: 1, Message: "The file has no rows to import."}}
	}
	if len(records) > maxImportRows {
		return nil, importProblems{{Line: 1, Message: fmt.Sprintf("The file has %d rows; import up to 1,000 at a time.", len(records))}}
	}
	var rows []importRow
	seen := map[string]int{}
	for k, rec := range records {
		line := lines[k]
		if len(rec) != len(header) {
			ps.add(line, "", fmt.Sprintf("This row has %d values; the header has %d.", len(rec), len(header)))
			continue
		}
		cell := func(c string) string {
			if at[c] == 0 {
				return ""
			}
			return strings.TrimSpace(rec[at[c]-1])
		}
		opt := func(c string) *string {
			if v := cell(c); v != "" {
				return &v
			}
			return nil
		}
		before := len(ps)
		row := importRow{line: line, branchCode: strings.ToUpper(cell("branch_code"))}
		w := &row.w
		w.Tag = strings.ToUpper(cell("tag"))
		if !tagPattern.MatchString(w.Tag) {
			ps.add(line, "tag", "Use capitals, digits and hyphens, like LAP-0042.")
		}
		cat := strings.ToLower(cell("category"))
		if !slices.Contains(importCategories, cat) {
			ps.add(line, "category", "Use laptop, desktop, monitor, phone, tablet, accessory or other.")
		}
		w.Category = api.AssetCategory(cat)
		w.Name = cell("name")
		if w.Name == "" || len([]rune(w.Name)) > 120 {
			ps.add(line, "name", "Name the device, up to 120 characters.")
		}
		w.SerialNumber = opt("serial_number")
		if w.SerialNumber != nil && len([]rune(*w.SerialNumber)) > 60 {
			ps.add(line, "serial_number", "Up to 60 characters.")
		}
		date := func(c string) *openapi_types.Date {
			v := cell(c)
			if v == "" {
				return nil
			}
			d, err := time.Parse(time.DateOnly, v)
			if err != nil {
				ps.add(line, c, "Use a date like 2025-04-01.")
				return nil
			}
			return &openapi_types.Date{Time: d}
		}
		w.PurchaseDate, w.WarrantyEnd, w.RefreshOn = date("purchase_date"), date("warranty_end"), date("refresh_on")
		if w.PurchaseDate != nil && w.WarrantyEnd != nil && w.WarrantyEnd.Before(w.PurchaseDate.Time) {
			ps.add(line, "warranty_end", "The warranty ends on or after the purchase date.")
		}
		if w.PurchaseDate != nil && w.RefreshOn != nil && w.RefreshOn.Before(w.PurchaseDate.Time) {
			ps.add(line, "refresh_on", "The refresh date is on or after the purchase date.")
		}
		w.PurchaseValue = opt("purchase_value")
		if w.PurchaseValue != nil && !rupeePattern.MatchString(*w.PurchaseValue) {
			ps.add(line, "purchase_value", "Rupees, like 98000 or 98000.50.")
		}
		w.Vendor = opt("vendor")
		if w.Vendor != nil && len([]rune(*w.Vendor)) > 120 {
			ps.add(line, "vendor", "Up to 120 characters.")
		}
		if s := strings.ToLower(cell("status")); s != "" {
			if s != "in_stock" && s != "in_repair" && s != "retired" {
				ps.add(line, "status", "Use in_stock, in_repair or retired.")
			}
			st := api.AssetWriteStatus(s)
			w.Status = &st
		}
		w.Notes = opt("notes")
		if w.Notes != nil && len([]rune(*w.Notes)) > 1000 {
			ps.add(line, "notes", "Up to 1,000 characters.")
		}
		if w.Tag != "" {
			if first, dup := seen[w.Tag]; dup {
				ps.add(line, "tag", fmt.Sprintf("Another row already has this tag (line %d).", first))
			} else {
				seen[w.Tag] = line
			}
		}
		if len(ps) == before {
			rows = append(rows, row)
		}
	}
	return rows, ps
}

func lineOf(err error, fallback int) int {
	var pe *csv.ParseError
	if errors.As(err, &pe) && pe.StartLine > 0 {
		return pe.StartLine
	}
	return fallback
}

func (h *Handlers) ImportAssets(ctx context.Context, req api.ImportAssetsRequestObject) (api.ImportAssetsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	out := api.AssetImportResult{Problems: []api.AssetImportProblem{}}
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		if len(req.Body.Csv) > 900000 {
			return module.Invalid("/csv", "too_long", "Import up to 1,000 rows at a time.")
		}
		rows, ps := parseImport(req.Body.Csv)
		out.Rows = len(rows) + countRowLines(ps)
		// What only the database knows: the company's tags, its branch codes and the caller's reach.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('asset-tags:' || $1::text, 0))`, b.TenantID); err != nil {
			return err
		}
		tags := make([]string, 0, len(rows))
		for _, r := range rows {
			tags = append(tags, r.w.Tag)
		}
		var taken []string
		if err := tx.QueryRow(ctx, `SELECT app.asset_tags_taken($1)`, tags).Scan(&taken); err != nil {
			return err
		}
		type branch struct {
			id      openapi_types.UUID
			manages bool
		}
		branches := map[string]branch{}
		brs, err := tx.Query(ctx, `SELECT upper(code), id, app.bound_user_covers_branch('assets.manage', id) FROM branches`)
		if err != nil {
			return err
		}
		for brs.Next() {
			var code string
			var x branch
			if err := brs.Scan(&code, &x.id, &x.manages); err != nil {
				brs.Close()
				return err
			}
			branches[code] = x
		}
		brs.Close()
		if err := brs.Err(); err != nil {
			return err
		}
		var allBranches bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_covers_branch('assets.manage', NULL)`).Scan(&allBranches); err != nil {
			return err
		}
		for i := range rows {
			r := &rows[i]
			if slices.Contains(taken, r.w.Tag) {
				ps.add(r.line, "tag", "A device of the company already has this tag.")
			}
			if r.branchCode == "" {
				if !allBranches {
					ps.add(r.line, "branch_code", "Give one of your branches' codes: devices without a branch are kept by IT for all branches.")
				}
				continue
			}
			x, ok := branches[r.branchCode]
			switch {
			case !ok:
				ps.add(r.line, "branch_code", "No branch of the company has this code.")
			case !x.manages:
				ps.add(r.line, "branch_code", "You manage devices in other branches only.")
			default:
				r.w.BranchId = &x.id
			}
		}
		slices.SortStableFunc(ps, func(a, c api.AssetImportProblem) int { return a.Line - c.Line })
		out.Problems = ps
		if len(ps) > 0 || !req.Body.Save {
			return nil
		}
		for _, r := range rows {
			// As CreateAsset: a device is added in stock, then set in repair or retired.
			var id openapi_types.UUID
			if err := tx.QueryRow(ctx, `INSERT INTO assets (tenant_id, tag, category, name, serial_number, purchase_date, purchase_value, vendor,
				warranty_end, refresh_on, notes, branch_id) VALUES ($1, $2, $3, $4, $5, $6, $7::numeric, $8, $9, $10, $11, $12) RETURNING id`,
				b.TenantID, r.w.Tag, string(r.w.Category), r.w.Name, r.w.SerialNumber, dateTime(r.w.PurchaseDate), r.w.PurchaseValue, r.w.Vendor,
				dateTime(r.w.WarrantyEnd), dateTime(r.w.RefreshOn), r.w.Notes, r.w.BranchId).Scan(&id); err != nil {
				return err
			}
			if r.w.Status != nil && *r.w.Status != api.AssetWriteStatusInStock {
				if _, err := tx.Exec(ctx, `UPDATE assets SET status = $2 WHERE id = $1`, id, string(*r.w.Status)); err != nil {
					return err
				}
			}
		}
		out.Created = len(rows)
		return auditDetails(ctx, tx, b, "asset.imported", "asset_import", b.TenantID, map[string]string{"rows": fmt.Sprint(len(rows))})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ImportAssets200JSONResponse{Body: out}, nil
}

// countRowLines counts the data rows that a problem kept out of the parsed rows.
func countRowLines(ps importProblems) int {
	lines := map[int]bool{}
	for _, p := range ps {
		if p.Line > 1 {
			lines[p.Line] = true
		}
	}
	return len(lines)
}

func dateTime(d *openapi_types.Date) *time.Time {
	if d == nil {
		return nil
	}
	return &d.Time
}
