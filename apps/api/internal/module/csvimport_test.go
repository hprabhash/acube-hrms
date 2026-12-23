package module

// The shared CSV reader of the imports (Z-43b; D-37).

import (
	"strings"
	"testing"
)

func TestReadCSV(t *testing.T) {
	spec := CSVSpec{Columns: []string{"a", "b"}, Required: []string{"a"}, MaxRows: 2,
		Refused: func(c string) string {
			if strings.Contains(c, "password") {
				return "never"
			}
			return ""
		}}
	rows, read, ps := ReadCSV("\ufeffA, b ,extra\n 1 ,2,x\n3\n", spec)
	if read != 2 || len(rows) != 1 || rows[0].Line != 2 || rows[0].Cell("a") != "1" || rows[0].Cell("b") != "2" || rows[0].Cell("zz") != "" {
		t.Fatalf("rows %+v read %d", rows, read)
	}
	if len(ps) != 2 || ps[0].Line != 1 || ps[0].Column != "extra" || ps[1].Line != 3 {
		t.Fatalf("problems %+v", ps)
	}
	for _, c := range []struct{ text, want string }{
		{"", "The file has no rows to import."},
		{"b\n1\n", "This column is required."},
		{"a,a\n1,2\n", "This column appears twice."},
		{"a,password\n1,2\n", "never"},
		{"a\n1\n2\n3\n", "The file has 3 rows; import up to 2 at a time."},
		{"a\n\"1\n", "The file is not valid CSV: check its quotes."},
		{"a\n", "The file has no rows to import."},
	} {
		rows, _, ps := ReadCSV(c.text, spec)
		if len(rows) != 0 || len(ps) == 0 || ps[len(ps)-1].Message != c.want {
			t.Errorf("%q: rows %d problems %+v", c.text, len(rows), ps)
		}
	}
}
