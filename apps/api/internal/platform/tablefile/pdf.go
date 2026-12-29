package tablefile

import (
	"regexp"
	"strconv"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
)

// Package tablefile writes a table (a header row and rows of text) as one file: CSV, an Excel
// workbook or an A4 PDF. The Reports page's exports (Z-40d1) and the payroll tables' (UX-D-031)
// use it.
//
// Z-40d1 (owner decision D-24 (7)): a report's table as an A4 PDF, drawn with the platform's PDF writer
// (embedded Inter, UX-D-011: a character Inter has no glyph for prints as "?"). Every page carries the
// title, the period and the header row; cells wrap rather than being cut; numbers align right; pages
// are numbered "Page n of m".

const (
	pdfMargin   = 36.0
	pdfSize     = 8.0
	pdfLine     = 10.0
	pdfPad      = 3.0
	pdfMinCol   = 36.0
	pdfMaxCol   = 220.0
	pdfTitle    = 13.0
	pdfTableTop = pdfMargin + 34
	pdfBottom   = pdf.PageHeight - pdfMargin - 14
)

var plainNumber = regexp.MustCompile(`^-?[0-9]+(\.[0-9]+)?$`)

// pdfRow is a row's cells broken into lines, and its height.
type pdfRow struct {
	lines  [][]string
	height float64
}

func PDF(title, period string, header []string, rows [][]string, created time.Time) []byte {
	d := pdf.New()
	width := pdf.PageWidth - 2*pdfMargin
	// Column widths: each column's widest text, kept between a floor and a cap, then scaled to fit.
	cols := make([]float64, len(header))
	for i, h := range header {
		cols[i] = d.Width(h, pdfSize, true) + 2*pdfPad
	}
	for _, r := range rows {
		for i := 0; i < len(r) && i < len(cols); i++ {
			if w := d.Width(r[i], pdfSize, false) + 2*pdfPad; w > cols[i] {
				cols[i] = w
			}
		}
	}
	total := 0.0
	for i := range cols {
		cols[i] = min(max(cols[i], pdfMinCol), pdfMaxCol)
		total += cols[i]
	}
	for i := range cols {
		cols[i] = cols[i] * width / total
	}
	layout := func(cells []string, bold bool) pdfRow {
		r := pdfRow{lines: make([][]string, len(cols))}
		n := 1
		for i := range cols {
			s := ""
			if i < len(cells) {
				s = cells[i]
			}
			r.lines[i] = d.Wrap(s, pdfSize, bold, cols[i]-2*pdfPad)
			n = max(n, len(r.lines[i]))
		}
		r.height = float64(n)*pdfLine + 2*pdfPad
		return r
	}
	head := layout(header, true)
	body := make([]pdfRow, len(rows))
	for i, r := range rows {
		body[i] = layout(r, false)
	}
	// Pages: the rows that fit under the header on each; at least one page.
	var pages [][]int
	y, cur := pdfTableTop+head.height, []int{}
	for i, r := range body {
		if len(cur) > 0 && y+r.height > pdfBottom {
			pages, cur, y = append(pages, cur), []int{}, pdfTableTop+head.height
		}
		cur = append(cur, i)
		y += r.height
	}
	pages = append(pages, cur)

	draw := func(r pdfRow, top float64, bold bool, cells []string) {
		x := pdfMargin
		for i, w := range cols {
			right := !bold && i < len(cells) && plainNumber.MatchString(cells[i])
			for j, line := range r.lines[i] {
				base := top + pdfPad + float64(j+1)*pdfLine - 2
				if right {
					d.TextRight(x+w-pdfPad, base, pdfSize, bold, line)
				} else {
					d.Text(x+pdfPad, base, pdfSize, bold, line)
				}
			}
			x += w
		}
	}
	for p, idx := range pages {
		d.Page()
		d.Text(pdfMargin, pdfMargin+pdfTitle, pdfTitle, true, title)
		d.Text(pdfMargin, pdfMargin+pdfTitle+12, pdfSize, false, period)
		d.Fill(pdfMargin, pdfTableTop, width, head.height, 0.92)
		draw(head, pdfTableTop, true, header)
		y := pdfTableTop + head.height
		d.Rule(pdfMargin, y, pdfMargin+width, y, 0.6)
		if len(idx) == 0 {
			d.Text(pdfMargin+pdfPad, y+pdfPad+pdfLine, pdfSize, false, "No rows in this period.")
		}
		for _, i := range idx {
			draw(body[i], y, false, rows[i])
			y += body[i].height
			d.Rule(pdfMargin, y, pdfMargin+width, y, 0.2)
		}
		d.Text(pdfMargin, pdf.PageHeight-pdfMargin, 7, false, "Made "+created.Format("2 Jan 2006 15:04 MST"))
		d.TextRight(pdf.PageWidth-pdfMargin, pdf.PageHeight-pdfMargin, 7, false,
			"Page "+strconv.Itoa(p+1)+" of "+strconv.Itoa(len(pages)))
	}
	return d.Bytes(pdf.Info{Title: title, Created: created})
}
