package statutory

import "time"

// Rules holds every version of every statutory rule.
type Rules struct {
	PFRules       []PFRule
	ESIRules      []ESIRule
	PTRules       []PTRule
	LWFRules      []LWFRule
	GratuityRules []GratuityRule
	BonusRules    []BonusRule
	TaxRules      []TaxRule
	NoPANRules    []NoPANRule
	// LoanPerquisiteRules value the cheap-loan perquisite (Z-25c).
	LoanPerquisiteRules []LoanPerquisiteRule
	// SettlementRules give the settlement's legal due dates (Z-27a).
	SettlementRules []SettlementRule
	// IDFormatRules give the registration number formats (Z-28a2).
	IDFormatRules []IDFormatRule
	// ExitCompensationRules give the settlement's statutory heads (Z-27c).
	ExitCompensationRules []ExitCompensationRule
	// FilingDueRules give the filing tracker's due dates (Z-28e).
	FilingDueRules []FilingDueRule
}

func d(s string) time.Time {
	t, err := time.Parse("2006-01-02", s)
	if err != nil {
		panic(err)
	}
	return t
}

func v(from, ref string, tag Tag, alt ...string) Version {
	src := Source{Ref: ref, Tag: tag}
	if len(alt) > 0 {
		src.Alternative = alt[0]
	}
	return Version{EffectiveFrom: d(from), Source: src}
}

// Defaults returns the PROVISIONAL default rule sets researched on 2026-12-12
// (.project/implementation/PAYROLL_STATUTORY_SOURCES.md). They are not approved by the
// owner, and no compliance is claimed. A tenant's own versions are stored in the database.
func Defaults() *Rules {
	return &Rules{
		PFRules: []PFRule{
			{
				Version: v("2025-11-21", "Code on Social Security, 2020 in force (PIB factsheet 22 Nov 2025); ceiling 15,000 and rates unchanged (secondary); "+
					"an EPS-1995 higher-pension member's employer EPS 9.49% above 15,000 and deferral to 60 (EPS 1995, not read; Z-21c)", TagSecondary),
				Ceiling: Rupees(15000), EmployeeBP: 1200, EmployerBP: 1200, EPSBP: 833, EDLIBP: 50, AdminBP: 50, AdminMinimum: Rupees(500),
				GovtEPSCeiling: Rupees(15000), HigherPensionExtraBP: 116, DeferredPensionAge: 60,
			},
			{
				// IMP-187: read in the Gazette (2026-12-16). A month the version starts in is split by
				// calendar days (EPFO FAQ Q7; Rules.PFMonth). The Central Government's 1.16% stays on
				// 15,000 (G.S.R. 890(E), 15 Oct 2026, effective 17 Sep 2026), never charged.
				Version: v("2026-09-17", "S.O. 5109(E), Gazette 17 Sep 2026 (read official 2026-12-16): wage ceiling 25,000 for EPF, EPS and EDLI; "+
					"September 2026 split by calendar days (EPFO FAQ Q7); EPS 8.33% rounded to the rupee (EPS 2026 para 4(3)); "+
					"Central Government 1.16% on 15,000 (G.S.R. 890(E)); an EPS-1995 higher-pension member's employer EPS 9.49% on wages above "+
					"15,000 (EPS 2026 para 4(2) second proviso, G.S.R. 527(E), read); a member who defers the pension contributes to 60 "+
					"(para 12(9)); EPF on higher wages by joint option (EPF Scheme 2026 para 9(4), G.S.R. 525(E), read); provisional, CA to confirm", TagConflict,
					"EPS 2026 para 4(2)'s 9.49% may be read as on the whole wage of a higher-pension member, not 8.33% up to 15,000 and 9.49% above it"),
				Ceiling: Rupees(25000), EmployeeBP: 1200, EmployerBP: 1200, EPSBP: 833, EDLIBP: 50, AdminBP: 50, AdminMinimum: Rupees(500),
				GovtEPSCeiling: Rupees(15000), HigherPensionExtraBP: 116, DeferredPensionAge: 60,
			},
		},
		ESIRules: []ESIRule{{
			Version: v("2025-11-21", "ESI rates from 1 Jul 2019; ceiling 21,000 (25,000 for persons with disability), re-notified under the Code (S.O. 6339(E), read on an unofficial host); contributions on actual wages, each share rounded up to the rupee (SS (Central) Rules 2026 r.19(1)); covered to the contribution period's end after a rise above the ceiling (S.O. 2351(E), 8 May 2026); no employee share at an average daily wage up to 176 (S.O. 6338(E) citing the 1950 Rules r.52, G.S.R. 638(E) of 2019; Z-21)", TagConflict,
				"the rule S.O. 6338(E) cites for the low daily wage was not readable in its text; rule 52 and 176 come from secondary sources"),
			Ceiling: Rupees(21000), DisabledCeiling: Rupees(25000), EmployeeBP: 75, EmployerBP: 325, LowDailyWage: Rupees(176),
		}},
		PTRules: []PTRule{
			{
				Version: v("2023-04-01", "MahaGST rate schedule, Profession Tax Act 1975", TagPrimary),
				Code:    "MH",
				Bands:   []PTBand{{Above: Rupees(7500), Amount: Rupees(175)}, {Above: Rupees(10000), Amount: Rupees(200), February: Rupees(300)}},
				Women:   []PTBand{{Above: Rupees(25000), Amount: Rupees(200), February: Rupees(300)}},
				// s.27A (read on mahagst.gov.in, 2026-12-14): 65 or over, the armed forces, a
				// benchmark disability or a parent or guardian of a child with one. Its other
				// classes (textile badli workers, MPKBY agents, CRPF and BSF) are not offered.
				ExemptAge: 65,
				Exempt:    []PTClass{PTArmedForces, PTDisability, PTDisabilityGuardian},
			},
			{
				Version: v("2025-04-01", "Karnataka Act No. 33 of 2025", TagConflict, "threshold given as below 25,000 or up to 24,999; equal for whole rupees"),
				Code:    "KA",
				Bands:   []PTBand{{Above: Rupees(25000) - 1, Amount: Rupees(200), February: Rupees(300)}},
				// s.3(2) proviso (Act read on PRS, 2026-12-14): persons who have reached 65.
				ExemptAge: 65,
			},
			{
				Version: v("2025-04-01", "Telangana Tax on Professions Act, First Schedule (tgct.gov.in, read 2026-12-14; no date of effect shown)", TagPrimary),
				Code:    "TS",
				Bands:   []PTBand{{Above: Rupees(15000), Amount: Rupees(150)}, {Above: Rupees(20000), Amount: Rupees(200)}},
				// Entry 39: physically handicapped persons with 40% or more disability.
				Exempt: []PTClass{PTDisability},
			},
			{
				Version:    v("2024-10-01", "Greater Chennai Corporation revenue department page, half-year II/2024-25 table (chennaicorporation.gov.in, read 2026-12-14)", TagPrimary),
				Code:       "TN-CHENNAI",
				HalfYearly: true,
				Bands: []PTBand{
					{Above: Rupees(21000), Amount: Rupees(180)},
					{Above: Rupees(30000), Amount: Rupees(425)},
					{Above: Rupees(45000), Amount: Rupees(930)},
					{Above: Rupees(60000), Amount: Rupees(1025)},
					{Above: Rupees(75000), Amount: Rupees(1250)},
				},
			},
			{
				// Exemptions in the 1976 Act and the proportionate tax on leaving mid-month
				// (Explanation II) are not built: the Act's text was not readable. The schedule is the
				// State's; municipal corporations collect in their own areas, and that they use the same
				// table was not verified (Codex review; stated in Settings).
				Version: v("2022-04-01", "Gujarat Commercial Tax rate schedule (commercialtax.gujarat.gov.in, read 2026-12-14)", TagPrimary),
				Code:    "GJ",
				Bands:   []PTBand{{Above: Rupees(12000), Amount: Rupees(200)}},
			},
			{
				// Earlier West Bengal schedules were not researched, so earlier periods are
				// refused. The section 26 exemptions (941-F.T. of 1981, 368-F.T. of 2013) were
				// not read and are not offered.
				Version: v("2026-10-01", "WB Finance Act 2026 s.3(2A) (Gazette, read); Schedule Part A Sl. 1 read on wbxpress, notification 1407-F.T. of 18 Aug 2026", TagConflict,
					"the notification is also cited as 1607-F.T. of 16 Sep 2026; the Schedule was not read on an official host"),
				Code: "WB",
				Bands: []PTBand{
					{Above: Rupees(20000), Amount: Rupees(100)},
					{Above: Rupees(30000), Amount: Rupees(140)},
					{Above: Rupees(50000), Amount: Rupees(170)},
					{Above: Rupees(100000), Amount: Rupees(208)},
				},
			},
		},
		LWFRules: []LWFRule{
			{Version: v("2025-01-01", "Maharashtra LWF, half-yearly (secondary)", TagSecondary), State: "MH", Months: []time.Month{time.June, time.December}, Employee: Rupees(25), Employer: Rupees(75)},
			{Version: v("2025-01-10", "Karnataka LWF (Amendment) Act 2024, Gazette 10 Jan 2025 (secondary)", TagSecondary), State: "KA", Months: []time.Month{time.December}, Employee: Rupees(50), Employer: Rupees(100)},
			{Version: v("2025-01-01", "Telangana LWF (secondary)", TagSecondary), State: "TS", Months: []time.Month{time.December}, Employee: Rupees(2), Employer: Rupees(5)},
			{Version: v("2022-12-02", "TN LWF (Amendment) Act 2021, G.O.(Ms) No. 161 (secondary)", TagConflict, "labour.tn.gov.in shows employee 10, employer 20 (G.O. Ms. No. 16, 2015)"), State: "TN", Months: []time.Month{time.December}, Employee: Rupees(20), Employer: Rupees(40)},
		},
		GratuityRules: []GratuityRule{{
			Version:     v("2025-11-21", "Code on Social Security 2020 s.53(1)-(3), in force 21 Nov 2025 (S.O. 5319(E)); fixed-term one year: Social Security (Central) Rules 2026 r.33(1)(a), G.S.R. 344(E); ceiling 20 lakh: S.O. 1420(E) of 29 Mar 2018 carried over by s.164(2)(a), gazette original not read; tax-free 20 lakh (old s.10(10)(iii))", TagSecondary),
			DaysPerYear: 15, Divisor: 26, MinYears: 5, FixedTermMinYears: 1, Ceiling: Rupees(2000000), TaxFreeCap: Rupees(2000000),
		}},
		BonusRules: []BonusRule{{
			Version:           v("2025-11-21", "Code on Wages ss.26, 31; S.O. 4710(E) and 4711(E), 25 Aug 2026 (central sphere; secondary)", TagSecondary),
			EligibleWageLimit: Rupees(21000), CalculationFloor: Rupees(7000), MinBP: 833, MaxBP: 2000,
		}},
		TaxRules: []TaxRule{{
			Version: v("2026-04-01", "Income-tax Act 2025 (s.392 TDS, s.202 new regime); Finance Bill 2026 First Schedule (cess, surcharge, old slabs); new-regime slabs, standard deduction and rebate (secondary); old-regime deductions ss.124(3), 126-129, 133, 153 read on incometaxindia.gov.in 2026-12-20 (Z-21; the site's text may predate Finance Act 2026); the landlord's PAN above 1,00,000 rent a year: Income-tax Rules 2026 rule 205, Table Sl. 1 (read; Z-21e)", TagSecondary),
			New: RegimeRule{
				StandardDeduction: Rupees(75000),
				Slabs: []Slab{
					{Above: 0, Rate: 0}, {Above: Rupees(400000), Rate: 500}, {Above: Rupees(800000), Rate: 1000},
					{Above: Rupees(1200000), Rate: 1500}, {Above: Rupees(1600000), Rate: 2000},
					{Above: Rupees(2000000), Rate: 2500}, {Above: Rupees(2400000), Rate: 3000},
				},
				RebateLimit: Rupees(1200000), RebateMax: Rupees(60000), RebateMarginal: true,
				SurchargeCap: 2500,
			},
			Old: RegimeRule{
				StandardDeduction: Rupees(50000),
				Slabs:             []Slab{{Above: 0, Rate: 0}, {Above: Rupees(250000), Rate: 500}, {Above: Rupees(500000), Rate: 2000}, {Above: Rupees(1000000), Rate: 3000}},
				SeniorSlabs:       []Slab{{Above: 0, Rate: 0}, {Above: Rupees(300000), Rate: 500}, {Above: Rupees(500000), Rate: 2000}, {Above: Rupees(1000000), Rate: 3000}},
				SuperSeniorSlabs:  []Slab{{Above: 0, Rate: 0}, {Above: Rupees(500000), Rate: 2000}, {Above: Rupees(1000000), Rate: 3000}},
				RebateLimit:       Rupees(500000), RebateMax: Rupees(12500),
				AllowsDeductions: true,
				// IMP-191 (F1): professional tax paid is deducted from salary under the old regime: s.16(iii)
				// of the 1961 Act as known; Form 130 Part C lists it with the deductions from salary
				// (taxguru, caclubindia: secondary); the 2025 Act's section was not read officially. CA to confirm.
				AllowsProfessionalTax: true,
			},
			Surcharge: []SurchargeBand{
				{Above: Rupees(5000000), Rate: 1000}, {Above: Rupees(10000000), Rate: 1500},
				{Above: Rupees(20000000), Rate: 2500}, {Above: Rupees(50000000), Rate: 3700},
			},
			CessBP: 400, Cap80C: Rupees(150000), CapHomeLoan: Rupees(200000),
			Cap80DSelf: Rupees(25000), Cap80DSenior: Rupees(50000),
			// Z-21 (Z21_STATUTORY_RESEARCH_2026-12-20.md A.1, read on incometaxindia.gov.in): s.127 (80DD)
			// 75,000 / 1,25,000 severe; s.128 (80DDB) 40,000 / 1,00,000 senior; s.133 (80G) 10% of the
			// adjusted income; s.124(3) (80CCD(1B)) 50,000; s.153 (80TTA/TTB) 10,000 / 50,000 senior.
			Cap80DD: Rupees(75000), Cap80DDSevere: Rupees(125000), Cap80DDB: Rupees(40000), Cap80DDBSenior: Rupees(100000),
			Cap80GPercent: 1000, CapNPS: Rupees(50000), CapSavingsInterest: Rupees(10000), CapSeniorInterest: Rupees(50000),
			// Z-21e: Income-tax Rules 2026 rule 205, Table Sl. 1 (read): the landlord's PAN where the rent
			// exceeds 1,00,000 in the year.
			LandlordPANAbove: Rupees(100000),
		}},
		NoPANRules: []NoPANRule{{
			Version: v("2026-04-01", "Income-tax Act 2025 s.397(2)(b)(i), read: the highest of the rate in the provision, the rates in force and 20%; Rule 162(3)(c), read: the same while a PAN is inoperative. Nil below the taxable limit and no cess at 20% come only from CBDT Circular 08/2013 para 4.8.1 under the 1961 Act, not re-issued under the 2025 Act (none found)", TagConflict,
				"s.397(2) has no salary carve-out: without a current circular, 20% could apply below the taxable limit"),
			Rate: 2000,
		}},
		LoanPerquisiteRules: []LoanPerquisiteRule{{
			Version:   v("2026-04-01", "Income-tax Act 2025 s.17 perquisites; Income-tax Rules 2026 r.15 (the table's interest-free or concessional loan entry), read from secondary sources 2026-12-20 (taxscan.in, vialtopartners.com): the interest at SBI's rate for the loan's kind on 1 April of the tax year, on the maximum outstanding monthly balance, less the interest charged; none while the loans in all are at most Rs 2,00,000 (Rs 20,000 before 2026-27). SBI's rate as on 1 April 2026 was not read (sbi.bank.in unavailable): payroll or the adviser enters it. A loan for the medical treatment of a disease Rule 18 specifies has none, but for the part reimbursed under medical insurance (secondary: cleartax.in, KPMG flash alert 2026-081; Z-25d)", TagSecondary),
			Threshold: Rupees(200000), MedicalExempt: true,
		}},
		SettlementRules: []SettlementRule{{
			Version:            v("2025-11-21", "Code on Wages 2019 s.17(2), in force 21 Nov 2025: on removal, dismissal, retrenchment, resignation or closure, wages within two working days (it adds resignation to the Payment of Wages Act 1936 s.5(2)); read from secondary sources 2026-12-21 (advocatekhoj.com bare act, livelaw.in, taxguru.in; the Ministry's FAQ as reported: only wages, not other dues). The two days run from the last working day, the reading in practice; the literal reading runs from the resignation, so the trigger is a setting (EXIT_SETTLEMENT_RESEARCH_2026-12-15 1.2, 8.6, point 9.1). Gratuity within 30 days: SS Code s.56(3). The service certificate and relieving letter within 10 days: Model Standing Orders 2026 para 14(1)(ii), research section 6", TagSecondary),
			WageDueWorkingDays: 2, DueFrom: DueFromLWD, GratuityDueDays: 30, LettersDueDays: 10,
		}},
		IDFormatRules: []IDFormatRule{{
			Version: v("2020-01-01", "Provisional default (owner decision D-28 (3), 2026-12-20; KL-149): the shapes the legal details checked since IMP-174, from public examples (EPFO establishment codes of 5 letters and 10 digits, ESIC employer codes of 17 digits; state registrations of 3 to 30 letters, digits, / or -), not a confirmed format; the payroll adviser confirms or changes them", TagSecondary),
			EPF:     `^[A-Z]{5}[0-9]{10}$`, ESI: `^[0-9]{17}$`, PT: `^[A-Z0-9][A-Z0-9/-]{2,29}$`, LWF: `^[A-Z0-9][A-Z0-9/-]{2,29}$`, Shops: `^[A-Z0-9][A-Z0-9/-]{2,29}$`,
		}},
		FilingDueRules: []FilingDueRule{{
			Version: Version{EffectiveFrom: d("2020-01-01"), Source: Source{Ref: "Provisional default (Z-28e; owner decisions D-10, D-15; STATUTORY_RESEARCH_2026-12-21_FILING_DUE.md, read 2026-12-21): TDS deposit by the 7th of the next month, March's by 30 April, Income-tax Rules 2026 r.218 (incometaxindia.gov.in; it keeps r.30 of the 1962 Rules), P; TDS statement (Form 138, was 24Q) by 31 July, 31 October, 31 January and 31 May, r.219 (the Form 138 FAQ gives Q1; Q2 to Q4 from taxguru.in), C; PF within 15 days of the wage month's end, EPF Scheme para 38(1) as quoted (itat.gov.in, taxguru.in), S; ESI within 15 days, ESI (Central) Regulations reg 31 as quoted, S; LWF 15 days after December (Karnataka s.7A), 31 days (Tamil Nadu s.17, Telangana), 15 days after June and December (Maharashtra s.6BB), K. Professional tax keeps the PT register's s.6A rule. Holidays, government deductors and TCS are not modelled; the payroll adviser confirms or changes them",
				Tag: TagConflict, Alternative: "PF's month is argued to be the month wages are paid, not earned; Form 138's Q2 to Q4 dates are from a secondary source"}},
			PFDays: 15, ESIDays: 15, TDSDepositDay: 7, TDSMarchDepositDay: 30,
			StatementDates: [4]MonthDay{{7, 31}, {10, 31}, {1, 31}, {5, 31}},
			LWFDays:        map[string]int{"KA": 15, "TN": 31, "TS": 31, "MH": 15},
		}},
		ExitCompensationRules: []ExitCompensationRule{{
			Version:                 v("2025-11-21", "Industrial Relations Code 2020, in force 21 Nov 2025: s.70(b) retrenchment compensation, 15 days' average pay for every completed year of continuous service or any part of one in excess of six months, to a worker in continuous service for at least one year; s.2(d) average pay, the average of the wages of the three complete calendar months before; s.83 the employer's 15 days' last drawn wages into the Worker Re-skilling Fund (prsindia.org bill text, not the Gazette; read 2026-12-21). A day's pay as monthly ÷ 26, the practice under the Industrial Disputes Act s.25F (adviser to confirm). Tax-free up to Rs 5,00,000 (old s.10(10B); carry-over into the Income-tax Act 2025 s.19 unverified). Telangana Shops and Establishments Act 1988 s.47 (indiankanoon.org, read 2026-12-21; no repeal found): 15 days' average wages for each year of continuous employment after a year, a half year or more counting as a year, on termination without reasonable cause, resignation, retirement, infirmity, death or disablement; not where gratuity under the Payment of Gratuity Act is paid (s.47(5)). Statutory bonus: Code on Wages 2019 s.26 (30 days worked in the accounting year), s.27 (proportionate), s.41(2) (20 or more persons employed on any day of the year) (prsindia.org)", TagSecondary),
			RetrenchmentDaysPerYear: 15, RetrenchmentDivisor: 26, RetrenchmentMinYears: 1, PartYearMonths: 6, ReskillingDays: 15,
			RetrenchmentTaxFree: Rupees(500000), TelanganaDaysPerYear: 15, TelanganaMinYears: 1, TelanganaWithGratuity: false,
			BonusMinEmployees: 20, BonusMinDays: 30,
		}},
	}
}
