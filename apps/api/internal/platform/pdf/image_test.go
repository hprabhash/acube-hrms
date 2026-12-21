package pdf

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"strings"
	"testing"
)

func sample(t *testing.T, kind string, w, h int) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for x := 0; x < w; x++ {
		img.Set(x, 0, color.NRGBA{R: 200, A: 255})
		img.Set(x, 1, color.NRGBA{A: 0}) // transparent: drawn on white
	}
	var b bytes.Buffer
	var err error
	if kind == "png" {
		err = png.Encode(&b, img)
	} else {
		err = jpeg.Encode(&b, img, nil)
	}
	if err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

// Z-27e (D-14 (4)): the company logo and the signatory's signature are drawn on letters.
func TestImagesAreEmbedded(t *testing.T) {
	logo, err := DecodeImage(sample(t, "png", 40, 20))
	if err != nil {
		t.Fatal(err)
	}
	sig, err := DecodeImage(sample(t, "jpeg", 30, 10))
	if err != nil {
		t.Fatal(err)
	}
	if logo.Width != 40 || logo.Height != 20 || sig.Width != 30 || sig.Height != 10 {
		t.Fatalf("sizes: %dx%d %dx%d", logo.Width, logo.Height, sig.Width, sig.Height)
	}
	d := New()
	d.Page()
	d.Image(64, 40, 80, 40, logo)
	d.Page()
	d.Image(64, 700, 90, 30, sig)
	d.Image(300, 700, 90, 30, sig) // drawn twice, stored once
	out := string(d.Bytes(Info{Title: "x"}))
	for _, want := range []string{"/Subtype /Image /Width 40 /Height 20 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode",
		"/Subtype /Image /Width 30 /Height 10", "/Filter /DCTDecode", "80 0 0 40 64 761.89 cm /Im1 Do", "/XObject << /Im1"} {
		if !strings.Contains(out, want) {
			t.Errorf("missing %q", want)
		}
	}
	if n := strings.Count(out, "/Subtype /Image"); n != 2 {
		t.Errorf("%d image objects, want 2", n)
	}
	if !strings.HasSuffix(out, "%%EOF\n") {
		t.Error("no trailer")
	}
}

func TestImagesAreRefused(t *testing.T) {
	if _, err := DecodeImage([]byte("GIF89a....")); err == nil {
		t.Error("a GIF was accepted")
	}
	if _, err := DecodeImage(sample(t, "png", MaxImageSide+1, 1)); err == nil {
		t.Error("an oversized image was accepted")
	}
}

// Fit scales an image into a box, keeping its proportions.
func TestFit(t *testing.T) {
	img := &Image{Width: 400, Height: 100}
	if w, h := img.Fit(120, 60); w != 120 || h != 30 {
		t.Errorf("wide: %v x %v", w, h)
	}
	img = &Image{Width: 100, Height: 400}
	if w, h := img.Fit(120, 60); w != 15 || h != 60 {
		t.Errorf("tall: %v x %v", w, h)
	}
}
