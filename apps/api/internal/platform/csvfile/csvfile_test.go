package csvfile

// The CSV rules every export file follows. The cases include those of the browser's csvField,
// which made the files before the exports came under the export rules (D-08, Z-09b3b).

import "testing"

func TestField(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"Asha A", "Asha A"},
		{"", ""},
		{"6.5", "6.5"},
		{`Kaveri, "Retail"`, `"Kaveri, ""Retail"""`},
		{"two\nlines", "\"two\nlines\""},
		// Text a spreadsheet would run as a formula starts with an apostrophe.
		{"=HYPERLINK(1)", "'=HYPERLINK(1)"},
		{"+1", "'+1"},
		{"-1", "'-1"},
		{"@SUM(A1)", "'@SUM(A1)"},
		{"\t=1", "'\t=1"},
		{"\r=1", "\"'\r=1\""},
		// Also after blanks, which a spreadsheet skips.
		{"  =1", "'  =1"},
		{"=1, 2", `"'=1, 2"`},
	} {
		if got := Field(c.in); got != c.want {
			t.Errorf("Field(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

func TestBytes(t *testing.T) {
	got := string(Bytes([]string{"A", "B"}, [][]string{{"x", "1"}, {"=y", "a,b"}}))
	if want := "\ufeffA,B\r\nx,1\r\n'=y,\"a,b\"\r\n"; got != want {
		t.Fatalf("Bytes = %q, want %q", got, want)
	}
}
