package xlsxfile

import (
	"archive/zip"
	"bytes"
	"io"
	"strings"
	"testing"
)

func parts(t *testing.T, b []byte) map[string]string {
	t.Helper()
	z, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		t.Fatalf("not a zip: %v", err)
	}
	out := map[string]string{}
	for _, f := range z.File {
		r, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(r)
		r.Close()
		out[f.Name] = string(body)
	}
	return out
}

// Z-40d1 (owner decision D-24 (7)): a report's table as an Excel workbook of one sheet, made with
// the standard library only: a bold header row, numbers as numbers, everything else as text that
// a spreadsheet never runs as a formula.
func TestBytes(t *testing.T) {
	b := Bytes("Leave by type", []string{"Type", "Approved days", "Code"}, [][]string{
		{"Casual <leave> & \"more\"", "6.5", "007"},
		{"=HYPERLINK(\"http://x\")", "-12", "1e5"},
		{"bell\x07tab\tok", "", "12.50"},
	})
	p := parts(t, b)
	for _, name := range []string{"[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"} {
		if _, ok := p[name]; !ok {
			t.Fatalf("missing part %s; have %v", name, p)
		}
	}
	if !strings.Contains(p["xl/workbook.xml"], `name="Leave by type"`) {
		t.Fatalf("sheet name: %s", p["xl/workbook.xml"])
	}
	s := p["xl/worksheets/sheet1.xml"]
	for _, want := range []string{
		`<c r="A1" t="inlineStr" s="1"><is><t>Type</t></is></c>`,                                // bold header
		`<c r="A2" t="inlineStr"><is><t>Casual &lt;leave&gt; &amp; &#34;more&#34;</t></is></c>`, // escaped
		`<c r="B2"><v>6.5</v></c>`,                                                   // a number
		`<c r="C2" t="inlineStr"><is><t>007</t></is></c>`,                            // leading zero stays text
		`<c r="A3" t="inlineStr"><is><t>=HYPERLINK(&#34;http://x&#34;)</t></is></c>`, // never a formula
		`<c r="B3"><v>-12</v></c>`,
		`<c r="C3" t="inlineStr"><is><t>1e5</t></is></c>`,                                 // exponents stay text
		`<c r="A4" t="inlineStr"><is><t xml:space="preserve">belltab&#x9;ok</t></is></c>`, // control character dropped
		`<c r="C4"><v>12.50</v></c>`,
	} {
		if !strings.Contains(s, want) {
			t.Fatalf("sheet lacks %s:\n%s", want, s)
		}
	}
	if strings.Contains(s, "<f>") {
		t.Fatal("a formula was written")
	}
	if strings.Contains(s, `r="B4"`) {
		t.Fatal("an empty cell was written")
	}
	// The same input gives the same bytes.
	if !bytes.Equal(b, Bytes("Leave by type", []string{"Type", "Approved days", "Code"}, [][]string{
		{"Casual <leave> & \"more\"", "6.5", "007"}, {"=HYPERLINK(\"http://x\")", "-12", "1e5"}, {"bell\x07tab\tok", "", "12.50"}})) {
		t.Fatal("not deterministic")
	}
}

func TestColumnsAndSheetNames(t *testing.T) {
	for i, want := range map[int]string{0: "A", 25: "Z", 26: "AA", 27: "AB", 701: "ZZ", 702: "AAA"} {
		if got := column(i); got != want {
			t.Fatalf("column(%d) = %s, want %s", i, got, want)
		}
	}
	// Excel allows 31 characters and none of []:*?/\ in a sheet name.
	if got := sheetName("Claims: by type / status [2026]? with a very long name"); got != "Claims by type status 2026 with" {
		t.Fatalf("sheet name %q", got)
	}
	if got := sheetName("  "); got != "Report" {
		t.Fatalf("blank sheet name %q", got)
	}
}
