package assets

// Z-37d (owner decisions D-27 (9) and D-37; KL-95): the asset import's row checks, which repeat the
// rules for adding a device, and name every problem by line and column.

import (
	"fmt"
	"strings"
	"testing"
)

func problemsOf(csv string) []string {
	_, ps := parseImport(csv)
	out := []string{}
	for _, p := range ps {
		col := ""
		if p.Column != nil {
			col = *p.Column
		}
		out = append(out, strings.Join(strings.Fields(fmt.Sprintf("%03d %s %s", p.Line, col, p.Message)), " "))
	}
	return out
}

func TestParseImportReadsGoodRows(t *testing.T) {
	rows, ps := parseImport("\ufeffName,Tag,category,purchase_date,warranty_end,refresh_on,purchase_value,branch_code,status\r\n" +
		"ThinkPad T14,lap-0101,laptop,2025-04-01,2028-03-31,2029-04-01,98000.50,hq,in_repair\r\n" +
		"\r\n" +
		"\"Dell P2422H, 24-inch\",MON-0201,monitor,,,,,,\r\n")
	if len(ps) != 0 || len(rows) != 2 {
		t.Fatalf("rows %d, problems %v", len(rows), ps)
	}
	a := rows[0]
	if a.line != 2 || a.w.Tag != "LAP-0101" || a.w.Name != "ThinkPad T14" || string(a.w.Category) != "laptop" || a.branchCode != "HQ" ||
		a.w.PurchaseValue == nil || *a.w.PurchaseValue != "98000.50" || a.w.RefreshOn == nil || a.w.Status == nil || string(*a.w.Status) != "in_repair" {
		t.Fatalf("first row: %+v", a)
	}
	if b := rows[1]; b.line != 4 || b.w.Name != "Dell P2422H, 24-inch" || b.w.PurchaseDate != nil || b.branchCode != "" || b.w.Status != nil {
		t.Fatalf("second row, after a blank line: %+v", b)
	}
}

func TestParseImportNamesEveryProblem(t *testing.T) {
	got := problemsOf("tag,category,name,purchase_date,warranty_end,refresh_on,purchase_value,status,colour\n" +
		"LAP 1,laptop,ThinkPad,2025-04-01,2025-01-01,2024-12-31,98k,lost,red\n" +
		"LAP-0002,toaster,,04/01/2025,,,,,\n" +
		"LAP-0003,phone,Pixel,,,,,,\n" +
		"lap-0003,phone,Pixel again,,,,,,\n" +
		"LAP-0004,phone\n")
	want := []string{
		"001 colour This column is not one the import reads.",
		"002 tag Use capitals, digits and hyphens, like LAP-0042.",
		"002 warranty_end The warranty ends on or after the purchase date.",
		"002 refresh_on The refresh date is on or after the purchase date.",
		"002 purchase_value Rupees, like 98000 or 98000.50.",
		"002 status Use in_stock, in_repair or retired.",
		"003 category Use laptop, desktop, monitor, phone, tablet, accessory or other.",
		"003 name Name the device, up to 120 characters.",
		"003 purchase_date Use a date like 2025-04-01.",
		"005 tag Another row already has this tag (line 4).",
		"006 This row has 2 values; the header has 9.",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("problems:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

func TestParseImportRefusesABadFile(t *testing.T) {
	if got := problemsOf("tag,name\nLAP-1,X\n"); len(got) != 1 || got[0] != "001 category This column is required." {
		t.Fatalf("a missing column: %v", got)
	}
	if got := problemsOf("tag,category,name\n"); len(got) != 1 || got[0] != "001 The file has no rows to import." {
		t.Fatalf("no rows: %v", got)
	}
	if got := problemsOf("tag,category,name,tag\nA1,laptop,X,A2\n"); len(got) != 1 || got[0] != "001 tag This column appears twice." {
		t.Fatalf("a repeated column: %v", got)
	}
	big := "tag,category,name\n" + strings.Repeat("LAP-0001,laptop,X\n", 1001)
	if got := problemsOf(big); len(got) != 1 || got[0] != "001 The file has 1001 rows; import up to 1,000 at a time." {
		t.Fatalf("too many rows: %v", got)
	}
	if got := problemsOf("tag,category,name\n\"LAP-1,laptop,X\n"); len(got) != 1 || !strings.HasPrefix(got[0], "002 The file is not valid CSV") {
		t.Fatalf("broken quoting: %v", got)
	}
}
