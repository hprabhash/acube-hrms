package filings

import (
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-28c1 (KL-154; EPFO revamped ECR, STATUTORY_RESEARCH_2026-12-21_ECR.md section 2): a member already
// in a wage month's return may not be filed again, so the month's runs are one file, one line per member.
func TestMergeMembersIsOneLinePerMember(t *testing.T) {
	joined := time.Date(2025, 1, 6, 0, 0, 0, 0, time.UTC)
	left := time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC)
	regular := []Member{
		{Code: "E1", Name: "Asha A", UAN: "100100100101", PFMember: true, Gross: statutory.Rupees(30000), PFWages: statutory.Rupees(15000),
			EPSWages: statutory.Rupees(15000), EDLIWages: statutory.Rupees(15000), PFEmployee: statutory.Rupees(1800), PFEPS: statutory.Rupees(1250),
			PFEmployerEPF: statutory.Rupees(550), LOPTenths: 15, PaidTenths: 285, Joined: joined},
		{Code: "E2", Name: "Bala B", UAN: "100100100102", PFMember: true, Gross: statutory.Rupees(20000), PFWages: statutory.Rupees(10000),
			EPSWages: statutory.Rupees(10000), EDLIWages: statutory.Rupees(10000), PFEmployee: statutory.Rupees(1200), PFEPS: statutory.Rupees(833),
			PFEmployerEPF: statutory.Rupees(367), Joined: joined},
	}
	offCycle := []Member{
		{Code: "E1", Name: "Asha A", UAN: "100100100101", PFMember: true, Gross: statutory.Rupees(5000), Joined: joined},
		{Code: "E3", Name: "Chitra C", Joined: joined},
	}
	settlement := []Member{
		{Code: "E2", Name: "Bala B", UAN: "100100100102", PFMember: true, Gross: statutory.Rupees(4000), PFWages: statutory.Rupees(2000),
			EPSWages: statutory.Rupees(2000), EDLIWages: statutory.Rupees(2000), PFEmployee: statutory.Rupees(240), PFEPS: statutory.Rupees(167),
			PFEmployerEPF: statutory.Rupees(73), Joined: joined, Exited: &left},
	}
	got := MergeMembers(regular, offCycle, settlement)
	if len(got) != 3 || got[0].Code != "E1" || got[1].Code != "E2" || got[2].Code != "E3" {
		t.Fatalf("one per member, by code: %+v", got)
	}
	a, b := got[0], got[1]
	if a.Gross != statutory.Rupees(35000) || a.PFWages != statutory.Rupees(15000) || a.LOPTenths != 15 {
		t.Errorf("Asha's sums and the month's loss of pay once: %+v", a)
	}
	if b.PFWages != statutory.Rupees(12000) || b.PFEmployee != statutory.Rupees(1440) || b.PFEPS != statutory.Rupees(1000) ||
		b.PFEmployerEPF != statutory.Rupees(440) || b.Exited == nil || !b.Exited.Equal(left) {
		t.Errorf("Bala's regular and settlement lines summed, with the exit: %+v", b)
	}
	if got[2].PFMember {
		t.Error("a non-member stays one")
	}
	f, err := ECR(time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC), Issuer{EPFCode: "KNBNG0012345000"}, got, NCPUp)
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(string(f.Content), "\n")
	if len(lines) != 2 || lines[0] != "100100100101#~#Asha A#~#35000#~#15000#~#15000#~#15000#~#1800#~#1250#~#550#~#2#~#0" ||
		lines[1] != "100100100102#~#Bala B#~#24000#~#12000#~#12000#~#12000#~#1440#~#1000#~#440#~#10#~#0" {
		t.Fatalf("the combined file: %q", f.Content)
	}
}
