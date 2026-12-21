package filings

import (
	"strings"
	"testing"
)

// Z-27d (owner decision D-14 (5)): the exit date goes into the ESI file as ESIC's monthly contribution
// template takes it (PAYROLL_STATUTORY_SOURCES section 12; ESIC's user manual, S): the last working
// day and a reason code only on a row of zero days and wages. A leaver paid in their last month has an
// ordinary row that month, and the next month's file carries their zero row with the code and the LWD.
// The code follows the separation: 3 retired, 5 expired, 2 left service otherwise.
func TestTheESIFileReportsTheExit(t *testing.T) {
	nov := november() // Chitra left on 20 November, paid for 20 days
	f, err := ESIUpload(day("2026-11-01"), append(nov, Member{Code: "E008", Name: "Hari Pillai", ESIIP: "3100000008", NoSalary: true,
		Exited: ptr(day("2026-11-03")), ExitReason: ESIExitReason("retirement")}))
	if err != nil {
		t.Fatal(err)
	}
	s := string(f.Content)
	for _, want := range []string{"3100000008,Hari Pillai,0,0.00,3,03/11/2026\r\n"} {
		if !strings.Contains(s, want) {
			t.Errorf("November lacks %q:\n%s", want, s)
		}
	}
	reg, _ := ESIRegister(day("2026-11-01"), issuer(), nov)
	if r := string(reg.Content); !strings.Contains(r, "Not set,Chitra Menon,E003,20,20000.00,150.00,650.00,0,\r\n") {
		t.Errorf("Chitra was paid in November: an ordinary row, without her LWD:\n%s", r)
	}

	// December: Chitra's exit, carried from November.
	dec, err := ESIUpload(day("2026-12-01"), []Member{{Code: "E003", Name: "Chitra Menon", ESIIP: "3100000003", ExitRow: true,
		Exited: ptr(day("2026-11-20")), ExitReason: ESIExitReason("resignation")}})
	if err != nil {
		t.Fatal(err)
	}
	if s := string(dec.Content); !strings.Contains(s, "3100000003,Chitra Menon,0,0.00,2,20/11/2026\r\n") || len(dec.Warnings) != 0 || dec.Rows != 1 {
		t.Errorf("December: %v\n%s", dec.Warnings, s)
	}
}

func TestESIExitReason(t *testing.T) {
	for sep, want := range map[string]string{"resignation": "2", "termination": "2", "end_of_contract": "2", "absconding": "2", "medical": "2",
		"retirement": "3", "death": "5", "": "2"} {
		if got := ESIExitReason(sep); got != want {
			t.Errorf("%q: %q, want %q", sep, got, want)
		}
	}
}
