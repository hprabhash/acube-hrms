package pdf

// UX-D-011 (owner decisions D-79 and D-83, 2026-12-28): the PDFs are drawn in Inter, the design's
// typeface, embedded as a TrueType subset, so the rupee sign and every Latin character print as
// they read on screen. Inter (SIL Open Font License 1.1, fonts/OFL.txt) is the official 4.1 release
// (github.com/rsms/inter), its static Regular and Bold TrueType files. Indian scripts are not in
// Inter: a character the font has no glyph for prints as "?", as before.
//
// Only the standard library is used (IMP-100). The font file is read once; each document embeds
// the glyphs it drew (and the parts of composite glyphs), with the font's own glyph numbers kept, so
// the text needs no re-mapping (CIDToGIDMap /Identity).

import (
	"bytes"
	"compress/zlib"
	_ "embed"
	"encoding/binary"
	"fmt"
	"sort"
	"sync"
)

//go:embed fonts/Inter-Regular.ttf
var interRegular []byte

//go:embed fonts/Inter-Bold.ttf
var interBold []byte

// ttFont is what the documents need of a TrueType font.
type ttFont struct {
	name       string            // PostScript-style name, without a subset tag
	unitsPerEm float64           // design units per em
	glyphOf    map[rune]uint16   // Unicode to glyph
	runeOf     map[uint16]rune   // glyph to Unicode, the lowest code point for a glyph
	advance    []uint16          // advance width of each glyph, in design units
	tables     map[string][]byte // the tables copied into a subset
	glyf       []byte
	loca       []uint32 // glyph offsets into glyf, numGlyphs+1 entries
	bbox       [4]int16
	ascent     int16
	descent    int16
	capHeight  int16
	missing    uint16 // the glyph drawn for a character the font does not have: "?"
}

var (
	fontsOnce sync.Once
	fonts     [2]*ttFont // regular, bold
)

// fontFor is the parsed font: regular or bold. The embedded files are known good, so a parse
// failure is a build mistake and panics.
func fontFor(bold bool) *ttFont {
	fontsOnce.Do(func() {
		var err error
		if fonts[0], err = parseTTF(interRegular, "Inter-Regular"); err != nil {
			panic("pdf: Inter-Regular: " + err.Error())
		}
		if fonts[1], err = parseTTF(interBold, "Inter-Bold"); err != nil {
			panic("pdf: Inter-Bold: " + err.Error())
		}
	})
	if bold {
		return fonts[1]
	}
	return fonts[0]
}

func parseTTF(b []byte, name string) (*ttFont, error) {
	if len(b) < 12 {
		return nil, fmt.Errorf("too short")
	}
	be := binary.BigEndian
	n := int(be.Uint16(b[4:]))
	raw := map[string][]byte{}
	for i := 0; i < n; i++ {
		r := b[12+16*i:]
		off, ln := be.Uint32(r[8:]), be.Uint32(r[12:])
		if int(off)+int(ln) > len(b) {
			return nil, fmt.Errorf("table %q out of range", r[:4])
		}
		raw[string(r[:4])] = b[off : off+ln]
	}
	for _, t := range []string{"head", "hhea", "maxp", "hmtx", "loca", "glyf", "cmap"} {
		if raw[t] == nil {
			return nil, fmt.Errorf("no %s table", t)
		}
	}
	f := &ttFont{name: name, tables: map[string][]byte{}, glyf: raw["glyf"]}
	head := raw["head"]
	f.unitsPerEm = float64(be.Uint16(head[18:]))
	for i := range f.bbox {
		f.bbox[i] = int16(be.Uint16(head[36+2*i:]))
	}
	longLoca := be.Uint16(head[50:]) == 1
	glyphs := int(be.Uint16(raw["maxp"][4:]))
	hhea := raw["hhea"]
	f.ascent, f.descent = int16(be.Uint16(hhea[4:])), int16(be.Uint16(hhea[6:]))
	f.capHeight = f.ascent
	if os2 := raw["OS/2"]; len(os2) >= 90 && be.Uint16(os2) >= 2 {
		f.capHeight = int16(be.Uint16(os2[88:]))
	}
	metrics := int(be.Uint16(hhea[34:]))
	hmtx := raw["hmtx"]
	f.advance = make([]uint16, glyphs)
	for g := 0; g < glyphs; g++ {
		if g < metrics {
			f.advance[g] = be.Uint16(hmtx[4*g:])
		} else {
			f.advance[g] = f.advance[metrics-1]
		}
	}
	loca := raw["loca"]
	f.loca = make([]uint32, glyphs+1)
	for g := 0; g <= glyphs; g++ {
		if longLoca {
			f.loca[g] = be.Uint32(loca[4*g:])
		} else {
			f.loca[g] = uint32(be.Uint16(loca[2*g:])) * 2
		}
	}
	if err := f.readCmap(raw["cmap"]); err != nil {
		return nil, err
	}
	f.missing = f.glyphOf['?']
	for _, t := range []string{"head", "hhea", "maxp", "hmtx", "cmap", "cvt ", "fpgm", "prep"} {
		if raw[t] != nil {
			f.tables[t] = raw[t]
		}
	}
	// A version 3 post table (no glyph names; 32 bytes) with the font's own italic angle and
	// underline metrics: some printer drivers and font converters want a post table.
	if p := raw["post"]; len(p) >= 32 {
		post := append([]byte(nil), p[:32]...)
		binary.BigEndian.PutUint32(post, 0x00030000)
		f.tables["post"] = post
	}
	return f, nil
}

// readCmap reads the Unicode subtable: format 12 (full repertoire) when there is one, else format 4.
func (f *ttFont) readCmap(c []byte) error {
	be := binary.BigEndian
	f.glyphOf, f.runeOf = map[rune]uint16{}, map[uint16]rune{}
	add := func(r rune, g uint16) {
		if g == 0 {
			return
		}
		f.glyphOf[r] = g
		if old, ok := f.runeOf[g]; !ok || r < old {
			f.runeOf[g] = r
		}
	}
	var fmt4, fmt12 []byte
	for i := 0; i < int(be.Uint16(c[2:])); i++ {
		rec := c[4+8*i:]
		platform, encoding, off := be.Uint16(rec), be.Uint16(rec[2:]), be.Uint32(rec[4:])
		sub := c[off:]
		unicode := platform == 0 || (platform == 3 && (encoding == 1 || encoding == 10))
		if !unicode {
			continue
		}
		switch be.Uint16(sub) {
		case 4:
			fmt4 = sub
		case 12:
			fmt12 = sub
		}
	}
	switch {
	case fmt12 != nil:
		groups := int(be.Uint32(fmt12[12:]))
		for i := 0; i < groups; i++ {
			g := fmt12[16+12*i:]
			start, end, gid := be.Uint32(g), be.Uint32(g[4:]), be.Uint32(g[8:])
			for r := start; r <= end && r <= 0x10FFFF; r++ {
				add(rune(r), uint16(gid+r-start))
			}
		}
	case fmt4 != nil:
		segs := int(be.Uint16(fmt4[6:])) / 2
		ends, starts := fmt4[14:], fmt4[16+2*segs:]
		deltas, ranges := fmt4[16+4*segs:], fmt4[16+6*segs:]
		for s := 0; s < segs; s++ {
			end, start := be.Uint16(ends[2*s:]), be.Uint16(starts[2*s:])
			delta, ro := be.Uint16(deltas[2*s:]), be.Uint16(ranges[2*s:])
			for r := uint32(start); r <= uint32(end) && r != 0xFFFF; r++ {
				var g uint16
				if ro == 0 {
					g = uint16(r) + delta
				} else {
					at := 16 + 6*segs + 2*s + int(ro) + 2*int(r-uint32(start))
					if at+2 > len(fmt4) {
						continue
					}
					if g = be.Uint16(fmt4[at:]); g != 0 {
						g += delta
					}
				}
				add(rune(r), g)
			}
		}
	default:
		return fmt.Errorf("no Unicode cmap")
	}
	return nil
}

// glyph is the glyph drawn for r: the font's own, else "?".
func (f *ttFont) glyph(r rune) uint16 {
	if g, ok := f.glyphOf[r]; ok {
		return g
	}
	return f.missing
}

// width is a glyph's advance in thousandths of the font size.
func (f *ttFont) width(g uint16) float64 {
	return float64(f.advance[g]) * 1000 / f.unitsPerEm
}

func (f *ttFont) glyphData(g uint16) []byte {
	return f.glyf[f.loca[g]:f.loca[g+1]]
}

// closure adds to used the glyphs that the composite glyphs in it are made of.
func (f *ttFont) closure(used map[uint16]bool) {
	be := binary.BigEndian
	todo := make([]uint16, 0, len(used))
	for g := range used {
		todo = append(todo, g)
	}
	for len(todo) > 0 {
		g := todo[len(todo)-1]
		todo = todo[:len(todo)-1]
		d := f.glyphData(g)
		if len(d) < 10 || int16(be.Uint16(d)) >= 0 {
			continue
		}
		for p := 10; p+4 <= len(d); {
			flags, part := be.Uint16(d[p:]), be.Uint16(d[p+2:])
			if !used[part] {
				used[part] = true
				todo = append(todo, part)
			}
			p += 4
			if flags&0x1 != 0 {
				p += 4
			} else {
				p += 2
			}
			switch {
			case flags&0x8 != 0:
				p += 2
			case flags&0x40 != 0:
				p += 4
			case flags&0x80 != 0:
				p += 8
			}
			if flags&0x20 == 0 {
				break
			}
		}
	}
}

// subset is a TrueType file with only the used glyphs' outlines (the others empty), every glyph
// keeping its number, and long glyph offsets.
func (f *ttFont) subset(used map[uint16]bool) []byte {
	be := binary.BigEndian
	all := map[uint16]bool{0: true}
	for g := range used {
		all[g] = true
	}
	f.closure(all)
	glyphs := len(f.advance)
	var glyf bytes.Buffer
	loca := make([]byte, 4*(glyphs+1))
	for g := 0; g < glyphs; g++ {
		be.PutUint32(loca[4*g:], uint32(glyf.Len()))
		if all[uint16(g)] {
			glyf.Write(f.glyphData(uint16(g)))
			for glyf.Len()%4 != 0 {
				glyf.WriteByte(0)
			}
		}
	}
	be.PutUint32(loca[4*glyphs:], uint32(glyf.Len()))
	head := append([]byte(nil), f.tables["head"]...)
	be.PutUint32(head[8:], 0)  // checkSumAdjustment
	be.PutUint16(head[50:], 1) // indexToLocFormat: long
	tables := map[string][]byte{"glyf": glyf.Bytes(), "loca": loca, "head": head}
	for t, b := range f.tables {
		if tables[t] == nil {
			tables[t] = b
		}
	}
	return sfnt(tables)
}

// sfnt writes the tables as a TrueType file, sorted by tag, each with its checksum.
func sfnt(tables map[string][]byte) []byte {
	be := binary.BigEndian
	tags := make([]string, 0, len(tables))
	for t := range tables {
		tags = append(tags, t)
	}
	sort.Strings(tags)
	n := len(tags)
	pow := 1
	for pow*2 <= n {
		pow *= 2
	}
	var out bytes.Buffer
	hdr := make([]byte, 12+16*n)
	be.PutUint32(hdr, 0x00010000)
	be.PutUint16(hdr[4:], uint16(n))
	be.PutUint16(hdr[6:], uint16(pow*16))
	be.PutUint16(hdr[8:], uint16(log2(pow)))
	be.PutUint16(hdr[10:], uint16(n*16-pow*16))
	off := len(hdr)
	var body bytes.Buffer
	for i, t := range tags {
		b := tables[t]
		r := hdr[12+16*i:]
		copy(r, t)
		be.PutUint32(r[4:], checksum(b))
		be.PutUint32(r[8:], uint32(off+body.Len()))
		be.PutUint32(r[12:], uint32(len(b)))
		body.Write(b)
		for body.Len()%4 != 0 {
			body.WriteByte(0)
		}
	}
	out.Write(hdr)
	out.Write(body.Bytes())
	file := out.Bytes()
	// head's checkSumAdjustment: 0xB1B0AFBA less the whole file's checksum (taken with it at 0, as
	// head's own table checksum above was).
	if at, ok := headAt(hdr, n); ok {
		binary.BigEndian.PutUint32(file[at+8:], 0xB1B0AFBA-checksum(file))
	}
	return file
}

func log2(n int) int {
	l := 0
	for n > 1 {
		n /= 2
		l++
	}
	return l
}

func checksum(b []byte) uint32 {
	var sum uint32
	for i := 0; i < len(b); i += 4 {
		var w [4]byte
		copy(w[:], b[i:])
		sum += binary.BigEndian.Uint32(w[:])
	}
	return sum
}

// deflate compresses a stream for /FlateDecode; the same input always gives the same bytes.
func deflate(b []byte) []byte {
	var out bytes.Buffer
	w, _ := zlib.NewWriterLevel(&out, zlib.BestCompression)
	_, _ = w.Write(b)
	_ = w.Close()
	return out.Bytes()
}

// headAt is where the head table starts in a file whose table directory is hdr.
func headAt(hdr []byte, n int) (int, bool) {
	for i := range n {
		r := hdr[12+16*i:]
		if string(r[:4]) == "head" {
			return int(binary.BigEndian.Uint32(r[8:])), true
		}
	}
	return 0, false
}
