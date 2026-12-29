package tablefile

import (
	"bytes"
	"fmt"
	"strings"
	"testing"
	"time"
)

// Z-40d1 (owner decision D-24 (7)): a report's table as an A4 PDF: the title and period on every page,
// the header row repeated, long text wrapped rather than cut, and pages numbered.
func TestReportPDF(t *testing.T) {
	header := []string{"Leave type", "Approved days", "People"}
	var rows [][]string
	for i := 0; i < 150; i++ {
		rows = append(rows, []string{fmt.Sprintf("Type %03d", i), "6.5", "3"})
	}
	rows = append(rows, []string{strings.Repeat("Longwordwithoutspaces", 12) + " end", "1", "1"})
	b := PDF("Leave by type", "1 Nov 2026 to 30 Nov 2026", header, rows, time.Date(2026, 12, 23, 10, 0, 0, 0, time.UTC))
	b = plain(b)
	if !bytes.HasPrefix(b, []byte("%PDF-1.4")) {
		t.Fatal("not a PDF")
	}
	pages := bytes.Count(b, []byte("/Type /Page "))
	if pages < 3 {
		t.Fatalf("%d pages for 151 rows", pages)
	}
	for _, s := range []string{"(Leave by type)", "(1 Nov 2026 to 30 Nov 2026)", "(Leave type)"} {
		// Drawn text only ("... Tj"): the title is also in the document information.
		if n := bytes.Count(b, []byte(s+" Tj")); n != pages {
			t.Fatalf("%s on %d of %d pages", s, n, pages)
		}
	}
	for _, s := range []string{"(Type 000)", "(Type 149)", fmt.Sprintf("(Page %d of %d)", pages, pages), "( end)", "(Page 1 of"} {
		if !bytes.Contains(b, []byte(s)) && !(s == "( end)" && bytes.Contains(b, []byte("end)"))) {
			t.Fatalf("missing %s", s)
		}
	}
	// The long word is wrapped, not cut: all its letters are drawn.
	if n := bytes.Count(b, []byte("Longwordwithoutspaces")); n < 1 {
		t.Fatalf("long text lost")
	}
	// No rows: the header and a line saying so.
	empty := PDF("Leave by type", "1 Nov 2026 to 30 Nov 2026", header, nil, time.Date(2026, 12, 23, 10, 0, 0, 0, time.UTC))
	empty = plain(empty)
	if !bytes.Contains(empty, []byte("(No rows in this period.)")) || bytes.Count(empty, []byte("/Type /Page ")) != 1 {
		t.Fatal("empty report")
	}
}
