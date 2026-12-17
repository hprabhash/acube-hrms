package pdf

import (
	"bytes"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"
)

var when = time.Date(2026, 12, 14, 10, 30, 0, 0, time.UTC)

func build(t *testing.T, pages int, draw func(d *Doc)) []byte {
	t.Helper()
	d := New()
	for i := 0; i < pages; i++ {
		d.Page()
		draw(d)
	}
	return d.Bytes(Info{Title: "Test", Created: when})
}

// The file is well formed: header, objects at the offsets the cross-reference table gives,
// startxref pointing at the table, and the end-of-file marker.
func TestStructure(t *testing.T) {
	b := build(t, 2, func(d *Doc) { d.Text(40, 60, 12, false, "Hello") })
	if !bytes.HasPrefix(b, []byte("%PDF-1.4\n")) || !bytes.HasSuffix(b, []byte("%%EOF\n")) {
		t.Fatalf("header or trailer: %q … %q", b[:12], b[len(b)-8:])
	}
	m := regexp.MustCompile(`startxref\n(\d+)\n%%EOF\n$`).FindSubmatch(b)
	if m == nil {
		t.Fatal("no startxref")
	}
	at, _ := strconv.Atoi(string(m[1]))
	if !bytes.HasPrefix(b[at:], []byte("xref\n")) {
		t.Fatalf("startxref %d does not point at xref", at)
	}
	lines := strings.Split(string(b[at:]), "\n")
	var n int
	if _, err := fmt.Sscanf(lines[1], "0 %d", &n); err != nil || n < 2 {
		t.Fatalf("xref header %q", lines[1])
	}
	for i := 1; i < n; i++ {
		off, _ := strconv.Atoi(strings.Fields(lines[2+i])[0])
		if want := strconv.Itoa(i) + " 0 obj"; !bytes.HasPrefix(b[off:], []byte(want)) {
			t.Fatalf("object %d is not at offset %d", i, off)
		}
	}
	if got := bytes.Count(b, []byte("/Type /Page ")); got != 2 {
		t.Fatalf("%d pages, want 2", got)
	}
	if !bytes.Contains(b, []byte("/Count 2")) || !bytes.Contains(b, []byte("/MediaBox [0 0 595.28 841.89]")) {
		t.Fatal("page tree or A4 media box")
	}
	if !bytes.Contains(b, []byte("/CreationDate (D:20261214103000Z)")) || !bytes.Contains(b, []byte("/Title (Test)")) {
		t.Fatal("document information")
	}
}

// Text is escaped, mapped to WinAnsi (octal escapes for bytes outside ASCII), and characters
// WinAnsi cannot hold print as "?".
func TestTextEncoding(t *testing.T) {
	b := build(t, 1, func(d *Doc) {
		d.Text(40, 60, 10, false, `a(b)\c`)
		d.Text(40, 80, 10, true, "•••••3412K é – ₹ அ")
	})
	for _, want := range []string{`(a\(b\)\\c) Tj`, `(\225\225\225\225\2253412K \351 \226 ? ?) Tj`, "/F2 10 Tf", "/F1 10 Tf"} {
		if !bytes.Contains(b, []byte(want)) {
			t.Errorf("missing %q in\n%s", want, b)
		}
	}
	if !bytes.Contains(b, []byte("/BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding")) {
		t.Error("the bold font is Helvetica-Bold in WinAnsi")
	}
}

// Positions are given from the top of the page; the file holds them from the bottom.
func TestCoordinatesAndRightAlignment(t *testing.T) {
	d := New()
	d.Page()
	d.Text(40, 100, 10, false, "x")
	d.TextRight(500, 100, 10, false, "1,000.00")
	d.Rule(40, 120, 555, 120, 0.5)
	d.Fill(40, 130, 100, 20, 0.95)
	b := d.Bytes(Info{Created: when})
	for _, want := range []string{"40 741.89 Td", "0.5 w 40 721.89 m 555 721.89 l S", "0.95 g 40 691.89 100 20 re f"} {
		if !bytes.Contains(b, []byte(want)) {
			t.Errorf("missing %q in\n%s", want, b)
		}
	}
	// "1,000.00" in Helvetica 10: 6 digits × 5.56 + comma 2.78 + point 2.78 = 38.92.
	if w := d.Width("1,000.00", 10, false); w < 38.91 || w > 38.93 {
		t.Fatalf("width %v", w)
	}
	if !bytes.Contains(b, []byte("461.08 741.89 Td")) {
		t.Errorf("right-aligned text should start at 500 − 38.92\n%s", b)
	}
	if bw, w := d.Width("Rs", 10, true), d.Width("Rs", 10, false); bw <= w {
		t.Errorf("bold is wider: %v vs %v", bw, w)
	}
}

func TestDeterministic(t *testing.T) {
	draw := func(d *Doc) { d.Text(40, 60, 12, true, "Payslip") }
	if !bytes.Equal(build(t, 1, draw), build(t, 1, draw)) {
		t.Fatal("the same input must give the same bytes")
	}
}

func TestTextBeforePagePanics(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("drawing before Page must panic")
		}
	}()
	New().Text(0, 0, 10, false, "x")
}

// IMP-174 (Codex, Low): Wrap fits text to a width, breaking at spaces, and breaks a word longer than
// the width between characters, so no text runs off the page and none is lost.
func TestWrap(t *testing.T) {
	d := New()
	got := d.Wrap("Fictional Example Technologies Private Limited", 10, false, 120)
	if len(got) < 2 || strings.Join(got, " ") != "Fictional Example Technologies Private Limited" {
		t.Fatalf("wrapped at spaces: %q", got)
	}
	for _, l := range got {
		if d.Width(l, 10, false) > 120 {
			t.Errorf("%q is wider than 120", l)
		}
	}
	long := strings.Repeat("W", 60)
	got = d.Wrap(long, 10, true, 100)
	if strings.Join(got, "") != long {
		t.Fatalf("a long word lost text: %q", got)
	}
	for _, l := range got {
		if d.Width(l, 10, true) > 100 {
			t.Errorf("%q is wider than 100", l)
		}
	}
	if got := d.Wrap("   ", 10, false, 100); len(got) != 0 {
		t.Errorf("blank text gave %q", got)
	}
}
