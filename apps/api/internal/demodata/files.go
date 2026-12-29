package demodata

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
)

func jsonNumber(s string) json.Number { return json.Number(s) }

// samplePDF is a one-page fictional document that says so.
func (r *run) samplePDF(title string) []byte {
	d := pdf.New()
	d.Page()
	d.Text(56, 80, 18, true, title)
	d.Text(56, 110, 11, false, "Sample document of a demo company. Fictional; not a real record.")
	return d.Bytes(pdf.Info{Title: title, Created: time.Date(r.today.Year(), r.today.Month(), r.today.Day(), 9, 0, 0, 0, time.UTC)})
}

// samplePNG is a flat block, or a wavy line for a signature.
func samplePNG(w, h int, line bool) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for x := range w {
		for y := range h {
			c := color.RGBA{R: 0x2b, G: 0x6c, B: 0xb0, A: 0xff}
			if line {
				c = color.RGBA{R: 0xff, G: 0xff, B: 0xff, A: 0xff}
				if d := y - h/2 - (x%24-12)*(x%24-12)/12 + 6; d >= -1 && d <= 1 {
					c = color.RGBA{R: 0x1a, G: 0x1a, B: 0x40, A: 0xff}
				}
			}
			img.Set(x, y, c)
		}
	}
	var b bytes.Buffer
	_ = png.Encode(&b, img) // writes to memory
	return b.Bytes()
}
