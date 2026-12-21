package filings

import "sort"

// MergeMembers is one wage month's runs as one list, one member per employee code, in code order
// (Z-28c1; KL-154). EPFO's revamped ECR (wage month Sep 2025 onward) does not take a member already
// filed in the month's return in a later supplementary one, so a month's regular, off-cycle and
// settlement runs are filed together (STATUTORY_RESEARCH_2026-12-21_ECR.md section 2, an inference from
// the P rules). Wages and contributions are summed; the month's loss of pay is the same month however
// many runs paid it, so the largest is kept; the earliest joining and the latest exit stand; a member
// is a PF member if any run made them one; the numbers recorded are the first found.
func MergeMembers(runs ...[]Member) []Member {
	byCode := map[string]*Member{}
	var order []string
	for _, run := range runs {
		for _, m := range run {
			x, ok := byCode[m.Code]
			if !ok {
				c := m
				byCode[m.Code] = &c
				order = append(order, m.Code)
				continue
			}
			x.Gross += m.Gross
			x.PFWages += m.PFWages
			x.EPSWages += m.EPSWages
			x.EDLIWages += m.EDLIWages
			x.EPSGovtWages += m.EPSGovtWages
			x.PFEmployee += m.PFEmployee
			x.PFEmployerEPF += m.PFEmployerEPF
			x.PFEPS += m.PFEPS
			x.PFEDLI += m.PFEDLI
			x.ESIEmployee += m.ESIEmployee
			x.ESIEmployer += m.ESIEmployer
			x.PT += m.PT
			x.PaidTenths = max(x.PaidTenths, m.PaidTenths)
			x.LOPTenths = max(x.LOPTenths, m.LOPTenths)
			x.PFMember = x.PFMember || m.PFMember
			x.NoSalary = x.NoSalary && m.NoSalary
			if m.Joined.Before(x.Joined) {
				x.Joined = m.Joined
			}
			if m.Exited != nil && (x.Exited == nil || m.Exited.After(*x.Exited)) {
				e := *m.Exited
				x.Exited = &e
			}
			if x.UAN == "" {
				x.UAN = m.UAN
			}
			// Z-28c2: arrears' PF from any run of the month (only monthly runs pay arrears).
			if m.Arrears != nil {
				a := ArrearPF{}
				if x.Arrears != nil {
					a = *x.Arrears
				}
				a.Wages += m.Arrears.Wages
				a.EPSWages += m.Arrears.EPSWages
				a.EDLIWages += m.Arrears.EDLIWages
				a.Employee += m.Arrears.Employee
				a.EPS += m.Arrears.EPS
				a.EmployerEPF += m.Arrears.EmployerEPF
				x.Arrears = &a
			}
			if x.ESIIP == "" {
				x.ESIIP = m.ESIIP
			}
		}
	}
	sort.Strings(order)
	out := make([]Member, 0, len(order))
	for _, c := range order {
		out = append(out, *byCode[c])
	}
	return out
}
