//go:build integration

package apitest

import (
	"net/http"
	"strings"
)

// seedDemoTaxProofs (IMP-137) gives the demo company tax proofs in every state, made through the
// API as people would, on the 2026-27 declarations of seedDemoDeclarations (proofs due 15 February
// 2027, so the computed December run is not stale): Asha's 80C proofs, one per item (Z-21f: PPF, life
// insurance and ELSS), verified by Priya; her house-rent proof, sent back for more receipts; Arjun's
// 80C proofs (PPF and tuition), under review; his house-rent proof, rejected by Asha; and his 80E
// proof, verified by Asha at a lower amount with a reason.
// Every file is a small generated PDF labelled as fictional sample data. Synthetic data only.
func seedDemoTaxProofs(e *Env) {
	e.T.Helper()
	priya := e.SignIn("priya.venkatesh@acubetech.example")
	asha := e.SignIn("asha@tenant-a.example")
	arjun := e.SignIn("arjun.subramanian@acubetech.example")
	// section is "c80:ppf" for an 80C item.
	submit := func(s Session, section, claimed string, documents ...string) string {
		e.T.Helper()
		ids := []string{}
		for _, d := range documents {
			ids = append(ids, e.UploadFor(s, "tax_proof", d+".pdf", "application/pdf", SamplePDF(d+" (sample)")))
		}
		body := map[string]any{"section": section, "claimed": claimed, "fileIds": ids}
		if sec, item, ok := strings.Cut(section, ":"); ok {
			body["section"], body["item"] = sec, item
		}
		return JSON[struct{ ID string }](e.T, e.Do(http.MethodPost, "/api/v1/me/tax-proofs?taxYear=2026", s,
			body, "Idempotency-Key", "demo-proof-"+section+"-"+claimed), 201).ID
	}
	decide := func(s Session, id, action string, body any) {
		e.T.Helper()
		Status(e.T, e.Do(http.MethodPost, "/api/v1/payroll/tax-proofs/"+id+"/"+action, s, body), 200, "demo tax proofs: "+action)
	}
	decide(priya, submit(asha, "c80:ppf", "60000.00", "PPF passbook"), "verify", nil)
	decide(priya, submit(asha, "c80:lifeInsurance", "25000.00", "LIC premium receipt"), "verify", nil)
	decide(priya, submit(asha, "c80:elss", "40000.00", "ELSS statement"), "verify", nil)
	decide(priya, submit(asha, "hra", "180000.00", "Rent receipts, April to November"), "ask",
		map[string]any{"reason": "Upload the rent receipts for December to March and the rental agreement."})
	submit(arjun, "c80:ppf", "50000.00", "PPF passbook")
	submit(arjun, "c80:tuition", "30000.00", "Tuition fee receipts")
	decide(asha, submit(arjun, "hra", "300000.00", "Rent receipts"), "reject",
		map[string]any{"reason": "The receipts are not signed by the landlord."})
	decide(asha, submit(arjun, "d80e", "30000.00", "Education loan interest certificate"), "verify",
		map[string]any{"verified": "25000.00", "reason": "The certificate shows ₹25,000 of interest for this tax year."})
}
