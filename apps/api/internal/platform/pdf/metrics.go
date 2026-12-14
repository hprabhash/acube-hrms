package pdf

// Glyph widths in thousandths of the font size, from the Adobe AFM files of the standard
// Helvetica and Helvetica-Bold fonts, by WinAnsi code. Codes left at zero are measured as 556
// (a digit's width), close enough for the accented letters they stand for; only alignment uses
// these widths, never the text itself.
var regular, boldW [256]int

func init() {
	// ' ' (32) to '~' (126).
	r := []int{
		278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, // space to /
		556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, // 0 to ?
		1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, // @ to O
		667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, // P to _
		333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, // ` to o
		556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, // p to ~
	}
	b := []int{
		278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
		556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
		975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
		667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
		333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
		611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
	}
	copy(regular[32:], r)
	copy(boldW[32:], b)
	// WinAnsi extras used in text: bullet, en and em dashes, ellipsis, curly quotes, no-break space.
	for code, w := range map[byte][2]int{
		0x95: {350, 350}, 0x96: {556, 556}, 0x97: {1000, 1000}, 0x85: {1000, 1000},
		0x91: {222, 278}, 0x92: {222, 278}, 0x93: {333, 500}, 0x94: {333, 500}, 0xA0: {278, 278},
	} {
		regular[code], boldW[code] = w[0], w[1]
	}
}
