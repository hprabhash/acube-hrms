package claimplan

import (
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// ownerSet20261216 is the suggested set of the owner's answer of 2026-12-16 (item 13, BR-CLM-001):
// six business expense types, each paid at actuals with the next salary after the manager and then
// payroll approve it. Tax-free benefit types are left out until the CA sets them (the company adds
// them as its own types and turns benefit types on). Bills follow the company's threshold, so no
// type requires one at any amount. Limit notes are notes, never checked (KL-106). The tax treatment
// (exempt) is IMP-111's provisional default for business expenses at actuals, editable per type and
// for the CA to confirm (KL-106, BR-CLM-001); no compliance is claimed.
var ownerSet20261216 = Suggested{
	Version: statutory.Version{
		EffectiveFrom: time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC),
		Source: statutory.Source{
			Ref: "Owner decision 2026-12-16 (item 13); provisional default (BR-CLM-001): business expense types at actuals, manager then payroll, a bill upload above the company's threshold; tax-free benefit types off until the CA sets them",
			Tag: statutory.TagSecondary,
		},
	},
	Types: []Type{
		{Code: "TRAVEL", Name: "Travel", Group: Business, Period: NoLimit, LimitNote: "Actuals",
			Proof: "Tickets, boarding passes or hotel invoice", ManagerStep: true, Tax: Exempt},
		{Code: "CONVEY", Name: "Local conveyance", Group: Business, Period: NoLimit, LimitNote: "Actuals",
			Proof: "Cab or auto receipts, or a trip log", ManagerStep: true, Tax: Exempt},
		{Code: "FOOD", Name: "Food & meals", Group: Business, Period: NoLimit, LimitNote: "Actuals",
			Proof: "Restaurant bill", ManagerStep: true, Tax: Exempt},
		{Code: "INTERNET", Name: "Internet & phone", Group: Business, Period: NoLimit, LimitNote: "Actuals · business use",
			Proof: "Bill for the connection", ManagerStep: true, Tax: Exempt},
		{Code: "ENTERTAIN", Name: "Client entertainment", Group: Business, Period: NoLimit, LimitNote: "Actuals",
			Proof: "Bill, with the client named in the purpose", ManagerStep: true, Tax: Exempt},
		{Code: "OTHER", Name: "Other business expense", Group: Business, Period: NoLimit, LimitNote: "Actuals",
			Proof: "Bill or receipt", ManagerStep: true, Tax: Exempt},
	},
}
