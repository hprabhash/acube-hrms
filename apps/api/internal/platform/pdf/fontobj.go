package pdf

import (
	"crypto/sha256"
	"fmt"
	"sort"
	"strings"
	"unicode/utf16"
)

// usedGlyphs is font i's drawn glyphs in order (none when the font drew nothing; the subset
// always keeps .notdef).
func (d *Doc) usedGlyphs(i int) []uint16 {
	gs := make([]uint16, 0, len(d.used[i])+1)
	for g := range d.used[i] {
		gs = append(gs, g)
	}
	sort.Slice(gs, func(a, b int) bool { return gs[a] < gs[b] })
	return gs
}

// subsetName is the font's name with the subset tag the PDF format asks for: six capitals, here
// worked out from the glyphs it holds, so the same document always gets the same name.
func (d *Doc) subsetName(i int) string {
	f := fontFor(i == 1)
	h := sha256.New()
	for _, g := range d.usedGlyphs(i) {
		h.Write([]byte{byte(g >> 8), byte(g)})
	}
	sum := h.Sum(nil)
	tag := make([]byte, 6)
	for k := range tag {
		tag[k] = 'A' + sum[k]%26
	}
	return string(tag) + "+" + f.name
}

// fontObjects writes font i's descendant CID font, its descriptor, the subset font file and the
// ToUnicode map, as objects first, first+1, first+2 and first+3.
func (d *Doc) fontObjects(i, first int, obj func(string)) {
	f := fontFor(i == 1)
	gs := d.usedGlyphs(i)
	scale := func(v int16) int { return int(float64(v) * 1000 / f.unitsPerEm) }
	var w strings.Builder
	for _, g := range gs {
		fmt.Fprintf(&w, " %d [%d]", g, int(f.width(g)+0.5))
	}
	obj(fmt.Sprintf("<< /Type /Font /Subtype /CIDFontType2 /BaseFont /%s /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor %d 0 R /DW %d /W [%s ] /CIDToGIDMap /Identity >>",
		d.subsetName(i), first+1, int(f.width(0)+0.5), w.String()))
	obj(fmt.Sprintf("<< /Type /FontDescriptor /FontName /%s /Flags 32 /FontBBox [%d %d %d %d] /ItalicAngle 0 /Ascent %d /Descent %d /CapHeight %d /StemV %d /FontFile2 %d 0 R >>",
		d.subsetName(i), scale(f.bbox[0]), scale(f.bbox[1]), scale(f.bbox[2]), scale(f.bbox[3]), scale(f.ascent), scale(f.descent), scale(f.capHeight),
		map[bool]int{false: 80, true: 140}[i == 1], first+2))
	used := map[uint16]bool{}
	for _, g := range gs {
		used[g] = true
	}
	file := f.subset(used)
	packed := deflate(file)
	obj(fmt.Sprintf("<< /Length %d /Length1 %d /Filter /FlateDecode >>\nstream\n%s\nendstream", len(packed), len(file), packed))
	cmap := toUnicode(f, gs)
	obj(fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(cmap), cmap))
}

// toUnicode is the CMap that turns the drawn glyphs back into text, for copying and searching.
func toUnicode(f *ttFont, gs []uint16) string {
	var b strings.Builder
	b.WriteString("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n")
	b.WriteString("/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n")
	b.WriteString("1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n")
	var pairs []string
	for _, g := range gs {
		r, ok := f.runeOf[g]
		if !ok {
			continue
		}
		var hex strings.Builder
		for _, u := range utf16.Encode([]rune{r}) {
			fmt.Fprintf(&hex, "%04X", u)
		}
		pairs = append(pairs, fmt.Sprintf("<%04X> <%s>", g, hex.String()))
	}
	for len(pairs) > 0 {
		n := min(len(pairs), 100)
		fmt.Fprintf(&b, "%d beginbfchar\n%s\nendbfchar\n", n, strings.Join(pairs[:n], "\n"))
		pairs = pairs[n:]
	}
	b.WriteString("endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n")
	return b.String()
}
