// Package pdf writes simple A4 documents (PDF 1.4) with text, rules and filled boxes, and PNG or
// JPEG images (Z-27e), using only the standard library (IMP-100). Positions are in points from the
// top-left of the page. Text is drawn in Inter regular and bold, embedded as a subset of the glyphs
// the document uses (UX-D-011, ttf.go), so the rupee sign prints; a character Inter has no glyph
// for prints as "?". Output is deterministic for the same input.
package pdf

import (
	"bytes"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// A4 in points.
const (
	PageWidth  = 595.28
	PageHeight = 841.89
)

// Info is the document information dictionary.
type Info struct {
	Title   string
	Created time.Time
}

// Doc is a document being drawn, one page at a time.
type Doc struct {
	pages  []*bytes.Buffer
	gray   float64
	images []*Image           // drawn images, numbered from 1 (Z-27e)
	used   [2]map[uint16]bool // the glyphs drawn in the regular and the bold font
}

// New starts an empty document; call Page before drawing.
func New() *Doc { return &Doc{used: [2]map[uint16]bool{{}, {}}} }

// Page starts a new page and makes it the one drawn on.
func (d *Doc) Page() {
	d.pages = append(d.pages, &bytes.Buffer{})
	d.gray = 0
}

// Pages is the number of pages so far.
func (d *Doc) Pages() int { return len(d.pages) }

func (d *Doc) cur() *bytes.Buffer {
	if len(d.pages) == 0 {
		panic("pdf: drawing before the first Page")
	}
	return d.pages[len(d.pages)-1]
}

// Gray sets the fill colour for text and boxes drawn next: 0 is black, 1 is white.
func (d *Doc) Gray(g float64) {
	d.gray = g
	fmt.Fprintf(d.cur(), "%s g\n", num(g))
}

// Text draws s with its baseline at y, starting at x: the glyphs' numbers in hex (Identity-H).
func (d *Doc) Text(x, y, size float64, bold bool, s string) {
	font, which := "F1", 0
	if bold {
		font, which = "F2", 1
	}
	f := fontFor(bold)
	var hex strings.Builder
	for _, r := range s {
		g := f.glyph(r)
		d.used[which][g] = true
		fmt.Fprintf(&hex, "%04X", g)
	}
	fmt.Fprintf(d.cur(), "BT /%s %s Tf %s %s Td <%s> Tj ET\n", font, num(size), num(x), num(PageHeight-y), hex.String())
}

// TextRight draws s ending at x.
func (d *Doc) TextRight(x, y, size float64, bold bool, s string) {
	d.Text(x-d.Width(s, size, bold), y, size, bold, s)
}

// Rule draws a straight line of the given width.
func (d *Doc) Rule(x1, y1, x2, y2, width float64) {
	fmt.Fprintf(d.cur(), "%s w %s %s m %s %s l S\n", num(width), num(x1), num(PageHeight-y1), num(x2), num(PageHeight-y2))
}

// Fill paints a box in the given gray, its top-left corner at x, y; the colour is then
// restored for what follows.
func (d *Doc) Fill(x, y, w, h, gray float64) {
	fmt.Fprintf(d.cur(), "%s g %s %s %s %s re f\n%s g\n", num(gray), num(x), num(PageHeight-y-h), num(w), num(h), num(d.gray))
}

// Width is the width of s in points.
func (d *Doc) Width(s string, size float64, bold bool) float64 {
	f := fontFor(bold)
	total := 0.0
	for _, r := range s {
		total += f.width(f.glyph(r))
	}
	return total * size / 1000
}

// Bytes is the finished file.
func (d *Doc) Bytes(info Info) []byte {
	var b bytes.Buffer
	var offsets []int
	obj := func(body string) {
		offsets = append(offsets, b.Len())
		fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", len(offsets), body)
	}
	b.WriteString("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
	kids := make([]string, len(d.pages))
	for i := range d.pages {
		kids[i] = fmt.Sprintf("%d 0 R", 6+2*i)
	}
	obj("<< /Type /Catalog /Pages 2 0 R >>")
	obj(fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d >>", strings.Join(kids, " "), len(d.pages)))
	// The two fonts' own objects (descendant font, descriptor, font file, ToUnicode map: four
	// each) follow the pages and the images.
	fontBase := 6 + 2*len(d.pages) + len(d.images)
	for i := range 2 {
		obj(fmt.Sprintf("<< /Type /Font /Subtype /Type0 /BaseFont /%s /Encoding /Identity-H /DescendantFonts [%d 0 R] /ToUnicode %d 0 R >>",
			d.subsetName(i), fontBase+4*i, fontBase+4*i+3))
	}
	meta := "<< /Producer (ACUBE HRMS)"
	if info.Title != "" {
		meta += " /Title (" + escape(encode(info.Title)) + ")"
	}
	if !info.Created.IsZero() {
		meta += " /CreationDate (D:" + info.Created.UTC().Format("20060102150405") + "Z)"
	}
	obj(meta + " >>")
	// The images follow the pages; every page may draw any of them.
	xobjects := ""
	if len(d.images) > 0 {
		refs := make([]string, len(d.images))
		for i := range d.images {
			refs[i] = fmt.Sprintf("/Im%d %d 0 R", i+1, 6+2*len(d.pages)+i)
		}
		xobjects = " /XObject << " + strings.Join(refs, " ") + " >>"
	}
	for i, p := range d.pages {
		obj(fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %s %s] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>%s >> /Contents %d 0 R >>",
			num(PageWidth), num(PageHeight), xobjects, 7+2*i))
		obj(fmt.Sprintf("<< /Length %d >>\nstream\n%sendstream", p.Len(), p.Bytes()))
	}
	for _, img := range d.images {
		obj(fmt.Sprintf("<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace %s /BitsPerComponent 8 /Filter %s /Length %d >>\nstream\n%s\nendstream",
			img.Width, img.Height, img.colorSpace, img.filter, len(img.data), img.data))
	}
	for i := range 2 {
		d.fontObjects(i, fontBase+4*i, obj)
	}
	xref := b.Len()
	fmt.Fprintf(&b, "xref\n0 %d\n0000000000 65535 f \n", len(offsets)+1)
	for _, o := range offsets {
		fmt.Fprintf(&b, "%010d 00000 n \n", o)
	}
	fmt.Fprintf(&b, "trailer\n<< /Size %d /Root 1 0 R /Info 5 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(offsets)+1, xref)
	return b.Bytes()
}

// num writes a coordinate with at most two decimals.
func num(v float64) string {
	s := strconv.FormatFloat(v, 'f', 2, 64)
	s = strings.TrimRight(strings.TrimRight(s, "0"), ".")
	if s == "-0" || s == "" {
		return "0"
	}
	return s
}

// escape writes a string's bytes for a PDF literal string: printable ASCII as is (with \, (
// and ) escaped), everything else as an octal escape.
func escape(b []byte) string {
	var s strings.Builder
	for _, c := range b {
		switch {
		case c == '\\' || c == '(' || c == ')':
			s.WriteByte('\\')
			s.WriteByte(c)
		case c >= 32 && c < 127:
			s.WriteByte(c)
		default:
			fmt.Fprintf(&s, "\\%03o", c)
		}
	}
	return s.String()
}

// encode maps text to WinAnsi; characters it cannot hold become "?".
func encode(s string) []byte {
	out := make([]byte, 0, len(s))
	for _, r := range s {
		switch {
		case r >= 32 && r < 127, r >= 0xA0 && r <= 0xFF:
			out = append(out, byte(r))
		default:
			if c, ok := winAnsiHigh[r]; ok {
				out = append(out, c)
			} else {
				out = append(out, '?')
			}
		}
	}
	return out
}

// The characters WinAnsi places in 0x80–0x9F.
var winAnsiHigh = map[rune]byte{
	'€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88,
	'‰': 0x89, 'Š': 0x8A, '‹': 0x8B, 'Œ': 0x8C, 'Ž': 0x8E, '‘': 0x91, '’': 0x92, '“': 0x93,
	'”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9A, '›': 0x9B,
	'œ': 0x9C, 'ž': 0x9E, 'Ÿ': 0x9F,
}

// Wrap breaks s into lines no wider than w at size: at spaces where it can, and between characters
// inside a word longer than w, so nothing runs off the page and no text is lost (IMP-174).
func (d *Doc) Wrap(s string, size float64, bold bool, w float64) []string {
	var out []string
	line := ""
	for _, word := range strings.Fields(s) {
		next := word
		if line != "" {
			next = line + " " + word
		}
		if d.Width(next, size, bold) <= w {
			line = next
			continue
		}
		if line != "" {
			out = append(out, line)
		}
		line = ""
		for _, r := range word {
			if line != "" && d.Width(line+string(r), size, bold) > w {
				out = append(out, line)
				line = ""
			}
			line += string(r)
		}
	}
	if line != "" {
		out = append(out, line)
	}
	return out
}
