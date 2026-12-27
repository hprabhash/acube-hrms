package policies

// A version's chapters drawn as an A4 PDF (D-66: the PDF is an extra; the text in the app is the
// handbook). platform/pdf draws in embedded Inter (UX-D-011), which has Latin, Greek, Cyrillic and
// the rupee sign but no Indian scripts, so Devanagari, Tamil and most emoji print as "?": a known
// limitation of the rendered PDF, not of the text, which the app shows in full. HR can still
// publish an uploaded PDF with the version for such text. Output is deterministic for the same
// version: two passes, the first to count the pages for "Page n of N".

import (
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
)

// handbookPDF is what the PDF shows of a version.
type handbookPDF struct {
	document  string
	label     *string
	number    int
	effective time.Time
	published time.Time
	publisher *string
	chapters  []pdfChapter
}

type pdfChapter struct {
	ordinal int
	title   string
	body    string
	changed bool
	note    *string
}

const (
	pdfMargin  = 56.0
	pdfTop     = 60.0
	pdfBottom  = pdf.PageHeight - 64
	pdfWidth   = pdf.PageWidth - 2*pdfMargin
	textSize   = 10.5
	textLead   = 14.5
	tableSize  = 9.5
	tableLead  = 12.5
	footerSize = 8.0
)

// versionName is "Version 4.2", or "Version 3" for a version without a label.
func (v handbookPDF) versionName() string {
	if v.label != nil && *v.label != "" {
		return "Version " + *v.label
	}
	return "Version " + strconv.Itoa(v.number)
}

// renderHandbook draws the version.
func renderHandbook(v handbookPDF) []byte {
	pages := layoutHandbook(v, 0).Pages()
	return layoutHandbook(v, pages).Bytes(pdf.Info{Title: v.document + " - " + v.versionName(), Created: v.published})
}

type pdfWriter struct {
	d            *pdf.Doc
	v            handbookPDF
	y            float64
	page, total  int
	freshChapter bool
}

func layoutHandbook(v handbookPDF, total int) *pdf.Doc {
	w := &pdfWriter{d: pdf.New(), v: v, total: total}
	w.newPage()
	w.cover()
	for _, c := range v.chapters {
		w.chapter(c)
	}
	return w.d
}

func (w *pdfWriter) newPage() {
	w.d.Page()
	w.page++
	w.y = pdfTop
	w.d.Gray(0.45)
	w.d.Text(pdfMargin, pdf.PageHeight-36, footerSize, false, w.v.document+" · "+w.v.versionName())
	n := "Page " + strconv.Itoa(w.page)
	if w.total > 0 {
		n += " of " + strconv.Itoa(w.total)
	}
	w.d.TextRight(pdf.PageWidth-pdfMargin, pdf.PageHeight-36, footerSize, false, n)
	w.d.Rule(pdfMargin, pdf.PageHeight-48, pdf.PageWidth-pdfMargin, pdf.PageHeight-48, 0.4)
	w.d.Gray(0)
}

// need starts a new page unless h more points fit on this one.
func (w *pdfWriter) need(h float64) {
	if w.y+h > pdfBottom {
		w.newPage()
	}
}

func (w *pdfWriter) cover() {
	for _, line := range w.d.Wrap(w.v.document, 20, true, pdfWidth) {
		w.need(26)
		w.d.Text(pdfMargin, w.y+20, 20, true, line)
		w.y += 26
	}
	meta := w.v.versionName() + " · Effective " + w.v.effective.Format("2 Jan 2006") + " · Published " + w.v.published.Format("2 Jan 2006")
	if w.v.publisher != nil && *w.v.publisher != "" {
		meta += " by " + *w.v.publisher
	}
	w.d.Gray(0.35)
	for _, line := range w.d.Wrap(meta, 10, false, pdfWidth) {
		w.need(14)
		w.d.Text(pdfMargin, w.y+10, 10, false, line)
		w.y += 14
	}
	w.d.Gray(0)
	w.y += 4
	w.d.Rule(pdfMargin, w.y, pdf.PageWidth-pdfMargin, w.y, 0.8)
	w.y += 18
}

func (w *pdfWriter) chapter(c pdfChapter) {
	w.need(60) // a chapter's title is not left alone at the foot of a page
	for _, line := range w.d.Wrap(strconv.Itoa(c.ordinal)+". "+c.title, 15, true, pdfWidth) {
		w.need(20)
		w.d.Text(pdfMargin, w.y+15, 15, true, line)
		w.y += 20
	}
	if c.changed {
		mark := "Changed in this version"
		if c.note != nil && *c.note != "" {
			mark += ": " + *c.note
		}
		w.d.Gray(0.35)
		for _, line := range w.d.Wrap(mark, 9, true, pdfWidth) {
			w.need(12)
			w.d.Text(pdfMargin, w.y+9, 9, true, line)
			w.y += 12
		}
		w.d.Gray(0)
	}
	w.y += 6
	for _, b := range parseBody(c.body) {
		w.block(b)
	}
	w.y += 14
}

func (w *pdfWriter) block(b block) {
	switch b.kind {
	case blockHeading:
		w.y += 4
		w.need(textLead * 2)
		w.rich(parseInline(b.text), pdfMargin, pdfWidth, 12, 16, true, 0)
		w.y += 2
	case blockBullet:
		w.need(textLead)
		w.d.Text(pdfMargin+4, w.y+textSize, textSize, false, "•")
		w.rich(parseInline(b.text), pdfMargin+16, pdfWidth-16, textSize, textLead, false, 0)
		w.y += 2
	case blockNumbered:
		w.need(textLead)
		w.d.Text(pdfMargin+2, w.y+textSize, textSize, false, b.number+".")
		w.rich(parseInline(b.text), pdfMargin+22, pdfWidth-22, textSize, textLead, false, 0)
		w.y += 2
	case blockNote:
		w.rich(parseInline(b.text), pdfMargin+12, pdfWidth-16, textSize, textLead, false, 0.93)
		w.y += 6
	case blockTable:
		w.table(b.rows)
		w.y += 8
	default:
		w.rich(parseInline(b.text), pdfMargin, pdfWidth, textSize, textLead, false, 0)
		w.y += 6
	}
}

// word is a run of text drawn in one font.
type word struct {
	text string
	bold bool
	glue bool // follows the word before with no space ("**bold**," or a link's ".")
}

// lines lays spans out in lines no wider than width.
func (w *pdfWriter) lines(spans []span, size, width float64, allBold bool) [][]word {
	var words []word
	spaced := true // the text before ended in a space
	for _, s := range spans {
		if s.text == "" {
			continue
		}
		r := []rune(s.text)
		glue := !spaced && !unicode.IsSpace(r[0])
		for i, f := range strings.Fields(s.text) {
			words = append(words, word{text: f, bold: s.bold || allBold, glue: glue && i == 0})
		}
		spaced = unicode.IsSpace(r[len(r)-1])
		if s.link != "" && !strings.HasPrefix(s.link, "/") && s.link != s.text {
			words = append(words, word{text: "(" + s.link + ")", bold: allBold})
			spaced = false
		}
	}
	space := w.d.Width(" ", size, false)
	var out [][]word
	var line []word
	used := 0.0
	for _, wd := range words {
		ww := w.d.Width(wd.text, size, wd.bold)
		if ww > width {
			// A word wider than the line is broken between characters.
			if len(line) > 0 {
				out, line, used = append(out, line), nil, 0
			}
			parts := w.d.Wrap(wd.text, size, wd.bold, width)
			for i, p := range parts {
				if i == len(parts)-1 {
					line, used = []word{{text: p, bold: wd.bold}}, w.d.Width(p, size, wd.bold)
				} else {
					out = append(out, []word{{text: p, bold: wd.bold}})
				}
			}
			continue
		}
		next := ww
		if len(line) > 0 {
			next = used + ww
			if !wd.glue {
				next += space
			}
		}
		if next > width && len(line) > 0 {
			out, line, next = append(out, line), nil, ww
		}
		line, used = append(line, wd), next
	}
	if len(line) > 0 {
		out = append(out, line)
	}
	return out
}

// runs joins a line's neighbouring words in the same font, so each run is one piece of text in
// the file. The line was measured word by word with the regular space; Inter's bold space is a
// little narrower, so a bold run may end up to half a point per space short of its measure, which
// leaves a hair more room before the next run and never overflows the line.
func runs(line []word) []word {
	var out []word
	for i, wd := range line {
		if i == 0 {
			wd.glue = false
		}
		if n := len(out); n > 0 && out[n-1].bold == wd.bold {
			if !wd.glue {
				out[n-1].text += " "
			}
			out[n-1].text += wd.text
			continue
		}
		out = append(out, wd)
	}
	return out
}

// drawLine draws a laid-out line with its baseline at y.
func (w *pdfWriter) drawLine(line []word, x, y, size float64) {
	space := w.d.Width(" ", size, false)
	for i, r := range runs(line) {
		if i > 0 && !r.glue {
			x += space
		}
		w.d.Text(x, y, size, r.bold, r.text)
		x += w.d.Width(r.text, size, r.bold)
	}
}

// rich draws spans from the current position, a page at a time; shade > 0 paints a note's box.
func (w *pdfWriter) rich(spans []span, x, width, size, lead float64, bold bool, shade float64) {
	for _, line := range w.lines(spans, size, width, bold) {
		w.need(lead)
		if shade > 0 {
			w.d.Fill(x-12, w.y, width+16, lead, shade)
			w.d.Fill(x-12, w.y, 2.5, lead, 0.55)
		}
		w.drawLine(line, x, w.y+size, size)
		w.y += lead
	}
}

// table draws rows in equal columns, the first row bold on a shaded band.
func (w *pdfWriter) table(rows [][]string) {
	cols := 0
	for _, r := range rows {
		cols = max(cols, len(r))
	}
	if cols == 0 {
		return
	}
	colW := pdfWidth / float64(cols)
	for i, r := range rows {
		cells := make([][][]word, cols)
		height := 1
		for c := 0; c < cols; c++ {
			text := ""
			if c < len(r) {
				text = r[c]
			}
			cells[c] = w.lines(parseInline(text), tableSize, colW-8, i == 0)
			height = max(height, len(cells[c]))
		}
		// A row that fits on a page is kept whole; a taller one continues on the next page, a
		// page's worth of lines at a time, so none of it is drawn below the bottom margin.
		if rowH := float64(height)*tableLead + 6; rowH <= pdfBottom-pdfTop {
			w.need(rowH)
		}
		for done := 0; done < height; {
			w.need(tableLead + 6)
			take := min(int((pdfBottom-w.y-6)/tableLead+1e-6), height-done) // never 0: need() left room for a line
			partH := float64(take)*tableLead + 6
			if i == 0 {
				w.d.Fill(pdfMargin, w.y, pdfWidth, partH, 0.92)
			}
			for c, lines := range cells {
				for n := done; n < done+take && n < len(lines); n++ {
					w.drawLine(lines[n], pdfMargin+float64(c)*colW+4, w.y+3+float64(n-done)*tableLead+tableSize, tableSize)
				}
			}
			w.y += partH
			done += take
		}
		w.d.Rule(pdfMargin, w.y, pdf.PageWidth-pdfMargin, w.y, 0.4)
	}
}

// pdfFileName is a safe file name for the version: letters, digits and dashes only.
func pdfFileName(document string, v handbookPDF) string {
	var b strings.Builder
	dash := false
	for _, r := range document {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9':
			b.WriteRune(r)
			dash = false
		default:
			if !dash && b.Len() > 0 {
				b.WriteByte('-')
				dash = true
			}
		}
	}
	name := strings.Trim(b.String(), "-")
	if name == "" {
		name = "policy"
	}
	if len(name) > 80 {
		name = strings.Trim(name[:80], "-")
	}
	version := strconv.Itoa(v.number)
	if v.label != nil && *v.label != "" {
		version = *v.label
	}
	return name + "-v" + version + ".pdf"
}
