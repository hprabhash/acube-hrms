package payroll

// The payslip's net pay in words and its masked identifiers (UX-D-003, UX-D-005, UX-D-010;
// Payslips.dc.html L1307-1321). Pure functions: the page and the PDF print what these return.

import (
	"regexp"
	"strings"
)

var (
	amountShape = regexp.MustCompile(`^-?[0-9]+(\.[0-9]{1,2})?$`)
	last4Shape  = regexp.MustCompile(`^[0-9]{4}$`)
	ones        = [...]string{"zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
		"eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"}
	tens = [...]string{"", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"}
)

// amountInWords writes a decimal amount ("123456.50") in Indian-English words in the Indian
// numbering system: "Rupees One lakh twenty-three thousand four hundred fifty-six and fifty paise
// only". A negative amount starts "Minus rupees". Anything that is not a decimal amount with at most
// two places gives "", so a malformed value never prints wrong words.
func amountInWords(v string) string {
	if !amountShape.MatchString(v) {
		return ""
	}
	minus := strings.HasPrefix(v, "-")
	v = strings.TrimPrefix(v, "-")
	whole, frac, _ := strings.Cut(v, ".")
	whole = strings.TrimLeft(whole, "0")
	if len(whole) > 15 {
		return ""
	}
	var rupees uint64
	for _, c := range whole {
		rupees = rupees*10 + uint64(c-'0')
	}
	paise := 0
	if frac != "" {
		frac = (frac + "0")[:2]
		paise = int(frac[0]-'0')*10 + int(frac[1]-'0')
	}
	words := indianWords(rupees)
	words = strings.ToUpper(words[:1]) + words[1:]
	if paise > 0 {
		words += " and " + belowHundred(paise) + " paise"
	}
	if minus && (rupees > 0 || paise > 0) {
		return "Minus rupees " + words + " only"
	}
	return "Rupees " + words + " only"
}

// indianWords is n in lower-case words with crore, lakh, thousand and hundred.
func indianWords(n uint64) string {
	if n == 0 {
		return "zero"
	}
	var parts []string
	if c := n / 10000000; c > 0 {
		parts = append(parts, indianWords(c)+" crore")
		n %= 10000000
	}
	if l := n / 100000; l > 0 {
		parts = append(parts, belowHundred(int(l))+" lakh")
		n %= 100000
	}
	if th := n / 1000; th > 0 {
		parts = append(parts, belowHundred(int(th))+" thousand")
		n %= 1000
	}
	if h := n / 100; h > 0 {
		parts = append(parts, ones[h]+" hundred")
		n %= 100
	}
	if n > 0 {
		parts = append(parts, belowHundred(int(n)))
	}
	return strings.Join(parts, " ")
}

func belowHundred(n int) string {
	if n < 20 {
		return ones[n]
	}
	if n%10 == 0 {
		return tens[n/10]
	}
	return tens[n/10] + "-" + ones[n%10]
}

// maskedUAN prints a UAN from its last four digits as the design shows it ("•••• •••• 7781"); nil
// for anything that is not four digits.
func maskedUAN(last4 string) *string {
	if !last4Shape.MatchString(last4) {
		return nil
	}
	s := "•••• •••• " + last4
	return &s
}

// maskedAccount prints a bank account from its last four digits ("••••4417"); nil otherwise.
func maskedAccount(last4 string) *string {
	if !last4Shape.MatchString(last4) {
		return nil
	}
	s := "••••" + last4
	return &s
}
