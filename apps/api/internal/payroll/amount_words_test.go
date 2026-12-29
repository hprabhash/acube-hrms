package payroll

import "testing"

// UX-D-005, UX-D-010 (Payslips.dc.html L1318-1321, words() L2575): the net pay in Indian-English
// words, in the Indian numbering system (thousand, lakh, crore), rupees and paise, sentence case
// with the first number word capitalised as the design writes it.
func TestAmountInWords(t *testing.T) {
	for in, want := range map[string]string{
		"0.00":          "Rupees Zero only",
		"1":             "Rupees One only",
		"7.00":          "Rupees Seven only",
		"19.00":         "Rupees Nineteen only",
		"20.00":         "Rupees Twenty only",
		"21.00":         "Rupees Twenty-one only",
		"100.00":        "Rupees One hundred only",
		"101.00":        "Rupees One hundred one only",
		"999.00":        "Rupees Nine hundred ninety-nine only",
		"1000.00":       "Rupees One thousand only",
		"84800.00":      "Rupees Eighty-four thousand eight hundred only",
		"95133.00":      "Rupees Ninety-five thousand one hundred thirty-three only",
		"100000.00":     "Rupees One lakh only",
		"120000.00":     "Rupees One lakh twenty thousand only",
		"123456.50":     "Rupees One lakh twenty-three thousand four hundred fifty-six and fifty paise only",
		"1000000.00":    "Rupees Ten lakh only",
		"10000000.00":   "Rupees One crore only",
		"12345678.05":   "Rupees One crore twenty-three lakh forty-five thousand six hundred seventy-eight and five paise only",
		"1234567890.00": "Rupees One hundred twenty-three crore forty-five lakh sixty-seven thousand eight hundred ninety only",
		"0.99":          "Rupees Zero and ninety-nine paise only",
		"0.5":           "Rupees Zero and fifty paise only",
		"-2500.00":      "Minus rupees Two thousand five hundred only",
	} {
		if got := amountInWords(in); got != want {
			t.Errorf("%s: %q, want %q", in, got, want)
		}
	}
}

// A value the contract never sends (not a decimal amount) gives no words rather than wrong ones.
func TestAmountInWordsRefusesNonAmounts(t *testing.T) {
	for _, in := range []string{"", "abc", "1.2.3", "1e5", "12,000.00", "1.234"} {
		if got := amountInWords(in); got != "" {
			t.Errorf("%q: %q, want no words", in, got)
		}
	}
}

// UX-D-003, UX-D-005: identifiers print masked to their last four digits, in the design's form
// (UAN "•••• •••• 7781", account "••••4417"); anything else prints nothing.
func TestMaskedIdentifiers(t *testing.T) {
	if got := maskedUAN("7781"); got == nil || *got != "•••• •••• 7781" {
		t.Errorf("UAN: %v", got)
	}
	if got := maskedAccount("4417"); got == nil || *got != "••••4417" {
		t.Errorf("account: %v", got)
	}
	for _, bad := range []string{"", "123", "12345", "abcd", "100100100777"} {
		if maskedUAN(bad) != nil || maskedAccount(bad) != nil {
			t.Errorf("%q should not print", bad)
		}
	}
}
