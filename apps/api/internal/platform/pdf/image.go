package pdf

import (
	"bytes"
	"compress/zlib"
	"errors"
	"fmt"
	"image"
	"image/color"
	_ "image/jpeg" // registers the JPEG decoder for DecodeConfig and Decode
	_ "image/png"  // registers the PNG decoder
)

// MaxImageSide is the largest width or height accepted, in pixels: a logo or a signature needs far
// less, and the limit keeps a small compressed file from expanding into a large bitmap.
const MaxImageSide = 3000

// Image is a picture to draw (Z-27e: the company logo and the signatory's signature). A JPEG is
// embedded as it is; a PNG is flattened onto white (PDF 1.4 without soft masks) and compressed.
type Image struct {
	Width, Height int
	colorSpace    string
	filter        string
	data          []byte
	n             int // its number in the document, from 1; 0 until drawn
}

// DecodeImage reads a PNG or a JPEG.
func DecodeImage(b []byte) (*Image, error) {
	cfg, format, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil {
		return nil, fmt.Errorf("pdf: not a PNG or JPEG image: %w", err)
	}
	if cfg.Width < 1 || cfg.Height < 1 || cfg.Width > MaxImageSide || cfg.Height > MaxImageSide {
		return nil, fmt.Errorf("pdf: an image of %d x %d pixels; at most %d on each side", cfg.Width, cfg.Height, MaxImageSide)
	}
	switch format {
	case "jpeg":
		switch cfg.ColorModel {
		case color.GrayModel:
			return &Image{Width: cfg.Width, Height: cfg.Height, colorSpace: "/DeviceGray", filter: "/DCTDecode", data: b}, nil
		case color.YCbCrModel:
			return &Image{Width: cfg.Width, Height: cfg.Height, colorSpace: "/DeviceRGB", filter: "/DCTDecode", data: b}, nil
		}
		return nil, errors.New("pdf: a CMYK JPEG; save it as RGB")
	case "png":
		img, _, err := image.Decode(bytes.NewReader(b))
		if err != nil {
			return nil, fmt.Errorf("pdf: a damaged PNG: %w", err)
		}
		r := img.Bounds()
		raw := make([]byte, 0, r.Dx()*r.Dy()*3)
		for y := r.Min.Y; y < r.Max.Y; y++ {
			for x := r.Min.X; x < r.Max.X; x++ {
				c := color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA)
				a := uint32(c.A)
				// On white: c·a + 255·(1−a).
				raw = append(raw, byte((uint32(c.R)*a+255*(255-a))/255), byte((uint32(c.G)*a+255*(255-a))/255), byte((uint32(c.B)*a+255*(255-a))/255))
			}
		}
		var z bytes.Buffer
		w := zlib.NewWriter(&z)
		if _, err := w.Write(raw); err != nil {
			return nil, err
		}
		if err := w.Close(); err != nil {
			return nil, err
		}
		return &Image{Width: r.Dx(), Height: r.Dy(), colorSpace: "/DeviceRGB", filter: "/FlateDecode", data: z.Bytes()}, nil
	}
	return nil, fmt.Errorf("pdf: a %s image; use PNG or JPEG", format)
}

// Fit is the largest size within w x h points with the image's proportions.
func (img *Image) Fit(w, h float64) (float64, float64) {
	if float64(img.Width)*h > float64(img.Height)*w {
		return w, w * float64(img.Height) / float64(img.Width)
	}
	return h * float64(img.Width) / float64(img.Height), h
}

// Image draws img with its top-left corner at x, y, scaled to w x h points. An image drawn more
// than once is stored once.
func (d *Doc) Image(x, y, w, h float64, img *Image) {
	if img.n == 0 || img.n > len(d.images) || d.images[img.n-1] != img {
		d.images = append(d.images, img)
		img.n = len(d.images)
	}
	fmt.Fprintf(d.cur(), "q %s 0 0 %s %s %s cm /Im%d Do Q\n", num(w), num(h), num(x), num(PageHeight-y-h), img.n)
}
