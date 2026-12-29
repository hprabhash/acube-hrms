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

// UX-D-011 (D-79, D-83): text is drawn in embedded Inter, as glyph numbers; the rupee sign has its
// own glyph, and a character Inter has none for (here Tamil) prints as "?". PlainText reads it back.
func TestTextEncoding(t *testing.T) {
	b := build(t, 1, func(d *Doc) {
		d.Text(40, 60, 10, false, `a(b)\c`)
		d.Text(40, 80, 10, true, "•••••3412K é – ₹ அ")
	})
	plain := PlainText(b)
	for _, want := range []string{`(a\(b\)\\c) Tj`, "(•••••3412K é – ₹ ?) Tj", "/F2 10 Tf", "/F1 10 Tf"} {
		if !strings.Contains(plain, want) {
			t.Errorf("missing %q in\n%s", want, plain)
		}
	}
	if strings.Contains(string(b), ") Tj") || !strings.Contains(string(b), "> Tj") {
		t.Error("the file holds glyph numbers, not literal text")
	}
	reg, bold := fontFor(false), fontFor(true)
	if reg.glyph('₹') == reg.missing || bold.glyph('₹') == bold.missing || reg.glyph('அ') != reg.missing {
		t.Error("₹ has a glyph in both fonts; Tamil does not")
	}
	for _, want := range []string{
		"/Subtype /Type0 /BaseFont /", "+Inter-Regular /Encoding /Identity-H", "+Inter-Bold /Encoding /Identity-H",
		"/Subtype /CIDFontType2", "/CIDToGIDMap /Identity", "/FontFile2 ", "/Filter /FlateDecode", "beginbfchar",
	} {
		if !bytes.Contains(b, []byte(want)) {
			t.Errorf("missing %q", want)
		}
	}
	if bytes.Contains(b, []byte("Helvetica")) {
		t.Error("no standard font is used any more")
	}
	// ₹ (U+20B9) maps back to text through the ToUnicode map.
	if !bytes.Contains(b, []byte(fmt.Sprintf("<%04X> <20B9>", bold.glyph('₹')))) {
		t.Error("the ToUnicode map gives ₹")
	}
}

// The embedded font is a subset: a valid TrueType file far smaller than Inter, every drawn glyph
// (and each part of a composite glyph) kept with its own number and outline, the rest empty.
func TestFontSubset(t *testing.T) {
	f := fontFor(false)
	used := map[uint16]bool{f.glyph('A'): true, f.glyph('₹'): true}
	// Find a composite glyph among the accented letters, to check its parts come along.
	var composite uint16
	for _, r := range "éèêëáàâäíóúñçÉÁ" {
		g := f.glyph(r)
		if d := f.glyphData(g); len(d) >= 10 && int16(uint16(d[0])<<8|uint16(d[1])) < 0 {
			composite = g
			break
		}
	}
	if composite == 0 {
		t.Fatal("expected a composite accented letter in Inter")
	}
	used[composite] = true
	file := f.subset(used)
	if len(file) >= len(interRegular)/3 {
		t.Fatalf("subset is %d bytes of %d", len(file), len(interRegular))
	}
	sub, err := parseTTF(file, "sub")
	if err != nil {
		t.Fatalf("the subset parses: %v", err)
	}
	if len(sub.advance) != len(f.advance) {
		t.Fatal("glyph numbers are kept")
	}
	for g := range used {
		if !bytes.Equal(sub.glyphData(g), f.glyphData(g)) {
			t.Errorf("glyph %d differs", g)
		}
	}
	parts := map[uint16]bool{composite: true}
	f.closure(parts)
	if len(parts) < 2 {
		t.Fatal("a composite glyph has parts")
	}
	for g := range parts {
		if len(sub.glyphData(g)) == 0 && len(f.glyphData(g)) > 0 {
			t.Errorf("part %d of the composite glyph is missing", g)
		}
	}
	if b := f.glyph('B'); len(sub.glyphData(b)) != 0 {
		t.Error("an unused glyph is left empty")
	}
	// The whole file sums to 0xB1B0AFBA (head's checkSumAdjustment), and it has a version 3 post table.
	if sum := checksum(file); sum != 0xB1B0AFBA {
		t.Errorf("file checksum %#x, want 0xB1B0AFBA", sum)
	}
	if post := sub.tables["post"]; len(post) != 32 || post[0] != 0 || post[1] != 3 {
		t.Errorf("post table %x", post)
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
	// Widths are Inter's advances: the sum over the glyphs, scaled to the size.
	f := fontFor(false)
	want := 0.0
	for _, r := range "1,000.00" {
		want += float64(f.advance[f.glyph(r)]) * 10 / f.unitsPerEm
	}
	w := d.Width("1,000.00", 10, false)
	if w < want-0.001 || w > want+0.001 || w < 30 || w > 50 {
		t.Fatalf("width %v, want %v", w, want)
	}
	if !bytes.Contains(b, []byte(num(500-w)+" 741.89 Td")) {
		t.Errorf("right-aligned text should start at 500 − %v\n%s", w, b)
	}
	if bw, w := d.Width("₹ 12", 10, true), d.Width("₹ 12", 10, false); bw <= w {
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
